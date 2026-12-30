import { Head, http } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import type { ChangeEvent } from 'react';

import AppLayout from '@/layouts/AppLayout';
import type { CaptureBatch, Photo } from '@/types/models';

interface Props {
    batch: CaptureBatch;
    photos: Photo[];
}

interface PendingShot {
    clientKey: string;
    position: number;
    file: File;
    previewUrl: string;
    status: 'uploading' | 'failed';
    error?: string;
    retryable?: boolean;
}

const UPLOAD_TIMEOUT_MS = 60_000;
const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp';

export default function Show({ batch, photos }: Props) {
    const [uploaded, setUploaded] = useState<Photo[]>([]);
    const [pending, setPending] = useState<PendingShot[]>([]);

    const saved = mergeByKey(photos, uploaded);
    const isUploading = pending.some((shot) => shot.status === 'uploading');

    useEffect(() => {
        if (!isUploading) {
            return;
        }

        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);

        return () => window.removeEventListener('beforeunload', warn);
    }, [isUploading]);

    function takeShots(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';

        const start = nextPosition(saved, pending);
        const shots: PendingShot[] = files.map((file, index) => ({
            clientKey: uuid(),
            position: start + index,
            file,
            previewUrl: URL.createObjectURL(file),
            status: 'uploading',
        }));

        setPending((current) => [...current, ...shots]);
        shots.forEach((shot) => void upload(shot));
    }

    function retry(shot: PendingShot) {
        const retrying = { ...shot, status: 'uploading' as const, error: undefined };
        setPending((current) => current.map((item) => (item.clientKey === shot.clientKey ? retrying : item)));
        void upload(retrying);
    }

    function discard(shot: PendingShot) {
        URL.revokeObjectURL(shot.previewUrl);
        setPending((current) => current.filter((item) => item.clientKey !== shot.clientKey));
    }

    async function upload(shot: PendingShot) {
        const data = new FormData();
        data.append('client_key', shot.clientKey);
        data.append('position', String(shot.position));
        data.append('photo', shot.file);

        try {
            const response = await http.getClient().request({
                method: 'post',
                url: `/capture-batches/${batch.id}/photos`,
                data,
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
            });
            const photo = JSON.parse(response.data) as Photo;

            setUploaded((current) => mergeByKey(current, [photo]));
            discard(shot);
        } catch (error) {
            const failure = describeFailure(error);
            setPending((current) =>
                current.map((item) => (item.clientKey === shot.clientKey ? { ...item, ...failure } : item)),
            );
        }
    }

    return (
        <AppLayout>
            <Head title="Capture" />

            <div className="mb-4 flex items-center justify-between gap-4">
                <h1 className="text-lg font-medium">Capture</h1>
                <p className="text-sm text-[#706f6c]" role="status">
                    {saved.length} {saved.length === 1 ? 'shot' : 'shots'} saved
                    {pending.length > 0 && ` · ${pending.length} not saved yet`}
                </p>
            </div>

            <label className="mb-6 flex cursor-pointer items-center justify-center rounded bg-[#1b1b18] px-4 py-3 text-white">
                Take a shot
                <input
                    type="file"
                    accept={ACCEPTED_TYPES}
                    capture="environment"
                    className="sr-only"
                    onChange={takeShots}
                />
            </label>

            <ol className="grid grid-cols-3 gap-2">
                {saved.map((photo) => (
                    <li key={photo.client_key} className="relative">
                        <img
                            src={`/capture-batches/${batch.id}/photos/${photo.id}`}
                            alt={`Shot ${photo.position}`}
                            className="aspect-square w-full rounded object-cover"
                        />
                        <span className="absolute top-1 left-1 rounded bg-white/80 px-1 text-xs">
                            {photo.position} · Saved
                        </span>
                    </li>
                ))}
                {pending.map((shot) => (
                    <li key={shot.clientKey} className="relative">
                        <img
                            src={shot.previewUrl}
                            alt={`Shot ${shot.position}, not saved yet`}
                            className="aspect-square w-full rounded object-cover opacity-50"
                        />
                        <span className="absolute top-1 left-1 rounded bg-white/80 px-1 text-xs">
                            {shot.position} · {shot.status === 'uploading' ? 'Saving…' : 'Not saved'}
                        </span>
                        {shot.status === 'failed' && (
                            <div className="absolute inset-x-1 bottom-1 flex flex-col gap-1 rounded bg-white/90 p-1 text-xs">
                                <span className="text-red-700">{shot.error}</span>
                                <div className="flex gap-2">
                                    {shot.retryable && (
                                        <button type="button" className="underline" onClick={() => retry(shot)}>
                                            Retry
                                        </button>
                                    )}
                                    <button type="button" className="underline" onClick={() => discard(shot)}>
                                        Discard
                                    </button>
                                </div>
                            </div>
                        )}
                    </li>
                ))}
            </ol>
        </AppLayout>
    );
}

function mergeByKey(base: Photo[], additions: Photo[]): Photo[] {
    const byKey = new Map(base.map((photo) => [photo.client_key, photo]));
    additions.forEach((photo) => byKey.set(photo.client_key, photo));

    return Array.from(byKey.values()).sort((a, b) => a.position - b.position);
}

function nextPosition(saved: Photo[], pending: PendingShot[]): number {
    const positions = [...saved.map((photo) => photo.position), ...pending.map((shot) => shot.position)];

    return Math.max(0, ...positions) + 1;
}

function describeFailure(error: unknown): Pick<PendingShot, 'status' | 'error' | 'retryable'> {
    const status = responseStatus(error);

    if (status === 422) {
        return { status: 'failed', error: firstValidationError(error), retryable: false };
    }

    if (status === 404 || status === 413) {
        return { status: 'failed', error: 'This shot cannot be saved.', retryable: false };
    }

    return { status: 'failed', error: 'Upload failed. Check your connection, then retry.', retryable: true };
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

// crypto.randomUUID needs a secure context, and a phone on the LAN reaches the dev server over plain HTTP...
function uuid(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
