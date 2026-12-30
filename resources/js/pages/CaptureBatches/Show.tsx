import { Head, Link, router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';

import { takeFrame, useCamera } from '@/capture/camera';
import {
    finish,
    forget,
    hold,
    keep,
    preview,
    progressFor,
    release,
    retry,
    snapshot,
    untilKept,
    useOutbox,
} from '@/capture/outbox';
import type { OutboxState } from '@/capture/outbox';
import { useRefreshOnSave } from '@/capture/refresh';
import { count, deviceSummary, serverSummary } from '@/capture/summary';
import { removeShot } from '@/capture/uploads';
import AppLayout from '@/layouts/AppLayout';
import type { CaptureBatch, Photo } from '@/types/models';

interface Props {
    batch: CaptureBatch;
    photos: Photo[];
}

interface Shot {
    clientKey: string;
    position: number;
    previewUrl?: string;
    removing?: boolean;
}

type ShotStatus = 'saving' | 'waiting' | 'saved' | 'failed' | 'removing';

interface ShotView {
    status: ShotStatus;
    error?: string;
    retryable?: boolean;
}

const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp';

export default function Show({ batch, photos }: Props) {
    const outbox = useOutbox();
    const progress = progressFor(outbox, batch.id);

    if (batch.done_at || progress.finishing) {
        return <FinishedCapture batch={batch} photos={photos} />;
    }

    return <CaptureSession batch={batch} photos={photos} />;
}

function CaptureSession({ batch, photos }: Props) {
    const outbox = useOutbox();
    const [shots, setShots] = useState<Shot[]>(() => photos.map(savedShot));
    const [serverKeys] = useState(() => new Set(photos.map((photo) => photo.client_key)));
    const [hydrated, setHydrated] = useState(false);
    const [adding, setAdding] = useState(0);
    const [finishing, setFinishing] = useState(false);
    const [notice, setNotice] = useState<string>();
    const [retaking, setRetaking] = useState(false);
    const video = useRef<HTMLVideoElement>(null);
    const library = useRef<HTMLInputElement>(null);
    const strip = useRef<HTMLOListElement>(null);
    const nextPosition = useRef(Math.max(0, ...photos.map((photo) => photo.position)) + 1);
    const previews = useRef(new Set<string>());
    const capturing = useRef(false);
    const camera = useCamera(video);

    const views = shots.map((shot) => viewOf(shot, outbox, serverKeys));
    const saved = views.filter((view) => view.status === 'saved').length;
    const unsaved = shots.length - saved;
    const blocked = views.some(
        (view) => view.status === 'removing' || (view.status === 'failed' && view.retryable === false),
    );
    const canFinish = hydrated && adding === 0 && shots.length > 0 && !blocked && !finishing;
    const last = shots.at(-1);
    const finishError = progressFor(outbox, batch.id).finishError;

    // Shots left on the device by an earlier visit join the strip once the outbox has loaded...
    useEffect(() => {
        if (!outbox.ready || hydrated) {
            return;
        }

        const show = (clientKey: string, blob: Blob) => {
            const previewUrl = URL.createObjectURL(blob);
            previews.current.add(previewUrl);
            setShots((current) =>
                current.map((shot) => (shot.clientKey === clientKey ? { ...shot, previewUrl } : shot)),
            );
        };

        const pending = [...outbox.shots.values()].filter(
            (shot) => shot.batchId === batch.id && !serverKeys.has(shot.clientKey),
        );

        nextPosition.current = Math.max(nextPosition.current, ...pending.map((shot) => shot.position + 1));
        setShots((current) =>
            [...current, ...pending.map((shot) => ({ clientKey: shot.clientKey, position: shot.position }))].sort(
                (a, b) => a.position - b.position,
            ),
        );
        setHydrated(true);

        for (const shot of pending) {
            void preview(shot.clientKey).then((blob) => {
                if (blob) {
                    show(shot.clientKey, blob);
                }
            });
        }
    }, [outbox.ready, outbox.shots, hydrated, batch.id, serverKeys]);

    useEffect(() => {
        const urls = previews.current;

        return () => urls.forEach((url) => URL.revokeObjectURL(url));
    }, []);

    useEffect(() => {
        strip.current?.scrollTo({ left: strip.current.scrollWidth, behavior: 'smooth' });
    }, [shots.length]);

    function mark(clientKey: string, removing: boolean) {
        setShots((current) => current.map((shot) => (shot.clientKey === clientKey ? { ...shot, removing } : shot)));
    }

    // Each shot is on the device before it appears, so a reload cannot lose it...
    async function add(files: Blob[]) {
        setAdding((current) => current + files.length);

        try {
            for (const file of files) {
                const clientKey = uuid();
                const position = nextPosition.current++;
                const kept = await keep({ clientKey, batchId: batch.id, position, blob: file });
                const previewUrl = URL.createObjectURL(kept.preview);
                previews.current.add(previewUrl);

                setShots((current) => [...current, { clientKey, position, previewUrl }]);
                setAdding((current) => current - 1);
            }
        } catch {
            setAdding(0);
            setNotice('The shot could not be kept. Try again.');
        }
    }

    // The server may hold a shot whose response never arrived, so every removal asks it to delete the key...
    async function remove(shot: Shot): Promise<boolean> {
        const local = snapshot().shots.get(shot.clientKey);
        const neverSent = local?.status === 'failed' && local.retryable === false && !serverKeys.has(shot.clientKey);
        setNotice(undefined);
        mark(shot.clientKey, true);

        await hold(shot.clientKey);

        try {
            if (!neverSent) {
                await removeShot(batch.id, shot.clientKey);
            }
        } catch {
            release(shot.clientKey);
            mark(shot.clientKey, false);
            setNotice('Could not remove the shot. Check your connection, then try again.');

            return false;
        }

        await forget(shot.clientKey);
        setShots((current) => current.filter((item) => item.clientKey !== shot.clientKey));
        forgetPreview(shot.previewUrl);

        if (nextPosition.current === shot.position + 1) {
            nextPosition.current = shot.position;
        }

        return true;
    }

    function undo() {
        if (last && !last.removing) {
            setRetaking(false);
            void remove(last).then(setRetaking);
        }
    }

    async function capture() {
        if (!video.current || capturing.current) {
            return;
        }

        capturing.current = true;
        setNotice(undefined);

        try {
            const frame = await takeFrame(video.current);
            await add([frame]);
            setRetaking(false);
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'The shot could not be taken.');
        } finally {
            capturing.current = false;
        }
    }

    function importFiles(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.target.files ?? []);
        event.target.value = '';

        if (files.length > 0) {
            setNotice(undefined);
            void add(files);
        }
    }

    // Done leaves only after every shot is on the device or the server. Uploads continue on the next page...
    async function done() {
        if (!canFinish) {
            return;
        }

        setFinishing(true);
        setNotice(undefined);

        await finish(
            batch.id,
            shots.map((shot) => shot.clientKey),
        );
        await untilKept(batch.id);

        const rejected = progressFor(snapshot(), batch.id).finishError;

        if (rejected) {
            setFinishing(false);
            setNotice(rejected);

            return;
        }

        router.visit('/capture-batches');
    }

    function forgetPreview(url: string | undefined) {
        if (url) {
            URL.revokeObjectURL(url);
            previews.current.delete(url);
        }
    }

    return (
        <AppLayout>
            <Head title="Capture" />

            <div className="mb-3 flex items-center justify-between gap-4">
                <h1 className="text-lg font-medium">Capture</h1>
                <p className="text-sm text-[#706f6c]" role="status">
                    {saved} {saved === 1 ? 'shot' : 'shots'} saved
                    {unsaved > 0 && ` · ${unsaved} not saved yet`}
                </p>
                <button
                    type="button"
                    disabled={!canFinish}
                    onClick={() => void done()}
                    className="rounded bg-[#1b1b18] px-4 py-2 text-sm text-white disabled:opacity-40"
                >
                    {finishing ? 'Finishing…' : 'Done'}
                </button>
            </div>

            <p className="mb-3 text-sm text-[#706f6c]">
                Photograph each garment and any of its tags, in any order. Take as many shots as you need.
            </p>

            <div className="relative mb-3 aspect-[3/4] overflow-hidden rounded bg-[#1b1b18]">
                <video
                    ref={video}
                    autoPlay
                    muted
                    playsInline
                    aria-label="Camera preview"
                    className={`h-full w-full object-cover ${camera.state.status === 'live' ? '' : 'invisible'}`}
                />
                {camera.state.status !== 'live' && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white">
                        {camera.state.status === 'unavailable' ? (
                            <>
                                <p role="alert">{camera.state.message}</p>
                                <button
                                    type="button"
                                    className="underline underline-offset-4"
                                    onClick={() => void camera.retry()}
                                >
                                    Try the camera again
                                </button>
                            </>
                        ) : (
                            <p>{camera.state.status === 'paused' ? 'Camera paused.' : 'Opening the camera…'}</p>
                        )}
                    </div>
                )}
            </div>

            <div className="mb-3 grid grid-cols-3 items-center gap-2">
                <button
                    type="button"
                    disabled={!hydrated || finishing}
                    className={`rounded border px-3 py-2 text-sm disabled:opacity-40 ${
                        camera.state.status === 'unavailable'
                            ? 'border-[#1b1b18] bg-[#1b1b18] text-white'
                            : 'border-[#19140035]'
                    }`}
                    onClick={() => library.current?.click()}
                >
                    Library
                </button>
                <button
                    type="button"
                    aria-label={retaking ? 'Retake shot' : 'Take shot'}
                    disabled={camera.state.status !== 'live' || !hydrated || finishing}
                    onClick={() => void capture()}
                    className="mx-auto flex size-16 items-center justify-center rounded-full border-4 border-[#1b1b18] bg-white disabled:opacity-40"
                >
                    <span className="size-11 rounded-full bg-[#1b1b18]" />
                </button>
                <button
                    type="button"
                    disabled={!last || last.removing || finishing}
                    onClick={undo}
                    className="rounded border border-[#19140035] px-3 py-2 text-sm disabled:opacity-40"
                >
                    Undo last
                </button>
                <input
                    ref={library}
                    type="file"
                    accept={ACCEPTED_TYPES}
                    multiple
                    className="sr-only"
                    tabIndex={-1}
                    aria-hidden="true"
                    onChange={importFiles}
                />
            </div>

            {(notice || finishError || retaking || finishing || blocked) && (
                <p className="mb-3 text-sm" role="status">
                    {notice ??
                        finishError ??
                        (finishing
                            ? 'Uploading the shots this device cannot keep. Keep this page open.'
                            : blocked
                              ? 'Discard the shots that cannot be saved, then choose Done.'
                              : 'Last shot removed. Take the shot again.')}
                </p>
            )}

            <ol ref={strip} aria-label="Recent shots" className="flex snap-x gap-2 overflow-x-auto pb-2">
                {shots.map((shot, index) => {
                    const view = views[index];

                    return (
                        <li key={shot.clientKey} className="relative w-28 shrink-0 snap-end">
                            <img
                                src={shot.previewUrl ?? `/capture-batches/${batch.id}/photos/${shot.clientKey}`}
                                alt={`Shot ${index + 1}${view.status === 'saved' ? '' : ', not saved yet'}`}
                                loading="lazy"
                                decoding="async"
                                className={`aspect-square w-full rounded object-cover ${view.status === 'saved' ? '' : 'opacity-50'}`}
                            />
                            <span className="absolute top-1 left-1 rounded bg-white/80 px-1 text-xs">
                                {index + 1} · {statusLabel(view.status)}
                            </span>
                            {view.status === 'failed' && (
                                <div className="absolute inset-x-1 bottom-1 flex flex-col gap-1 rounded bg-white/90 p-1 text-xs">
                                    <span className="text-red-700">{view.error}</span>
                                    <div className="flex gap-2">
                                        {view.retryable && (
                                            <button
                                                type="button"
                                                className="underline"
                                                onClick={() => retry(shot.clientKey)}
                                            >
                                                Retry
                                            </button>
                                        )}
                                        <button type="button" className="underline" onClick={() => void remove(shot)}>
                                            Discard
                                        </button>
                                    </div>
                                </div>
                            )}
                        </li>
                    );
                })}
            </ol>
        </AppLayout>
    );
}

function FinishedCapture({ batch, photos }: Props) {
    const outbox = useOutbox();
    const progress = progressFor(outbox, batch.id);
    const unsendable = [...outbox.shots.values()].filter(
        (shot) => shot.batchId === batch.id && shot.status === 'failed' && !shot.retryable,
    );

    useRefreshOnSave(['batch', 'photos']);

    return (
        <AppLayout>
            <Head title="Capture" />

            <div className="mb-3 flex items-center justify-between gap-4">
                <h1 className="text-lg font-medium">Capture finished</h1>
                <Link href="/capture-batches" className="text-sm underline underline-offset-4">
                    All captures
                </Link>
            </div>

            <p className="mb-3 text-sm" role="status">
                {[serverSummary(batch, photos.length), deviceSummary(progress, outbox.online)]
                    .filter(Boolean)
                    .join(' · ')}
            </p>

            {unsendable.length > 0 && (
                <p className="mb-3 text-sm text-red-700">
                    {count(unsendable.length, 'shot')} cannot be added to this capture.{' '}
                    <button
                        type="button"
                        className="underline"
                        onClick={() => unsendable.forEach((shot) => void forget(shot.clientKey))}
                    >
                        Discard
                    </button>
                </p>
            )}

            <ol aria-label="Stored shots" className="grid grid-cols-3 gap-2">
                {photos.map((photo, index) => (
                    <li key={photo.client_key}>
                        <img
                            src={`/capture-batches/${batch.id}/photos/${photo.client_key}`}
                            alt={`Shot ${index + 1}`}
                            loading="lazy"
                            decoding="async"
                            className="aspect-square w-full rounded object-cover"
                        />
                    </li>
                ))}
            </ol>
        </AppLayout>
    );
}

function viewOf(shot: Shot, outbox: OutboxState, serverKeys: ReadonlySet<string>): ShotView {
    if (shot.removing) {
        return { status: 'removing' };
    }

    const local = outbox.shots.get(shot.clientKey);

    if (local) {
        switch (local.status) {
            case 'failed':
                return { status: 'failed', error: local.error, retryable: local.retryable };
            case 'held':
                return { status: 'removing' };
            default:
                return { status: outbox.online ? 'saving' : 'waiting' };
        }
    }

    if (outbox.saved.has(shot.clientKey) || serverKeys.has(shot.clientKey)) {
        return { status: 'saved' };
    }

    if (!outbox.ready) {
        return { status: 'saving' };
    }

    return { status: 'failed', error: 'This shot is no longer on this device.', retryable: false };
}

function savedShot(photo: Photo): Shot {
    return { clientKey: photo.client_key, position: photo.position };
}

function statusLabel(status: ShotStatus): string {
    switch (status) {
        case 'saving':
            return 'Saving…';
        case 'waiting':
            return 'Waiting';
        case 'saved':
            return 'Saved';
        case 'failed':
            return 'Failed';
        case 'removing':
            return 'Removing…';
    }
}

// crypto.randomUUID needs a secure context, and the plain HTTP dev server is not one...
function uuid(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
