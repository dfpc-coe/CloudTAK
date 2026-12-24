import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchWithTimeout, std } from './std.ts';

const IDLE = 20000;
const MAX_SILENCE = 120000;

type Body = {
    signal: AbortSignal;
    push: (text: string) => void;
    end: () => void;
    response: (init?: ResponseInit) => Response;
};

/** A response body the test feeds by hand, that errors when the request is aborted like a real one */
function body(signal: AbortSignal): Body {
    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
        start(c) { controller = c; },
    });

    signal.addEventListener('abort', () => {
        try {
            controller.error(new DOMException('The operation was aborted', 'AbortError'));
        } catch {
            // Already closed
        }
    });

    return {
        signal,
        push: (text) => controller.enqueue(encoder.encode(text)),
        end: () => controller.close(),
        response: (init) => new Response(stream, {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
            ...init,
        }),
    };
}

/** A fetch that never answers until the test says so, and rejects when aborted */
function pendingFetch(): { fetch: typeof fetch; calls: Array<{ signal: AbortSignal; answer: (res: Response) => void }> } {
    const calls: Array<{ signal: AbortSignal; answer: (res: Response) => void }> = [];

    const fake = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
        const signal = init?.signal as AbortSignal;
        signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'AbortError')));
        calls.push({ signal, answer: resolve });
    }));

    vi.stubGlobal('fetch', fake);
    return { fetch: fake as unknown as typeof fetch, calls };
}

async function tick(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
}

describe('fetchWithTimeout', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('lets a body that keeps arriving finish, however long it takes in all', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/big');
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());
        const res = await pending;
        const json = res.json();

        for (const chunk of ['{"a"', ':', '[1,', '2,', '3]', '}']) {
            await tick(15000);
            b.push(chunk);
        }
        b.end();

        await expect(json).resolves.toEqual({ a: [1, 2, 3] });
        expect(calls[0].signal.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('fails the read of a body that stalls, with the timed out error', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/stall');
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());
        const res = await pending;
        const text = res.text();
        const failed = expect(text).rejects.toThrow(/timed out/i);

        b.push('{"a"');
        await tick(IDLE - 1);
        expect(calls[0].signal.aborted).toBe(false);

        await tick(1);
        await failed;
        expect(calls[0].signal.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('fails a request that is never answered', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/never');
        const failed = expect(pending).rejects.toThrow(/timed out/i);

        await tick(IDLE - 1);
        expect(calls[0].signal.aborted).toBe(false);

        await tick(1);
        await failed;
        expect(calls[0].signal.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('keeps a request waiting while another one is moving data, up to the longest silence', async () => {
        const { calls } = pendingFetch();
        const timed = fetchWithTimeout(IDLE, 50000);

        const waiting = timed('https://x/api/small');
        const failed = expect(waiting).rejects.toThrow(/timed out/i);
        const download = timed('https://x/api/overlays');
        await tick(0);

        // The download answers at once and keeps sending, the small request gets nothing
        const b = body(calls[1].signal);
        calls[1].answer(b.response());
        const res = await download;
        const text = res.text();
        text.catch(() => undefined);

        for (let i = 0; i < 4; i++) {
            await tick(10000);
            b.push('x');
        }
        expect(calls[0].signal.aborted).toBe(false);

        // 50s without a byte of its own is the most one request may wait
        await tick(10000);
        b.push('x');
        await failed;
        expect(calls[0].signal.aborted).toBe(true);
        expect(calls[1].signal.aborted).toBe(false);

        b.end();
        await text;
    });

    it('is not kept waiting by a byte that arrived before the clock was set back', async () => {
        const { calls } = pendingFetch();
        const timed = fetchWithTimeout(IDLE, MAX_SILENCE);

        vi.setSystemTime(new Date('2026-01-01T01:00:00Z'));
        const first = timed('https://x/api/a');
        await tick(0);
        calls[0].answer(body(calls[0].signal).response());
        void (await first).body!.cancel();

        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        const waiting = timed('https://x/api/b');
        const failed = expect(waiting).rejects.toThrow(/timed out/i);

        await tick(IDLE);
        await failed;
        expect(calls[1].signal.aborted).toBe(true);
    });

    it('does not time out a body while the caller is busy with the chunk it has', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/slow-reader');
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());
        const res = await pending;
        const reader = res.body!.getReader();

        b.push('one');
        await tick(60000);
        expect(calls[0].signal.aborted).toBe(false);

        expect(new TextDecoder().decode((await reader.read()).value)).toBe('one');

        const next = reader.read();
        b.push('two');
        expect(new TextDecoder().decode((await next).value)).toBe('two');

        b.end();
        expect((await reader.read()).done).toBe(true);
        expect(calls[0].signal.aborted).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('stops its timer when the caller cancels the body', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/cancel');
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());
        const res = await pending;

        await res.body!.cancel();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('hands the caller a response that looks like the one fetch returned', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/thing');
        await tick(0);

        const original = body(calls[0].signal).response({ status: 404, statusText: 'Not Found', headers: { 'X-Test': 'yes' } });
        Object.defineProperty(original, 'url', { value: 'https://x/api/thing' });
        calls[0].answer(original);
        const res = await pending;

        expect(res.status).toBe(404);
        expect(res.statusText).toBe('Not Found');
        expect(res.headers.get('X-Test')).toBe('yes');
        expect(res.url).toBe('https://x/api/thing');
        void res.body!.cancel();
    });

    it('returns a response without a body as it is and leaves no timer behind', async () => {
        const { calls } = pendingFetch();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/empty');
        await tick(0);

        const original = new Response(null, { status: 204 });
        calls[0].answer(original);

        expect(await pending).toBe(original);
        expect(vi.getTimerCount()).toBe(0);
    });

    it('passes the abort of the caller through, not as a timeout', async () => {
        const { calls } = pendingFetch();
        const caller = new AbortController();
        const pending = fetchWithTimeout(IDLE, MAX_SILENCE)('https://x/api/abort', { signal: caller.signal });
        const failed = expect(pending).rejects.toMatchObject({ name: 'AbortError' });

        await tick(1000);
        caller.abort();

        await failed;
        expect(calls[0].signal.aborted).toBe(true);
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe('std', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-02-01T00:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('uses the timeout of the caller as the idle time and fails a stalled body', async () => {
        const { calls } = pendingFetch();
        const result = std('/api/slow', { token: 'token', timeout: 5000 });
        const failed = expect(result).rejects.toThrow(/timed out/i);
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());
        b.push('{"a"');

        await tick(4999);
        expect(calls[0].signal.aborted).toBe(false);

        await tick(1);
        await failed;
    });

    it('reads a body that keeps arriving for longer than the timeout', async () => {
        const { calls } = pendingFetch();
        const result = std('/api/slow', { token: 'token', timeout: 5000 });
        await tick(0);

        const b = body(calls[0].signal);
        calls[0].answer(b.response());

        for (const chunk of ['{"a"', ':', '1', '}']) {
            await tick(4000);
            b.push(chunk);
        }
        b.end();

        await expect(result).resolves.toEqual({ a: 1 });
    });
});
