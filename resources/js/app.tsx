import '../css/app.css';
import { createInertiaApp, router } from '@inertiajs/react';

import { start as startOutbox } from '@/capture/outbox';

void createInertiaApp({
    serverHead: true,
    progress: {
        color: '#F53003',
    },
});

if (typeof window !== 'undefined') {
    startOutbox();
}

if (import.meta.env.DEV && typeof document !== 'undefined') {
    document.addEventListener('laravel:restarted', (event) => {
        event.preventDefault();
        router.reload();
    });
}
