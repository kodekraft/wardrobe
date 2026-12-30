import { useSyncExternalStore } from 'react';

import {
    MAX_UPLOAD_BYTES,
    describeFailure,
    finishBatch,
    isAbort,
    isTransient,
    uploadWithRetries,
} from '@/capture/uploads';
import type { Photo } from '@/types/models';

// The outbox lives outside React, so uploads and Done keep going after the capture page unmounts...

const DB_NAME = 'wardrobe-capture';
const DB_VERSION = 1;
const SHOTS = 'shots';
const COMPLETIONS = 'completions';
const MAX_DEVICE_BYTES = 512 * 1024 * 1024;
const MAX_DEVICE_SHOTS = 500;
const RETRY_BASE_MS = 15_000;
const RETRY_CAP_MS = 5 * 60_000;

export const CANNOT_KEEP =
    'This browser cannot keep unsent shots on the device. Keep this page open until every shot shows Saved.';
export const DEVICE_FULL =
    'This device has no more room for unsent shots. Keep this page open until every shot shows Saved.';
export const DEVICE_LIMIT =
    'This device already holds 512 MB of unsent shots. Keep this page open until every shot shows Saved.';

export type Keeping = 'device' | 'memory';

export interface PendingShot {
    clientKey: string;
    batchId: number;
    position: number;
    size: number;
    keeping: Keeping;
    status: 'waiting' | 'uploading' | 'failed' | 'held';
    error?: string;
    retryable?: boolean;
}

export interface PendingCompletion {
    batchId: number;
    clientKeys: string[];
    keeping: Keeping;
    status: 'waiting' | 'sending' | 'failed';
    error?: string;
    retryable?: boolean;
}

export interface OutboxState {
    ready: boolean;
    deliveries: number;
    online: boolean;
    shots: ReadonlyMap<string, PendingShot>;
    saved: ReadonlyMap<string, Photo>;
    completions: ReadonlyMap<number, PendingCompletion>;
    finished: ReadonlySet<number>;
    warning?: string;
}

export interface BatchProgress {
    pending: number;
    failed: number;
    finishing: boolean;
    finishError?: string;
}

export interface NewShot {
    clientKey: string;
    batchId: number;
    position: number;
    blob: Blob;
}

interface StoredShot {
    clientKey: string;
    batchId: number;
    position: number;
    blob: Blob;
    takenAt: number;
}

interface StoredCompletion {
    batchId: number;
    clientKeys: string[];
}

const SERVER_STATE: OutboxState = {
    ready: false,
    deliveries: 0,
    online: true,
    shots: new Map(),
    saved: new Map(),
    completions: new Map(),
    finished: new Set(),
};

let state: OutboxState = { ...SERVER_STATE, online: typeof navigator === 'undefined' || navigator.onLine };
let database: Promise<IDBDatabase | undefined> | undefined;
let started = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryRound = 0;
let persistenceRequested = false;
const listeners = new Set<() => void>();
const memoryBlobs = new Map<string, Blob>();
const uploads = new Map<string, { controller: AbortController; settled: Promise<void> }>();
const sending = new Set<number>();

export function start(): void {
    if (started || typeof window === 'undefined') {
        return;
    }

    started = true;
    window.addEventListener('online', () => {
        setState({ online: true });
        retryNow();
    });
    window.addEventListener('offline', () => setState({ online: false }));
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            retryNow();
        }
    });
    window.addEventListener('beforeunload', (event) => {
        if (holdsUnkeptWork(state)) {
            event.preventDefault();
        }
    });

    void load();
}

export function useOutbox(): OutboxState {
    return useSyncExternalStore(subscribe, snapshot, () => SERVER_STATE);
}

export function subscribe(listener: () => void): () => void {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

export function snapshot(): OutboxState {
    return state;
}

export function progressFor(outbox: OutboxState, batchId: number): BatchProgress {
    let pending = 0;
    let failed = 0;

    for (const shot of outbox.shots.values()) {
        if (shot.batchId !== batchId) {
            continue;
        }

        if (shot.status === 'failed') {
            failed++;
        } else {
            pending++;
        }
    }

    const completion = outbox.completions.get(batchId);
    const rejected = completion?.status === 'failed' && !completion.retryable;

    return {
        pending,
        failed,
        finishing: !rejected && (completion !== undefined || outbox.finished.has(batchId)),
        finishError: rejected ? completion.error : undefined,
    };
}

/** Resolve once the batch no longer depends on memory that a reload would lose. */
export function untilKept(batchId: number): Promise<void> {
    return new Promise((resolve) => {
        const check = () => {
            if (!holdsUnkeptWork(state, batchId)) {
                unsubscribe();
                resolve();
            }
        };
        const unsubscribe = subscribe(check);

        check();
    });
}

/** Keep the shot on the device before the page shows it as taken, then upload it. */
export async function keep(shot: NewShot): Promise<{ entry: PendingShot; preview: Blob }> {
    const base = { clientKey: shot.clientKey, batchId: shot.batchId, position: shot.position, size: shot.blob.size };

    if (shot.blob.size > MAX_UPLOAD_BYTES) {
        const entry: PendingShot = {
            ...base,
            keeping: 'memory',
            status: 'failed',
            error: 'This file is larger than 12 MiB.',
            retryable: false,
        };
        putShot(entry);

        return { entry, preview: shot.blob };
    }

    let keeping: Keeping = 'memory';
    let preview = shot.blob;
    const limit = deviceLimit(shot.blob.size);

    if (limit) {
        setState({ warning: limit });
    } else {
        try {
            const db = await openDatabase();

            if (!db) {
                throw new Error(CANNOT_KEEP);
            }

            const stored: StoredShot = {
                clientKey: shot.clientKey,
                batchId: shot.batchId,
                position: shot.position,
                blob: shot.blob,
                takenAt: Date.now(),
            };
            await write(db, SHOTS, stored);
            keeping = 'device';
            // The stored copy is backed by disk, so the page can drop the original from memory...
            preview = (await read<StoredShot>(db, SHOTS, shot.clientKey))?.blob ?? shot.blob;
            requestPersistence();
        } catch (error) {
            setState({ warning: isQuotaError(error) ? DEVICE_FULL : CANNOT_KEEP });
        }
    }

    if (keeping === 'memory') {
        memoryBlobs.set(shot.clientKey, shot.blob);
    }

    const entry: PendingShot = { ...base, keeping, status: 'waiting' };
    putShot(entry);
    pump();

    return { entry, preview };
}

export async function preview(clientKey: string): Promise<Blob | undefined> {
    const memory = memoryBlobs.get(clientKey);

    if (memory) {
        return memory;
    }

    const db = await openDatabase();

    return db ? (await read<StoredShot>(db, SHOTS, clientKey).catch(() => undefined))?.blob : undefined;
}

/** Stop uploading the shot while the page asks the server to delete it. */
export async function hold(clientKey: string): Promise<void> {
    const shot = state.shots.get(clientKey);

    if (shot) {
        putShot({ ...shot, status: 'held' });
    }

    const upload = uploads.get(clientKey);
    upload?.controller.abort();
    await upload?.settled;
}

export function release(clientKey: string): void {
    const shot = state.shots.get(clientKey);

    if (shot?.status === 'held') {
        putShot({ ...shot, status: 'waiting', error: undefined });
        pump();
    }
}

export async function forget(clientKey: string): Promise<void> {
    await discardLocal(clientKey);

    const saved = new Map(state.saved);
    saved.delete(clientKey);
    setState({ saved });
}

export function retry(clientKey: string): void {
    const shot = state.shots.get(clientKey);

    if (shot?.status === 'failed' && shot.retryable) {
        putShot({ ...shot, status: 'waiting', error: undefined });
        pump();
    }
}

/** Keep Done on the device, then send it. The server queues the batch when its last shot arrives. */
export async function finish(batchId: number, clientKeys: string[]): Promise<Keeping> {
    let keeping: Keeping = 'memory';

    try {
        const db = await openDatabase();

        if (db) {
            await write(db, COMPLETIONS, { batchId, clientKeys } satisfies StoredCompletion);
            keeping = 'device';
        }
    } catch {
        setState({ warning: CANNOT_KEEP });
    }

    setState({ finished: new Set(state.finished).add(batchId) });
    putCompletion({ batchId, clientKeys, keeping, status: 'waiting' });
    pump();

    return keeping;
}

export function retryNow(): void {
    clearTimeout(retryTimer);
    retryTimer = undefined;

    const shots = new Map(state.shots);
    const completions = new Map(state.completions);

    for (const shot of shots.values()) {
        if (shot.status === 'failed' && shot.retryable) {
            shots.set(shot.clientKey, { ...shot, status: 'waiting', error: undefined });
        }
    }

    for (const completion of completions.values()) {
        if (completion.status === 'failed' && completion.retryable) {
            completions.set(completion.batchId, { ...completion, status: 'waiting', error: undefined });
        }
    }

    setState({ shots, completions });
    pump();
}

async function load(): Promise<void> {
    const db = await openDatabase();

    if (!db) {
        setState({ ready: true, warning: CANNOT_KEEP });

        return;
    }

    try {
        const [shots, completions] = await Promise.all([
            readAll<StoredShot>(db, SHOTS),
            readAll<StoredCompletion>(db, COMPLETIONS),
        ]);
        const nextShots = new Map(state.shots);
        const nextCompletions = new Map(state.completions);

        for (const shot of shots) {
            nextShots.set(shot.clientKey, {
                clientKey: shot.clientKey,
                batchId: shot.batchId,
                position: shot.position,
                size: shot.blob.size,
                keeping: 'device',
                status: 'waiting',
            });
        }

        for (const completion of completions) {
            nextCompletions.set(completion.batchId, { ...completion, keeping: 'device', status: 'waiting' });
        }

        setState({ ready: true, shots: nextShots, completions: nextCompletions });
    } catch {
        setState({ ready: true, warning: CANNOT_KEEP });
    }

    pump();
}

function pump(): void {
    if (!state.ready || !state.online) {
        return;
    }

    for (const shot of state.shots.values()) {
        if (shot.status === 'waiting' && !uploads.has(shot.clientKey)) {
            send(shot);
        }
    }

    for (const completion of state.completions.values()) {
        if (completion.status === 'waiting' && !sending.has(completion.batchId)) {
            void sendCompletion(completion);
        }
    }
}

function send(shot: PendingShot): void {
    const controller = new AbortController();
    const settled = upload(shot, controller).finally(() => uploads.delete(shot.clientKey));

    uploads.set(shot.clientKey, { controller, settled });
}

async function upload(shot: PendingShot, controller: AbortController): Promise<void> {
    putShot({ ...shot, status: 'uploading' });

    try {
        const file = await preview(shot.clientKey);

        if (!file) {
            failShot(shot.clientKey, { error: 'This shot is no longer on this device.', retryable: false });

            return;
        }

        const photo = await uploadWithRetries(
            { batchId: shot.batchId, clientKey: shot.clientKey, position: shot.position, file },
            controller.signal,
        );

        // The server holds the shot even when Undo stopped the upload, so it counts as saved...
        await discardLocal(shot.clientKey);
        setState({ saved: new Map(state.saved).set(shot.clientKey, photo), deliveries: state.deliveries + 1 });
        retryRound = 0;
    } catch (error) {
        if (isAbort(error)) {
            return;
        }

        const failure = describeFailure(error);
        failShot(shot.clientKey, failure);

        if (failure.retryable) {
            scheduleRetry();
        }
    }
}

async function sendCompletion(completion: PendingCompletion): Promise<void> {
    sending.add(completion.batchId);
    putCompletion({ ...completion, status: 'sending' });

    try {
        await finishBatch(completion.batchId, completion.clientKeys);
        await discardCompletion(completion.batchId);
        setState({ deliveries: state.deliveries + 1 });
    } catch (error) {
        const retryable = isTransient(error);

        // A rejected Done stays in memory only, so the page can show why...
        if (!retryable) {
            await removeStored(COMPLETIONS, completion.batchId);

            const finished = new Set(state.finished);
            finished.delete(completion.batchId);
            setState({ finished });
        }

        putCompletion({ ...completion, status: 'failed', retryable, ...failureMessage(error, retryable) });

        if (retryable) {
            scheduleRetry();
        }
    } finally {
        sending.delete(completion.batchId);
    }
}

function failureMessage(error: unknown, retryable: boolean): { error: string } {
    if (retryable) {
        return { error: 'Done has not reached the server yet. It is sent again when you reconnect.' };
    }

    return { error: describeFailure(error).error };
}

function failShot(clientKey: string, failure: { error: string; retryable: boolean }): void {
    const current = state.shots.get(clientKey);

    // Undo owns a held shot, and release puts it back in the queue...
    if (current && current.status !== 'held') {
        putShot({ ...current, status: 'failed', ...failure });
    }
}

// Capped exponential backoff with equal jitter, so many tabs do not retry together...
function scheduleRetry(): void {
    if (retryTimer !== undefined) {
        return;
    }

    const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** retryRound);
    retryRound++;
    retryTimer = setTimeout(retryNow, ceiling / 2 + (Math.random() * ceiling) / 2);
}

async function discardLocal(clientKey: string): Promise<void> {
    memoryBlobs.delete(clientKey);

    await removeStored(SHOTS, clientKey);

    const shots = new Map(state.shots);
    shots.delete(clientKey);
    setState({ shots });
}

async function discardCompletion(batchId: number): Promise<void> {
    await removeStored(COMPLETIONS, batchId);

    const completions = new Map(state.completions);
    completions.delete(batchId);
    setState({ completions });
}

async function removeStored(store: string, key: IDBValidKey): Promise<void> {
    const db = await openDatabase();

    if (db) {
        await remove(db, store, key).catch(() => undefined);
    }
}

function holdsUnkeptWork(outbox: OutboxState, batchId?: number): boolean {
    for (const shot of outbox.shots.values()) {
        const unkept = shot.keeping === 'memory' && !(shot.status === 'failed' && !shot.retryable);

        if (unkept && (batchId === undefined || shot.batchId === batchId)) {
            return true;
        }
    }

    for (const completion of outbox.completions.values()) {
        const unkept = completion.keeping === 'memory' && !(completion.status === 'failed' && !completion.retryable);

        if (unkept && (batchId === undefined || completion.batchId === batchId)) {
            return true;
        }
    }

    return false;
}

function deviceLimit(size: number): string | undefined {
    let count = 0;
    let bytes = size;

    for (const shot of state.shots.values()) {
        if (shot.keeping === 'device') {
            count++;
            bytes += shot.size;
        }
    }

    return count >= MAX_DEVICE_SHOTS || bytes > MAX_DEVICE_BYTES ? DEVICE_LIMIT : undefined;
}

function requestPersistence(): void {
    if (!persistenceRequested && navigator.storage?.persist) {
        persistenceRequested = true;
        void navigator.storage.persist().catch(() => false);
    }
}

function isQuotaError(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'QuotaExceededError';
}

function putShot(shot: PendingShot): void {
    setState({ shots: new Map(state.shots).set(shot.clientKey, shot) });
}

function putCompletion(completion: PendingCompletion): void {
    setState({ completions: new Map(state.completions).set(completion.batchId, completion) });
}

function setState(changes: Partial<OutboxState>): void {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
}

function openDatabase(): Promise<IDBDatabase | undefined> {
    database ??= new Promise<IDBDatabase | undefined>((resolve) => {
        if (typeof indexedDB === 'undefined') {
            resolve(undefined);

            return;
        }

        try {
            const request = indexedDB.open(DB_NAME, DB_VERSION);

            request.onupgradeneeded = () => {
                request.result.createObjectStore(SHOTS, { keyPath: 'clientKey' });
                request.result.createObjectStore(COMPLETIONS, { keyPath: 'batchId' });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => resolve(undefined);
            request.onblocked = () => resolve(undefined);
        } catch {
            resolve(undefined);
        }
    });

    return database;
}

function write(db: IDBDatabase, store: string, value: unknown): Promise<void> {
    const transaction = db.transaction(store, 'readwrite');
    transaction.objectStore(store).put(value);

    return completed(transaction);
}

function remove(db: IDBDatabase, store: string, key: IDBValidKey): Promise<void> {
    const transaction = db.transaction(store, 'readwrite');
    transaction.objectStore(store).delete(key);

    return completed(transaction);
}

function read<T>(db: IDBDatabase, store: string, key: IDBValidKey): Promise<T | undefined> {
    return result(db.transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>);
}

function readAll<T>(db: IDBDatabase, store: string): Promise<T[]> {
    return result(db.transaction(store).objectStore(store).getAll() as IDBRequest<T[]>);
}

function result<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

function completed(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new DOMException('Aborted', 'AbortError'));
    });
}
