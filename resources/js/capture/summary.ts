import type { BatchProgress } from '@/capture/outbox';
import type { CaptureBatch } from '@/types/models';

export function count(n: number, noun: string): string {
    return `${n} ${n === 1 ? noun : `${noun}s`}`;
}

// Only the server's counts can say that a capture is complete...
export function serverSummary(batch: CaptureBatch, stored: number): string {
    if (batch.ready_for_cataloging_at) {
        return `All ${count(stored, 'shot')} stored · Ready for cataloging`;
    }

    if (batch.completed_at) {
        return `All ${count(stored, 'shot')} stored · Queued for cataloging`;
    }

    if (batch.expected_photos) {
        return `${stored} of ${count(batch.expected_photos, 'shot')} stored`;
    }

    return `${count(stored, 'shot')} stored`;
}

export function deviceSummary(progress: BatchProgress, online: boolean): string | undefined {
    const parts: string[] = [];

    if (progress.pending > 0) {
        parts.push(`${progress.pending} ${online ? 'uploading' : 'waiting on this device'}`);
    }

    if (progress.failed > 0) {
        parts.push(`${progress.failed} failed`);
    }

    if (progress.finishing && progress.pending === 0 && progress.failed === 0) {
        parts.push('Done is waiting to reach the server');
    }

    if (progress.finishError) {
        parts.push(progress.finishError);
    }

    return parts.length > 0 ? parts.join(' · ') : undefined;
}
