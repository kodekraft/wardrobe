import inertia from '@inertiajs/vite';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import laravel from 'laravel-vite-plugin';
import fs from 'node:fs';

import { loadEnv } from 'vite';
import { defineConfig, lazyPlugins } from 'vite-plus';

export default defineConfig(({ isSsrBuild, mode }) => ({
    lint: {
        ignorePatterns: ['public/**', 'bootstrap/ssr/**', 'storage/**', 'target/**'],
        options: { denyWarnings: true, typeAware: true, typeCheck: true },
    },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        ignorePatterns: ['**/*.md', 'resources/views/**'],
    },
    plugins: lazyPlugins(() => [
        laravel({
            input: 'resources/js/app.tsx',
            refresh: ['resources/views/**'],
            detectTls: false,
        }),
        inertia(),
        react(),
        tailwindcss(),
    ]),
    ssr: isSsrBuild ? { noExternal: true } : undefined,
    server: {
        ...devServerAddress(loadEnv(mode, process.cwd(), '')),
        watch: { ignored: ['**/storage/**', '**/target/**'] },
    },
}));

function devServerAddress(env: Record<string, string>) {
    if (!env.LAN_HOST) {
        return { host: 'localhost' };
    }

    return {
        host: '0.0.0.0',
        origin: `https://${env.LAN_HOST}:5173`,
        // With an explicit origin, laravel-vite-plugin allows only Vite's own origin, so pages proxied by Caddy need theirs listed...
        cors: { origin: [`https://${env.LAN_HOST}:${env.LAN_HTTPS_PORT || 8443}`] },
        hmr: { host: env.LAN_HOST },
        https: {
            cert: fs.readFileSync(env.LAN_TLS_CERT || 'storage/tls/local.pem'),
            key: fs.readFileSync(env.LAN_TLS_KEY || 'storage/tls/local-key.pem'),
        },
    };
}
