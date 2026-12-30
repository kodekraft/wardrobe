import { retryNow, useOutbox } from '@/capture/outbox';
import { count } from '@/capture/summary';

// Uploads keep running on every page, so every page says what is still on the device...
export default function UploadStatus() {
    const outbox = useOutbox();

    let pending = 0;
    let failed = 0;

    for (const shot of outbox.shots.values()) {
        if (shot.status === 'failed') {
            failed++;
        } else {
            pending++;
        }
    }

    const finishing = [...outbox.completions.values()].filter((completion) => completion.status !== 'failed').length;

    if (pending === 0 && failed === 0 && finishing === 0 && !outbox.warning) {
        return null;
    }

    return (
        <div className="mb-3 rounded border border-[#19140035] p-3 text-sm" role="status">
            {pending > 0 && (
                <p>
                    {outbox.online
                        ? `Uploading ${count(pending, 'shot')}…`
                        : `Offline. ${count(pending, 'shot')} wait on this device and upload when you reconnect.`}
                </p>
            )}
            {pending === 0 && finishing > 0 && <p>Sending Done to the server…</p>}
            {failed > 0 && (
                <p className="text-red-700">
                    {count(failed, 'shot')} failed to upload.{' '}
                    <button type="button" className="underline" onClick={retryNow}>
                        Retry now
                    </button>
                </p>
            )}
            {outbox.warning && <p className="text-red-700">{outbox.warning}</p>}
        </div>
    );
}
