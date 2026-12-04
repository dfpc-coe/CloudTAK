import { describe, it, expect, vi, afterEach, onTestFinished } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import * as Comlink from 'comlink';
import { useMapStore } from './map.ts';

// Stands in for the Atlas worker: a real Comlink endpoint over a MessageChannel
class FakeWorker extends EventTarget {
    static destroyed = 0;

    port: MessagePort;

    constructor() {
        super();
        const channel = new MessageChannel();
        this.port = channel.port1;
        this.port.onmessage = (event) => this.dispatchEvent(new MessageEvent('message', { data: event.data }));

        Comlink.expose({ destroy: () => { FakeWorker.destroyed++; } }, channel.port2);
    }

    postMessage(message: unknown, transfer: Transferable[] = []): void {
        this.port.postMessage(message, transfer);
    }

    terminate(): void {
        this.port.close();
    }
}

describe('mapStore worker', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('tears down a started worker without overflowing the stack', async () => {
        FakeWorker.destroyed = 0;
        vi.stubGlobal('Worker', FakeWorker);
        setActivePinia(createPinia());
        const mapStore = useMapStore();
        onTestFinished(() => mapStore.channel.close());

        mapStore.startWorker();
        expect(mapStore.worker).toBeDefined();

        // A failed map boot runs this before it retries
        await mapStore.destroy();

        expect(FakeWorker.destroyed).toBe(1);
        expect(() => mapStore.worker).toThrow('Atlas worker has not yet started');
    });
});
