import { http } from '@inertiajs/react';

import type { CaptureBatch, Photo } from '@/types/models';

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;

const UPLOAD_TIMEOUT_MS = 60_000;
const REMOVE_TIMEOUT_MS = 15_000;
const FINISH_TIMEOUT_MS = 15_000;
const MAX_ATTEMPTS = 3;
const BACKOFF_BASE_MS = 1_000;
const BACKOFF_CAP_MS = 8_000;
const MAX_CONCURRENT_UPLOADS = 3;

export interface ShotUpload {
    batchId: number;
    clientKey: string;
    position: number;
    file: Blob;
}

export interface UploadFailure {
    error: string;
    retryable: boolean;
}

const slots = createLimiter(MAX_CONCURRENT_UPLOADS);

// Retries reuse the client key, so a repeat after a lost response returns the saved photo...
export async function uploadWithRetries(shot: ShotUpload, signal: AbortSignal): Promise<Photo> {
    for (let attempt = 1; ; attempt++) {
        await slots.acquire(signal);

        try {
            return await upload(shot);
        } catch (error) {
            if (attempt >= MAX_ATTEMPTS || !isTransient(error)) {
                throw error;
            }
        } finally {
            slots.release();
        }

        await sleep(backoff(attempt), signal);
    }
}

export async function removeShot(batchId: number, clientKey: string): Promise<void> {
    await http.getClient().request({
        method: 'delete',
        url: `/capture-batches/${batchId}/photos/${clientKey}`,
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(REMOVE_TIMEOUT_MS),
    });
}

// Done is idempotent on the server, so a lost response is safe to send again...
export async function finishBatch(batchId: number, clientKeys: string[]): Promise<CaptureBatch> {
    const response = await http.getClient().request({
        method: 'post',
        url: `/capture-batches/${batchId}/completion`,
        data: { client_keys: clientKeys },
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(FINISH_TIMEOUT_MS),
    });

    return JSON.parse(response.data) as CaptureBatch;
}

export function describeFailure(error: unknown): UploadFailure {
    const status = responseStatus(error);

    if (status === 422) {
        return { error: firstValidationError(error), retryable: false };
    }

    if (status === 409) {
        return { error: 'This capture is finished, so the shot cannot change.', retryable: false };
    }

    if (status === 404 || status === 413) {
        return { error: 'This shot cannot be saved.', retryable: false };
    }

    return { error: 'Upload failed. Check your connection, then retry.', retryable: true };
}

export function isAbort(error: unknown): boolean {
    return error instanceof DOMException && error.name === 'AbortError';
}

async function upload(shot: ShotUpload): Promise<Photo> {
    const data = new FormData();
    data.append('client_key', shot.clientKey);
    data.append('position', String(shot.position));
    data.append('photo', shot.file, fileName(shot));

    const response = await http.getClient().request({
        method: 'post',
        url: `/capture-batches/${shot.batchId}/photos`,
        data,
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    });

    return JSON.parse(response.data) as Photo;
}

function fileName(shot: ShotUpload): string {
    if (shot.file instanceof File && shot.file.name) {
        return shot.file.name;
    }

    return `shot-${shot.position}.jpg`;
}

export function isTransient(error: unknown): boolean {
    const status = responseStatus(error);

    return status === undefined || status === 408 || status === 429 || status >= 500;
}

// Capped exponential backoff with full jitter...
function backoff(attempt: number): number {
    const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1));

    return Math.random() * ceiling;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();

        const timer = setTimeout(() => {
            signal.removeEventListener('abort', cancel);
            resolve();
        }, ms);
        const cancel = () => {
            clearTimeout(timer);
            reject(signal.reason);
        };

        signal.addEventListener('abort', cancel, { once: true });
    });
}

function createLimiter(max: number) {
    let active = 0;
    const waiting = new Set<() => void>();

    async function acquire(signal: AbortSignal): Promise<void> {
        while (active >= max) {
            signal.throwIfAborted();

            await new Promise<void>((resolve) => {
                const wake = () => {
                    waiting.delete(wake);
                    signal.removeEventListener('abort', wake);
                    resolve();
                };

                waiting.add(wake);
                signal.addEventListener('abort', wake, { once: true });
            });
        }

        signal.throwIfAborted();
        active++;
    }

    function release(): void {
        active--;

        const [next] = waiting;
        next?.();
    }

    return { acquire, release };
}

function responseStatus(error: unknown): number | undefined {
    if (typeof error === 'object' && error !== null && 'response' in error) {
        const { response } = error as { response: { status: number } };

        return response.status;
    }

    return undefined;
}

function firstValidationError(error: unknown): string {
    try {
        const { response } = error as { response: { data: string } };
        const body = JSON.parse(response.data) as { errors?: Record<string, string[]> };
        const first = Object.values(body.errors ?? {})[0]?.[0];

        return first ?? 'This shot cannot be saved.';
    } catch {
        return 'This shot cannot be saved.';
    }
}
