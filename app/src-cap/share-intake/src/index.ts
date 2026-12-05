import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';

interface NativeSharedFile {
    path: string;
    name: string;
    mimeType: string;
    size: number;
}

interface ShareIntakePlugin {
    getPending(): Promise<{ files: NativeSharedFile[] }>;
    remove(opts: { path: string }): Promise<void>;
    upload(opts: {
        id: string;
        path: string;
        url: string;
        method: string;
        mimeType: string;
        headers: Record<string, string>;
    }): Promise<{ status: number; body: string }>;
    addListener(eventName: 'shareReceived', handler: () => void): Promise<PluginListenerHandle>;
    addListener(
        eventName: 'uploadProgress',
        handler: (event: { id: string; percent: number }) => void
    ): Promise<PluginListenerHandle>;
}

const ShareIntake = registerPlugin<ShareIntakePlugin>('ShareIntake');

/**
 * A file another app shared or opened with the native app. It stays on the
 * device's disk and is streamed to the server natively, never entering
 * WebView memory.
 */
export class SharedFile {
    readonly name: string;
    readonly size: number;
    private readonly native: NativeSharedFile;

    constructor(native: NativeSharedFile) {
        this.native = native;
        this.name = native.name;
        this.size = native.size;
    }

    /**
     * Upload as the `file` field of a multipart request, resolving with the
     * parsed JSON response. The local copy is removed once the upload settles.
     */
    async upload(opts: {
        url: URL;
        method: string;
        headers: Record<string, string>;
        onProgress?: (percent: number) => void;
    }): Promise<unknown> {
        const id = crypto.randomUUID();

        const listener = await ShareIntake.addListener('uploadProgress', (event) => {
            if (event.id === id) opts.onProgress?.(event.percent);
        });

        try {
            const res = await ShareIntake.upload({
                id,
                path: this.native.path,
                url: opts.url.toString(),
                method: opts.method,
                mimeType: this.native.mimeType,
                headers: opts.headers
            });

            let body: unknown;
            try {
                body = JSON.parse(res.body);
            } catch {
                body = undefined;
            }

            if (res.status < 200 || res.status >= 300) {
                const message = (body as { message?: unknown } | undefined)?.message;
                throw new Error(`Upload Failed: ${typeof message === 'string' ? message : res.status}`);
            }

            if (body === undefined) throw new Error('Failed to parse response');

            return body;
        } finally {
            void listener.remove();
            await this.discard();
        }
    }

    async discard(): Promise<void> {
        await ShareIntake.remove({ path: this.native.path }).catch((err: unknown) => {
            console.warn('Failed to remove shared file', err);
        });
    }
}

/**
 * Subscribe to files that other apps share or open with the native app,
 * including any received before the listener was attached. Returns a
 * function that removes the listener; a no-op on web.
 */
export async function addSharedFilesListener(
    handler: (files: SharedFile[]) => void
): Promise<() => void> {
    // An updated web bundle can run inside a native shell that predates the plugin
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('ShareIntake')) {
        return () => { /* no-op */ };
    }

    let chain: Promise<void> = Promise.resolve();

    const drain = (): void => {
        chain = chain.then(async () => {
            const { files } = await ShareIntake.getPending();
            if (files.length) handler(files.map((file) => new SharedFile(file)));
        }).catch((err: unknown) => {
            console.error('Failed to receive shared files', err);
        });
    };

    const listener = await ShareIntake.addListener('shareReceived', drain);
    drain();

    return () => { void listener.remove(); };
}
