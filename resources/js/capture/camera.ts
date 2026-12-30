import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { MAX_UPLOAD_BYTES } from '@/capture/uploads';

export type CameraState =
    | { status: 'starting' }
    | { status: 'live' }
    | { status: 'paused' }
    | { status: 'unavailable'; message: string };

// Ideal values let the browser pick the closest mode, which is the full sensor size on most phones...
const CONSTRAINTS: MediaStreamConstraints = {
    audio: false,
    video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 4032 },
        height: { ideal: 3024 },
    },
};

const JPEG_QUALITY = 0.92;
const FALLBACK_JPEG_QUALITY = 0.8;

export function useCamera(video: RefObject<HTMLVideoElement | null>) {
    const [state, setState] = useState<CameraState>({ status: 'starting' });
    const stream = useRef<MediaStream | null>(null);
    const generation = useRef(0);
    const wanted = useRef(false);
    const paused = useRef(false);

    const stop = useCallback(() => {
        generation.current++;
        stream.current?.getTracks().forEach((track) => track.stop());
        stream.current = null;

        if (video.current) {
            video.current.srcObject = null;
        }
    }, [video]);

    const start = useCallback(async () => {
        stop();
        const current = generation.current;
        wanted.current = false;

        if (!navigator.mediaDevices?.getUserMedia) {
            setState({ status: 'unavailable', message: unsupportedMessage() });

            return;
        }

        wanted.current = true;
        setState({ status: 'starting' });

        try {
            const opened = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);

            if (current !== generation.current) {
                opened.getTracks().forEach((track) => track.stop());

                return;
            }

            stream.current = opened;

            if (video.current) {
                video.current.srcObject = opened;
                await video.current.play();
            }

            setState({ status: 'live' });
        } catch (error) {
            if (current === generation.current) {
                wanted.current = false;
                setState({ status: 'unavailable', message: permissionMessage(error) });
            }
        }
    }, [stop, video]);

    useEffect(() => {
        void start();

        return stop;
    }, [start, stop]);

    useEffect(() => {
        const pause = () => {
            if (wanted.current && !paused.current) {
                paused.current = true;
                stop();
                setState({ status: 'paused' });
            }
        };
        const followVisibility = () => {
            if (document.visibilityState === 'hidden') {
                pause();
            } else if (paused.current) {
                paused.current = false;
                void start();
            }
        };

        document.addEventListener('visibilitychange', followVisibility);
        window.addEventListener('pagehide', pause);

        return () => {
            document.removeEventListener('visibilitychange', followVisibility);
            window.removeEventListener('pagehide', pause);
        };
    }, [start, stop]);

    return { state, retry: start };
}

export async function takeFrame(video: HTMLVideoElement): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    try {
        const context = canvas.getContext('2d');

        if (!context || canvas.width === 0 || canvas.height === 0) {
            throw new Error('The camera has no frame to capture yet.');
        }

        context.drawImage(video, 0, 0, canvas.width, canvas.height);

        const blob = await encode(canvas, JPEG_QUALITY);

        return blob.size <= MAX_UPLOAD_BYTES ? blob : await encode(canvas, FALLBACK_JPEG_QUALITY);
    } finally {
        // iOS caps total canvas memory, so release the bitmap at once...
        canvas.width = 0;
        canvas.height = 0;
    }
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('The camera frame could not be encoded.'))),
            'image/jpeg',
            quality,
        );
    });
}

function unsupportedMessage(): string {
    if (!window.isSecureContext) {
        return 'The camera needs a secure (HTTPS) connection. Use Library to choose photos.';
    }

    return 'This browser cannot open the camera. Use Library to choose photos.';
}

function permissionMessage(error: unknown): string {
    const name = error instanceof DOMException ? error.name : '';

    switch (name) {
        case 'NotAllowedError':
        case 'SecurityError':
            return 'Camera access is off. Allow camera access for this site in your browser settings, or use Library.';
        case 'NotFoundError':
        case 'OverconstrainedError':
            return 'No camera was found. Use Library to choose photos.';
        case 'NotReadableError':
        case 'AbortError':
            return 'Another app is using the camera. Close it and try again, or use Library.';
        default:
            return 'The camera did not start. Try again, or use Library.';
    }
}
