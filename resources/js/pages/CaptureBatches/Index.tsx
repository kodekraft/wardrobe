import { Form, Head, Link } from '@inertiajs/react';

import { progressFor, useOutbox } from '@/capture/outbox';
import { useRefreshOnSave } from '@/capture/refresh';
import { deviceSummary, serverSummary } from '@/capture/summary';
import AppLayout from '@/layouts/AppLayout';
import type { CaptureBatch } from '@/types/models';

interface Props {
    batches: CaptureBatch[];
}

export default function Index({ batches }: Props) {
    const outbox = useOutbox();

    useRefreshOnSave(['batches']);

    return (
        <AppLayout>
            <Head title="Capture sessions" />

            <div className="mb-6 flex items-center justify-between gap-4">
                <h1 className="text-lg font-medium">Capture sessions</h1>
                <Form action="/capture-batches" method="post">
                    {({ processing }) => (
                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-sm text-white disabled:opacity-50"
                        >
                            Start a capture
                        </button>
                    )}
                </Form>
            </div>

            {batches.length === 0 ? (
                <p className="text-sm text-[#706f6c]">You have no capture sessions yet.</p>
            ) : (
                <ul className="flex flex-col divide-y divide-[#e3e3e0]">
                    {batches.map((batch) => {
                        const progress = progressFor(outbox, batch.id);
                        const finished = batch.done_at !== null || progress.finishing;
                        const device = deviceSummary(progress, outbox.online);

                        return (
                            <li key={batch.id}>
                                <Link
                                    href={`/capture-batches/${batch.id}`}
                                    className="flex items-center justify-between gap-4 py-3"
                                >
                                    <span>{new Date(batch.created_at).toLocaleString()}</span>
                                    <span className="flex flex-col items-end text-right text-sm text-[#706f6c]">
                                        <span>
                                            {serverSummary(batch, batch.photos_count ?? 0)}
                                            {!finished && ' · Resume'}
                                        </span>
                                        {device && (
                                            <span className={progress.failed > 0 ? 'text-red-700' : undefined}>
                                                {device}
                                            </span>
                                        )}
                                    </span>
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            )}
        </AppLayout>
    );
}
