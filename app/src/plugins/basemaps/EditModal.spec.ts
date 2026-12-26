import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

const GET = vi.fn();
const PATCH = vi.fn();

vi.mock('../../std.ts', () => ({
    server: {
        GET: (...args: unknown[]) => GET(...args),
        PATCH: (...args: unknown[]) => PATCH(...args),
    },
    std: vi.fn(),
    stdurl: (u: string) => new URL(u, 'https://example.test'),
}));
vi.mock('@capacitor/preferences', () => ({ Preferences: { get: vi.fn(async () => ({ value: null })) } }));
vi.mock('../../base/profile.ts', () => ({
    default: { get: vi.fn(async () => ({ value: true })) },
}));

import EditModal from './EditModal.vue';

const stored = {
    id: 5, name: 'Imagery', url: 'https://x/{$z}/{$x}/{$y}', type: 'raster', protocol: 'zxy',
    username: null, overlay: false, hidden: false, styles: [],
};

type Vm = { editing: { name: string }; save(): Promise<void> };

const mounted: Array<{ unmount(): void }> = [];

async function open() {
    GET.mockResolvedValue({ data: stored, error: undefined });
    PATCH.mockResolvedValue({ data: stored, error: undefined });

    const wrapper = mount(EditModal, {
        props: { basemap: { id: 5, name: 'Imagery' } },
        global: { stubs: { TablerModal: { template: '<div><slot /></div>' }, BasemapTypeSelector: true } },
    });
    await flushPromises();
    mounted.push(wrapper);
    return wrapper;
}

describe('Basemaps/EditModal rejected values', () => {
    afterEach(() => { mounted.splice(0).forEach((w) => w.unmount()); GET.mockReset(); PATCH.mockReset(); });

    it('flags a name over 64 characters on the field and does not send the save', async () => {
        const wrapper = await open();
        const vm = wrapper.vm as unknown as Vm;

        vm.editing.name = 'x'.repeat(65);
        await flushPromises();
        expect(document.body.textContent).toContain('Name must be 64 characters or fewer (currently 65)');

        await vm.save();
        expect(PATCH).not.toHaveBeenCalled();

        vm.editing.name = 'x'.repeat(64);
        await flushPromises();
        expect(document.body.textContent).not.toContain('characters or fewer');

        await vm.save();
        expect(PATCH).toHaveBeenCalled();
    });

    it('names the field the server rejected', async () => {
        const wrapper = await open();
        PATCH.mockResolvedValue({
            data: undefined,
            error: {
                message: 'Validation Error PATCH /basemap/:basemapid',
                messages: [{ type: 'Body', errors: [{ instancePath: '/tilesize', message: 'must be >= 256' }] }],
            },
        });

        await expect((wrapper.vm as unknown as Vm).save()).rejects.toThrow('Tile Size must be >= 256');
    });
});
