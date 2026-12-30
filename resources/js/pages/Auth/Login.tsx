import { Form, Head } from '@inertiajs/react';

import AppLayout from '@/layouts/AppLayout';

export default function Login() {
    return (
        <AppLayout>
            <Head title="Log in" />

            <h1 className="mb-4 text-lg font-medium">Log in</h1>

            <Form action="/login" method="post" className="flex flex-col gap-4" resetOnError={['password']}>
                {({ errors, processing }) => (
                    <>
                        <label className="flex flex-col gap-1 text-sm">
                            Email
                            <input
                                type="email"
                                name="email"
                                autoComplete="email"
                                required
                                className="rounded border border-[#e3e3e0] px-3 py-2"
                            />
                            {errors.email && <span className="text-red-700">{errors.email}</span>}
                        </label>

                        <label className="flex flex-col gap-1 text-sm">
                            Password
                            <input
                                type="password"
                                name="password"
                                autoComplete="current-password"
                                required
                                className="rounded border border-[#e3e3e0] px-3 py-2"
                            />
                            {errors.password && <span className="text-red-700">{errors.password}</span>}
                        </label>

                        <button
                            type="submit"
                            disabled={processing}
                            className="rounded bg-[#1b1b18] px-4 py-2 text-white disabled:opacity-50"
                        >
                            Log in
                        </button>
                    </>
                )}
            </Form>
        </AppLayout>
    );
}
