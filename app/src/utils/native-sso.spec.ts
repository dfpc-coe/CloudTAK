import { describe, expect, it, vi } from 'vitest';

vi.mock('../std.ts', () => ({
    server: { POST: vi.fn() },
    stdurl: (url: string) => new URL(url, 'https://example.com')
}));

import { createChallenge, parseSSOCallback, versionAtLeast } from './native-sso.ts';

describe('native-sso', () => {
    it('only accepts callbacks on the app login URL', () => {
        expect(parseSSOCallback('io.cloudtak.app://login?code=abc')).toEqual({ code: 'abc' });
        expect(parseSSOCallback('io.cloudtak.app://login?sso_error=Denied&code=abc')).toEqual({ error: 'Denied' });
        expect(parseSSOCallback('io.cloudtak.app://login')).toBeNull();
        expect(parseSSOCallback('io.cloudtak.app://other?code=abc')).toBeNull();
        expect(parseSSOCallback('https://example.com/login?code=abc')).toBeNull();
        expect(parseSSOCallback('not a url')).toBeNull();
    });

    it('creates a challenge the server accepts', async () => {
        const { verifier, challenge } = await createChallenge();

        expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(challenge).not.toEqual(verifier);
    });

    it('compares app versions numerically', () => {
        expect(versionAtLeast('14.20.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.100.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('15.0', '14.20.0')).toBe(true);
        expect(versionAtLeast('14.19.2', '14.20.0')).toBe(false);
    });
});
