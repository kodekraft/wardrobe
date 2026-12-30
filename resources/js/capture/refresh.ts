import { router } from '@inertiajs/react';
import { useEffect, useRef } from 'react';

import { useOutbox } from '@/capture/outbox';

const REFRESH_DELAY_MS = 1_000;

/** Reload the server's counts after the outbox saves a shot or delivers Done. */
export function useRefreshOnSave(only: string[]): void {
    const { deliveries } = useOutbox();
    const first = useRef(deliveries);
    const props = only.join(',');

    useEffect(() => {
        if (deliveries === first.current) {
            return;
        }

        const timer = setTimeout(() => router.reload({ only: props.split(',') }), REFRESH_DELAY_MS);

        return () => clearTimeout(timer);
    }, [deliveries, props]);
}
