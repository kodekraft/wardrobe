import { Head } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';

import { takeFrame, useCamera } from '@/capture/camera';
import { MAX_UPLOAD_BYTES, describeFailure, isAbort, removeShot, uploadWithRetries } from '@/capture/uploads';
import AppLayout from '@/layouts/AppLayout';
import type { CaptureBatch, Photo } from '@/types/models';

interface Props {
    batch: CaptureBatch;
    photos: Photo[];
}

interface Shot {
    clientKey: string;
    position: number;
    status: 'saving' | 'saved' | 'failed' | 'removing';
    photo?: Photo;
    file?: Blob;
    previewUrl?: string;
    error?: string;
    retryable?: boolean;
}

type UploadOutcome = 'saved' | 'failed' | 'cancelled';

interface RunningUpload {
    controller: AbortController;
    done: Promise<UploadOutcome>;
}

const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp';

export default function Show({ batch, photos }: Props) {
    const [shots, setShots] = useState<Shot[]>(() => photos.map(savedShot));
    const [notice, setNotice] = useState<string>();
    const [retaking, setRetaking] = useState(false);
    const video = useRef<HTMLVideoElement>(null);
    const library = useRef<HTMLInputElement>(null);
    const strip = useRef<HTMLOListElement>(null);
    const nextPosition = useRef(Math.max(0, ...photos.map((photo) => photo.position)) + 1);
    const running = useRef(new Map<string, RunningUpload>());
    const previews = useRef(new Set<string>());
    const capturing = useRef(false);
    const camera = useCamera(video);

    const saved = shots.filter((shot) => shot.status === 'saved').length;
    const unsaved = shots.length - saved;
    const isSaving = shots.some((shot) => shot.status === 'saving' || shot.status === 'removing');
    const last = shots.at(-1);

    useEffect(() => {
        if (!isSaving) {
            return;
        }

        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener('beforeunload', warn);

        return () => window.removeEventListener('beforeunload', warn);
    }, [isSaving]);

    useEffect(() => {
        const urls = previews.current;
        const uploads = running.current;

        return () => {
            uploads.forEach((upload) => upload.controller.abort());
            urls.forEach((url) => URL.revokeObjectURL(url));
        };
    }, []);

    useEffect(() => {
        strip.current?.scrollTo({ left: strip.current.scrollWidth, behavior: 'smooth' });
    }, [shots.length]);

    function update(clientKey: string, changes: Partial<Shot>) {
        setShots((current) => current.map((shot) => (shot.clientKey === clientKey ? { ...shot, ...changes } : shot)));
    }

    function add(files: Blob[]) {
        const added = files.map((file): Shot => {
            const previewUrl = URL.createObjectURL(file);
            previews.current.add(previewUrl);

            return { clientKey: uuid(), position: nextPosition.current++, status: 'saving', file, previewUrl };
        });

        setShots((current) => [...current, ...added]);
        added.forEach(start);
    }

    function start(shot: Shot) {
        if (!shot.file) {
            return;
        }

        if (shot.file.size > MAX_UPLOAD_BYTES) {
            update(shot.clientKey, { status: 'failed', error: 'This file is larger than 12 MiB.', retryable: false });

            return;
        }

        const controller = new AbortController();
        const upload = { batchId: batch.id, clientKey: shot.clientKey, position: shot.position, file: shot.file };

        const done = uploadWithRetries(upload, controller.signal).then(
            (photo): UploadOutcome => {
                if (!controller.signal.aborted) {
                    update(shot.clientKey, { status: 'saved', photo, file: undefined, error: undefined });
                    forgetPreview(shot.previewUrl);
                }

                return 'saved';
            },
            (error: unknown): UploadOutcome => {
                if (isAbort(error)) {
                    return 'cancelled';
                }

                if (!controller.signal.aborted) {
                    update(shot.clientKey, { status: 'failed', ...describeFailure(error) });
                }

                return 'failed';
            },
        );

        running.current.set(shot.clientKey, { controller, done });
        void done.finally(() => running.current.delete(shot.clientKey));
    }

    function retry(shot: Shot) {
        update(shot.clientKey, { status: 'saving', error: undefined });
        start(shot);
    }

    // The server may hold a shot whose response never arrived, so every removal asks it to delete the key...
    async function remove(shot: Shot): Promise<boolean> {
        const rejected = shot.status === 'failed' && shot.retryable === false;
        setNotice(undefined);
        update(shot.clientKey, { status: 'removing' });

        const upload = running.current.get(shot.clientKey);
        upload?.controller.abort();
        const outcome = upload ? await upload.done : shot.status;

        try {
            if (!rejected) {
                await removeShot(batch.id, shot.clientKey);
            }
        } catch {
            const restored = outcome === 'saved' ? 'saved' : 'failed';
            update(shot.clientKey, {
                status: restored,
                error: restored === 'failed' ? 'Upload stopped.' : undefined,
                retryable: true,
            });
            setNotice('Could not remove the shot. Check your connection, then try again.');

            return false;
        }

        setShots((current) => current.filter((item) => item.clientKey !== shot.clientKey));
        forgetPreview(shot.previewUrl);

        if (nextPosition.current === shot.position + 1) {
            nextPosition.current = shot.position;
        }

        return true;
    }

    function undo() {
        if (last && last.status !== 'removing') {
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
            add([await takeFrame(video.current)]);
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
            add(files);
        }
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
                    className={`rounded border px-3 py-2 text-sm ${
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
                    disabled={camera.state.status !== 'live'}
                    onClick={() => void capture()}
                    className="mx-auto flex size-16 items-center justify-center rounded-full border-4 border-[#1b1b18] bg-white disabled:opacity-40"
                >
                    <span className="size-11 rounded-full bg-[#1b1b18]" />
                </button>
                <button
                    type="button"
                    disabled={!last || last.status === 'removing'}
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

            {(notice || retaking) && (
                <p className="mb-3 text-sm" role="status">
                    {notice ?? 'Last shot removed. Take the shot again.'}
                </p>
            )}

            <ol ref={strip} aria-label="Recent shots" className="flex snap-x gap-2 overflow-x-auto pb-2">
                {shots.map((shot, index) => (
                    <li key={shot.clientKey} className="relative w-28 shrink-0 snap-end">
                        <img
                            src={shot.previewUrl ?? `/capture-batches/${batch.id}/photos/${shot.clientKey}`}
                            alt={`Shot ${index + 1}${shot.status === 'saved' ? '' : ', not saved yet'}`}
                            loading="lazy"
                            decoding="async"
                            className={`aspect-square w-full rounded object-cover ${shot.status === 'saved' ? '' : 'opacity-50'}`}
                        />
                        <span className="absolute top-1 left-1 rounded bg-white/80 px-1 text-xs">
                            {index + 1} · {statusLabel(shot)}
                        </span>
                        {shot.status === 'failed' && (
                            <div className="absolute inset-x-1 bottom-1 flex flex-col gap-1 rounded bg-white/90 p-1 text-xs">
                                <span className="text-red-700">{shot.error}</span>
                                <div className="flex gap-2">
                                    {shot.retryable && shot.file && (
                                        <button type="button" className="underline" onClick={() => retry(shot)}>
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
                ))}
            </ol>
        </AppLayout>
    );
}

function savedShot(photo: Photo): Shot {
    return { clientKey: photo.client_key, position: photo.position, status: 'saved', photo };
}

function statusLabel(shot: Shot): string {
    switch (shot.status) {
        case 'saving':
            return 'Saving…';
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
