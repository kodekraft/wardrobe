import { Form, Link, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';

import UploadStatus from '@/components/UploadStatus';
import type { SharedProps } from '@/types/models';

export default function AppLayout({ children }: { children: ReactNode }) {
    const { auth } = usePage<SharedProps>().props;

    return (
        <div className="min-h-screen bg-[#FDFDFC] text-[#1b1b18]">
            <header className="mx-auto flex max-w-xl items-center justify-between gap-4 p-4">
                <Link href="/capture-batches" className="font-medium">
                    Wardrobe
                </Link>
                {auth.user && !auth.automatic && (
                    <Form action="/logout" method="post">
                        <button type="submit" className="text-sm text-[#706f6c] underline underline-offset-4">
                            Log out
                        </button>
                    </Form>
                )}
            </header>
            <main className="mx-auto max-w-xl p-4">
                <UploadStatus />
                {children}
            </main>
        </div>
    );
}
