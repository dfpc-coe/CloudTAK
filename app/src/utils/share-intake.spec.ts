import { describe, it, expect, vi, beforeEach } from 'vitest';

interface Native { path: string; name: string; mimeType: string; size: number }

const state = vi.hoisted(() => ({
    native: true,
    available: true,
    pending: [] as Native[],
    listeners: new Map<string, Set<(event?: unknown) => void>>(),
    removed: [] as string[],
    uploads: [] as Array<Record<string, unknown>>,
    response: { status: 200, body: '{"imports":[{"uid":"abc"}]}' }
}));

vi.mock('@capacitor/core', () => ({
    Capacitor: {
        isNativePlatform: () => state.native,
        isPluginAvailable: () => state.available
    },
    registerPlugin: () => ({
        getPending: async () => {
            const files = state.pending;
            state.pending = [];
            return { files };
        },
        remove: async ({ path }: { path: string }) => { state.removed.push(path); },
        upload: async (opts: Record<string, unknown>) => {
            state.uploads.push(opts);
            for (const fn of state.listeners.get('uploadProgress') ?? []) {
                fn({ id: 'other', percent: 10 });
                fn({ id: opts.id, percent: 50 });
            }
            return state.response;
        },
        addListener: async (event: string, handler: (event?: unknown) => void) => {
            if (!state.listeners.has(event)) state.listeners.set(event, new Set());
            state.listeners.get(event)?.add(handler);
            return { remove: async () => { state.listeners.get(event)?.delete(handler); } };
        }
    })
}));

import { addSharedFilesListener, SharedFile } from './share-intake.ts';

const shared = (name: string): Native => ({
    path: `file:///tmp/Shared/${name}/${name}`,
    name,
    mimeType: 'application/pdf',
    size: 3
});

beforeEach(() => {
    state.native = true;
    state.available = true;
    state.pending = [];
    state.listeners.clear();
    state.removed = [];
    state.uploads = [];
    state.response = { status: 200, body: '{"imports":[{"uid":"abc"}]}' };
});

describe('addSharedFilesListener', () => {
    it('is a no-op on web', async () => {
        state.native = false;
        const handler = vi.fn();

        const remove = await addSharedFilesListener(handler);
        remove();

        expect(state.listeners.size).toBe(0);
        expect(handler).not.toHaveBeenCalled();
    });

    it('is a no-op when the native shell lacks the plugin', async () => {
        state.available = false;

        await addSharedFilesListener(vi.fn());

        expect(state.listeners.size).toBe(0);
    });

    it('delivers files received before the listener attached', async () => {
        state.pending = [shared('iap.pdf')];
        const handler = vi.fn();

        await addSharedFilesListener(handler);
        await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));

        const [file] = handler.mock.calls[0][0] as SharedFile[];
        expect(file.name).toBe('iap.pdf');
        expect(file.size).toBe(3);
    });

    it('delivers files announced by the native event', async () => {
        const handler = vi.fn();
        await addSharedFilesListener(handler);

        state.pending = [shared('a.kmz'), shared('b.kmz')];
        for (const fn of state.listeners.get('shareReceived') ?? []) fn();

        await vi.waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
        expect((handler.mock.calls[0][0] as SharedFile[]).map((f) => f.name)).toEqual(['a.kmz', 'b.kmz']);
    });

    it('removes the native listener', async () => {
        const remove = await addSharedFilesListener(vi.fn());
        remove();

        expect(state.listeners.get('shareReceived')?.size).toBe(0);
    });
});

describe('SharedFile', () => {
    const opts = () => ({
        url: new URL('https://example.com/api/import'),
        method: 'PUT',
        headers: { Authorization: 'Bearer token' },
        onProgress: vi.fn()
    });

    it('uploads natively and removes the local copy', async () => {
        const file = new SharedFile(shared('iap.pdf'));
        const o = opts();

        expect(await file.upload(o)).toEqual({ imports: [{ uid: 'abc' }] });

        expect(state.uploads[0]).toMatchObject({
            path: 'file:///tmp/Shared/iap.pdf/iap.pdf',
            url: 'https://example.com/api/import',
            method: 'PUT',
            mimeType: 'application/pdf',
            headers: { Authorization: 'Bearer token' }
        });
        expect(o.onProgress.mock.calls).toEqual([[50]]);
        expect(state.removed).toEqual(['file:///tmp/Shared/iap.pdf/iap.pdf']);
        expect(state.listeners.get('uploadProgress')?.size).toBe(0);
    });

    it('surfaces the server error message', async () => {
        state.response = { status: 400, body: '{"message":"Unsupported Content-Type"}' };
        const file = new SharedFile(shared('iap.pdf'));

        await expect(file.upload(opts())).rejects.toThrow('Upload Failed: Unsupported Content-Type');
        expect(state.removed).toHaveLength(1);
    });

    it('falls back to the status for non-JSON errors', async () => {
        state.response = { status: 502, body: '<html>' };

        await expect(new SharedFile(shared('iap.pdf')).upload(opts())).rejects.toThrow('Upload Failed: 502');
    });
});
