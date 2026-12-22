import { describe, expect, it, vi } from 'vitest';

vi.mock('../std.ts', () => ({
    server: { POST: vi.fn() },
    stdurl: (url: string) => new URL(url, 'https://example.com')
}));

import { completeSSO, createChallenge, ssoCallback, versionAtLeast } from './sso.ts';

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

    it('compares app versions numerically', () => {
        expect(versionAtLeast('14.20.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.100.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('15.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.19.2', '14.20.0')).toBe(false);
    });
});
