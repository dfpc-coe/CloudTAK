import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { WorkerMessageType } from '../utils/events.ts';
import type { WorkerMessage } from '../utils/events.ts';
import AtlasConnection from '../workers/atlas-connection.ts';
import type Atlas from '../workers/atlas.ts';

// Keep in step with the constants in atlas-connection.ts
const INTERVAL = 25000;
const TIMEOUT = 15000;
const RECONNECT_DELAY = 5000;

function fakeAtlas(): { atlas: Atlas; posted: WorkerMessage[] } {
    const posted: WorkerMessage[] = [];
    const atlas = {
        token: 'token',
        sync: { started: false, fullSync: vi.fn(async () => undefined) },
        postMessage: vi.fn(async (msg: WorkerMessage) => { posted.push(msg); })
    } as unknown as Atlas;
    return { atlas, posted };
}

function closes(posted: WorkerMessage[]): number {
    return posted.filter((m) => m.type === WorkerMessageType.Connection_Close).length;
}

class FakeSocket {
    static instances: FakeSocket[] = [];
    readyState = 0;
    sent: string[] = [];
    listeners = new Map<string, Array<(ev?: unknown) => void>>();
    constructor(public url: string) { FakeSocket.instances.push(this); }
    addEventListener(type: string, fn: (ev?: unknown) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
    }
    emit(type: string, ev?: unknown) {
        for (const fn of this.listeners.get(type) ?? []) fn(ev);
    }
    open() { this.readyState = 1; this.emit('open'); }
    // Like a socket on a dead path, close() does not report back by itself
    close() { this.readyState = 3; }
    send(data: string) { this.sent.push(data); }
    receive(body: object) { this.emit('message', { data: JSON.stringify(body) }); }
    pings(): number { return this.sent.filter((s) => JSON.parse(s).type === 'ping').length; }
}

describe('AtlasConnection heartbeat', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        FakeSocket.instances = [];
        vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
        vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200 })));
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    function openConnection() {
        const { atlas, posted } = fakeAtlas();
        const conn = new AtlasConnection(atlas);
        conn.connect('user@example.com');
        const ws = FakeSocket.instances[0];
        ws.open();
        return { conn, ws, posted };
    }

    it('does not ping before the socket is open', () => {
        const { atlas } = fakeAtlas();
        const conn = new AtlasConnection(atlas);
        conn.connect('user@example.com');

        vi.advanceTimersByTime(INTERVAL * 3);

        expect(FakeSocket.instances[0].pings()).toBe(0);
        conn.destroy();
    });

    it('pings every interval while the socket is open and answered', () => {
        const { conn, ws } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        expect(ws.pings()).toBe(1);
        expect(JSON.parse(ws.sent[0])).toEqual({ type: 'ping' });
        ws.receive({ type: 'pong' });

        vi.advanceTimersByTime(INTERVAL);
        expect(ws.pings()).toBe(2);
        ws.receive({ type: 'pong' });

        expect(FakeSocket.instances).toHaveLength(1);
        expect(conn.isOpen).toBe(true);
        conn.destroy();
    });

    it('treats a silent connection as dead and reconnects', () => {
        const { conn, ws, posted } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        expect(conn.isOpen).toBe(true);

        vi.advanceTimersByTime(TIMEOUT - 1);
        expect(conn.isOpen).toBe(true);

        vi.advanceTimersByTime(1);
        expect(conn.isOpen).toBe(false);
        expect(ws.readyState).toBe(3);
        expect(closes(posted)).toBe(1);
        // Nothing is written into the dead socket meanwhile
        expect(conn.sendCOT({})).toBe(false);

        vi.advanceTimersByTime(RECONNECT_DELAY);
        expect(FakeSocket.instances).toHaveLength(2);

        FakeSocket.instances[1].open();
        expect(conn.isOpen).toBe(true);
        conn.destroy();
    });

    it('ignores the late close event of a socket it already gave up on', () => {
        const { conn, ws, posted } = openConnection();

        vi.advanceTimersByTime(INTERVAL + TIMEOUT);
        expect(closes(posted)).toBe(1);

        vi.advanceTimersByTime(RECONNECT_DELAY);
        const next = FakeSocket.instances[1];
        next.open();

        // The OS finally reports the old socket closed
        ws.emit('close');

        expect(closes(posted)).toBe(1);
        expect(conn.isOpen).toBe(true);
        expect(FakeSocket.instances).toHaveLength(2);
        conn.destroy();
    });

    it('counts any message as a reply, not only the pong', () => {
        const { conn, ws } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        vi.advanceTimersByTime(TIMEOUT - 1);
        ws.receive({ type: 'connected' });
        vi.advanceTimersByTime(TIMEOUT);

        expect(conn.isOpen).toBe(true);
        expect(FakeSocket.instances).toHaveLength(1);
        conn.destroy();
    });

    it('does not judge the connection when its deadline fires long after it was set', () => {
        const { conn, ws, posted } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        expect(ws.pings()).toBe(1);

        // The device slept: the clock moved on without the timers running
        vi.setSystemTime(Date.now() + 10 * 60 * 1000);
        vi.advanceTimersByTime(TIMEOUT);

        expect(conn.isOpen).toBe(true);
        expect(closes(posted)).toBe(0);
        expect(ws.pings()).toBe(2);

        // The fresh ping gets no reply, so it is now judged
        vi.advanceTimersByTime(TIMEOUT);
        expect(conn.isOpen).toBe(false);
        conn.destroy();
    });

    it('stops its timers when the socket closes', () => {
        const { conn, ws } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        ws.readyState = 3;
        ws.emit('close');

        // Only the reconnect timer remains
        expect(vi.getTimerCount()).toBe(1);
        vi.advanceTimersByTime(RECONNECT_DELAY - 1);
        expect(ws.pings()).toBe(1);
        conn.destroy();
    });

    it('stops its timers on destroy', () => {
        const { conn } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        conn.destroy();
        expect(vi.getTimerCount()).toBe(0);
    });

    it('does not ping while paused and checks the socket at once on resume', () => {
        const { conn, ws, posted } = openConnection();

        conn.pauseHeartbeat();
        vi.advanceTimersByTime(INTERVAL * 4);
        expect(ws.pings()).toBe(0);
        expect(conn.isOpen).toBe(true);

        conn.resumeHeartbeat();
        expect(ws.pings()).toBe(1);

        vi.advanceTimersByTime(TIMEOUT);
        expect(conn.isOpen).toBe(false);
        expect(closes(posted)).toBe(1);
        conn.destroy();
    });

    it('does not start pinging for a socket that opens while paused', () => {
        const { atlas } = fakeAtlas();
        const conn = new AtlasConnection(atlas);
        conn.pauseHeartbeat();
        conn.connect('user@example.com');
        const ws = FakeSocket.instances[0];
        ws.open();

        vi.advanceTimersByTime(INTERVAL * 2);
        expect(ws.pings()).toBe(0);

        conn.resumeHeartbeat();
        expect(ws.pings()).toBe(1);
        conn.destroy();
    });

    it('does not reconnect a socket superseded by a newer connect()', () => {
        const { conn, ws } = openConnection();

        vi.advanceTimersByTime(INTERVAL);
        conn.connect('user@example.com');
        vi.advanceTimersByTime(TIMEOUT);

        // The first socket's pending deadline was cleared with it
        expect(FakeSocket.instances).toHaveLength(2);
        expect(ws.readyState).toBe(3);
        conn.destroy();
    });
});
