import { describe, it, expect, vi, afterEach } from 'vitest';
import { httpErrorMessage, networkError, normalizeErrorResponse } from './std.ts';

afterEach(() => vi.unstubAllGlobals());

describe('httpErrorMessage', () => {
    it('describes known and unknown statuses', () => {
        expect(httpErrorMessage(502)).toBe('The server could not be reached - it may be restarting (HTTP 502)');
        expect(httpErrorMessage(599)).toBe('The server ran into an unexpected problem (HTTP 599)');
        expect(httpErrorMessage(418)).toBe('The request could not be completed (HTTP 418)');
    });
});

describe('networkError', () => {
    it('describes a timeout', () => {
        const err = networkError(new DOMException('aborted', 'AbortError'), { timedOut: true, url: 'http://x/api' });
        expect(err.message).toMatch(/timed out/i);
        expect((err as Error & { body: string }).body).toBe('aborted: http://x/api');
    });

    it('passes a caller abort through untouched', () => {
        const abort = new DOMException('aborted', 'AbortError');
        expect(networkError(abort)).toBe(abort);
    });

    it('distinguishes offline from unreachable', () => {
        vi.stubGlobal('navigator', { onLine: false });
        expect(networkError(new TypeError('Failed to fetch')).message).toMatch(/offline/);

        vi.stubGlobal('navigator', { onLine: true });
        const err = networkError(new TypeError('Failed to fetch'));
        expect(err.message).toMatch(/Unable to reach the server/);
        expect(err).toBeInstanceOf(TypeError);
        expect(err.cause).toBeInstanceOf(TypeError);
    });
});

describe('normalizeErrorResponse', () => {
    it('leaves successful and well formed error responses alone', async () => {
        const ok = new Response(null, { status: 204 });
        expect(await normalizeErrorResponse(ok)).toBe(ok);

        const api = new Response(JSON.stringify({ status: 400, message: 'Bad Name' }), { status: 400 });
        expect(await normalizeErrorResponse(api)).toBe(api);
    });

    it('fills in an empty error body', async () => {
        const res = await normalizeErrorResponse(new Response(null, { status: 500, headers: { 'Content-Length': '0' } }));
        expect(res.status).toBe(500);
        expect(res.headers.get('Content-Length')).toBeNull();
        expect(await res.json()).toEqual({
            status: 500,
            message: 'The server ran into an unexpected problem (HTTP 500)',
            details: ''
        });
    });

    it('replaces a proxy HTML page', async () => {
        const res = await normalizeErrorResponse(new Response('<html>Bad Gateway</html>', { status: 502 }));
        const body = await res.json();
        expect(body.message).toMatch(/could not be reached/);
        expect(body.details).toBe('<html>Bad Gateway</html>');
    });
});
