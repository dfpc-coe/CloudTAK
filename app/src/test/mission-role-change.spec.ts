import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../std.ts', () => ({ server: { GET: vi.fn() }, std: vi.fn(), stdurl: (url: string) => new URL(url, 'http://localhost') }));

import AtlasConnection from '../workers/atlas-connection.ts';
import AtlasDatabase from '../workers/atlas-database.ts';
import Subscription from '../base/subscription.ts';
import type Atlas from '../workers/atlas.ts';
import type { Feature } from '../types.ts';

const GUID = '9ba05e1d-970f-49e1-a153-7216fecf5279';

function roleChange(): Feature {
    return {
        id: 'task-1',
        type: 'Feature',
        path: '/',
        properties: {
            id: 'task-1',
            type: 't-x-m-r',
            how: 'h-g-i-g-o',
            callsign: 'UNKNOWN',
            center: [0, 0, 0],
            mission: { type: 'CHANGE', tool: 'public', name: 'role-test', guid: GUID },
        },
        geometry: { type: 'Point', coordinates: [0, 0, 0] },
    } as unknown as Feature;
}

class FakeSocket {
    static instances: FakeSocket[] = [];
    readyState = 0;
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
    close() { this.readyState = 3; }
    send() { /* noop */ }
}

describe('Mission role change message', () => {
    beforeEach(() => {
        FakeSocket.instances = [];
        vi.stubGlobal('WebSocket', Object.assign(FakeSocket, { OPEN: 1 }));
        vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200 })));
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('hands the task from TAK Server to the database worker', async () => {
        const subChange = vi.fn(async () => undefined);
        const atlas = {
            token: 'token',
            db: { subChange },
            sync: { started: false, fullSync: vi.fn(async () => undefined) },
            postMessage: vi.fn(async () => undefined),
        } as unknown as Atlas;

        const conn = new AtlasConnection(atlas);
        conn.connect('me@example.com');
        const sock = FakeSocket.instances[0];
        sock.open();
        const task = roleChange();
        sock.emit('message', { data: JSON.stringify({ type: 'task', connection: 'me@example.com', data: task }) });

        await vi.waitFor(() => expect(subChange).toHaveBeenCalledWith(task));
    });

    it('refreshes the role of a Mission known locally and tells the other views', async () => {
        const refreshRole = vi.fn(async () => undefined);
        vi.spyOn(Subscription, 'from').mockResolvedValue({ refreshRole } as unknown as Subscription);

        const db = new AtlasDatabase({ postMessage: vi.fn(async () => undefined) } as unknown as Atlas);
        await db.subChange(roleChange());

        expect(Subscription.from).toHaveBeenCalledWith(GUID);
        expect(refreshRole).toHaveBeenCalledWith({ announce: true });
    });

    it('ignores a role change for a Mission that is not known locally', async () => {
        vi.spyOn(Subscription, 'from').mockResolvedValue(undefined);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        const db = new AtlasDatabase({ postMessage: vi.fn(async () => undefined) } as unknown as Atlas);
        await expect(db.subChange(roleChange())).resolves.toBeUndefined();
    });
});
