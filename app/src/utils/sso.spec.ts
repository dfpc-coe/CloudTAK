import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../std.ts', () => ({
    server: { POST: vi.fn() },
    stdurl: (url: string) => new URL(url, 'https://example.com')
}));

import { appCallback, completeSSO, createChallenge, onAppSSOCallback, ssoCallback, startSSO, supportsNativeSSO, versionAtLeast } from './sso.ts';

describe('sso', () => {
    it('reads the outcome of a login from a query', () => {
        expect(ssoCallback({ code: 'abc' })).toEqual({ code: 'abc' });
        expect(ssoCallback({ sso_error: 'Denied', code: 'abc' })).toEqual({ error: 'Denied' });
        expect(ssoCallback({ redirect: '/menu' })).toBeNull();
        expect(ssoCallback({ code: ['a', 'b'] })).toBeNull();
        expect(ssoCallback({ code: '' })).toBeNull();
    });

    it('creates a challenge the server accepts', async () => {
        const { verifier, challenge } = await createChallenge();

        expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(challenge).not.toEqual(verifier);
    });

    it('refuses a code for a login this device did not start', async () => {
        await expect(completeSSO('abc')).rejects.toThrow(/not started on this device/);
    });

    it('reads the outcome of a login from the URL the app was opened with', () => {
        expect(appCallback('io.cloudtak.app://login?code=abc')).toEqual({ code: 'abc' });
        expect(appCallback('io.cloudtak.app://login?sso_error=Denied')).toEqual({ error: 'Denied' });
        expect(appCallback('io.cloudtak.app://other?code=abc')).toBeNull();
        expect(appCallback('https://example.com/login?code=abc')).toBeNull();
    });

    describe('desktop shell', () => {
        afterEach(() => {
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
        });

        it('is supported once the shell can return a login', async () => {
            expect(await supportsNativeSSO()).toBe(false);

            vi.stubGlobal('__cloudtakSSO', { take: vi.fn() });
            expect(await supportsNativeSSO()).toBe(true);
        });

        it('asks the server to return to the app by its URL scheme', async () => {
            vi.stubGlobal('__TAURI_INTERNALS__', {});
            const assign = vi.fn();
            vi.stubGlobal('location', { assign });

            await startSSO();

            const url = assign.mock.calls[0][0] as URL;
            expect(url.pathname).toBe('/api/login/oidc');
            expect(url.searchParams.get('app')).toBe('true');
            expect(url.searchParams.get('challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
        });

        it('receives the login the app was launched with and each later one', async () => {
            const take = vi.fn()
                .mockResolvedValueOnce('io.cloudtak.app://login?code=first')
                .mockResolvedValueOnce('io.cloudtak.app://login?sso_error=Denied')
                .mockResolvedValue(null);
            vi.stubGlobal('__cloudtakSSO', { take });

            const handler = vi.fn();
            const stop = await onAppSSOCallback(handler);
            await vi.waitFor(() => expect(handler).toHaveBeenCalledWith({ code: 'first' }));

            window.dispatchEvent(new Event('cloudtak:sso'));
            await vi.waitFor(() => expect(handler).toHaveBeenCalledWith({ error: 'Denied' }));

            stop();
            window.dispatchEvent(new Event('cloudtak:sso'));
            await Promise.resolve();
            expect(take).toHaveBeenCalledTimes(2);
        });
    });

    it('compares app versions numerically', () => {
        expect(versionAtLeast('14.20.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.100.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('15.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.19.2', '14.20.0')).toBe(false);
    });
});
