import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GET = vi.fn();
const DELETE = vi.fn();
const std = vi.fn();
const profileGet = vi.fn();

vi.mock('../../../std.ts', () => ({
    std: (...args: unknown[]) => std(...args),
    stdurl: (path: string) => new URL(path, 'http://localhost'),
    server: {
        GET: (...args: unknown[]) => GET(...args),
        DELETE: (...args: unknown[]) => DELETE(...args),
    }
}));

vi.mock('../util/AuthImage.vue', async () => {
    const { defineComponent, h } = await import('vue');

    return {
        default: defineComponent({
            props: { src: { type: String, default: undefined }, alt: { type: String, default: undefined } },
            setup(props) {
                return () => h('img', { src: props.src, alt: props.alt });
            }
        })
    };
});

vi.mock('../../../base/profile.ts', () => ({
    default: {
        get: (key: string) => profileGet(key),
        fetch: async () => { throw new Error('no api'); },
    }
}));

vi.mock('@capacitor/preferences', () => ({
    Preferences: { get: async () => ({ value: 'jwt' }) }
}));

const addAttachment = vi.fn();
vi.mock('../../../stores/float.ts', () => ({
    useFloatStore: () => ({ addAttachment })
}));

import PropertyCoreEntityBlobs from './PropertyCoreEntityBlobs.vue';

const PHOTO = {
    id: 'photo-1',
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    username: 'uploader@example.com',
    connection: null,
    layer: null,
    name: 'scene.png',
    mime: 'image/png',
    size: 2048,
    hash: 'abc',
    remarks: '',
    captured: null,
    geometry: null,
    metadata: {},
};

const PDF = { ...PHOTO, id: 'pdf-1', name: 'plan.pdf', mime: 'application/pdf', username: 'other@example.com' };

async function render(props: Record<string, unknown> = {}) {
    const wrapper = mount(PropertyCoreEntityBlobs, {
        attachTo: document.body,
        props: { entity: 'event-1', edit: true, creator: false, preview: true, ...props },
    });

    await flushPromises();

    return wrapper;
}

describe('PropertyCoreEntityBlobs', () => {
    beforeEach(() => {
        setActivePinia(createPinia());
        GET.mockResolvedValue({ data: { total: 2, items: [PHOTO, PDF] }, error: undefined });
        profileGet.mockImplementation(async (key: string) => {
            return { key, value: key === 'username' ? 'uploader@example.com' : false };
        });
    });

    afterEach(() => {
        vi.clearAllMocks();
        document.body.innerHTML = '';
    });

    it('lists files, rendering a thumbnail only for images', async () => {
        const wrapper = await render();

        expect(wrapper.text()).toContain('scene.png');
        expect(wrapper.text()).toContain('plan.pdf');

        const images = wrapper.findAll('img');
        expect(images).toHaveLength(1);
        expect(images[0].attributes('src')).toBe('http://localhost/api/core/entity/event-1/blob/photo-1/raw');
        expect(wrapper.emitted('change')).toEqual([[2]]);
    });

    it('opens images in a pane and downloads anything else', async () => {
        const wrapper = await render();
        const buttons = wrapper.findAll('.blob-open');

        await buttons[0].trigger('click');
        expect(addAttachment).toHaveBeenCalledWith(expect.objectContaining({ hash: 'photo-1', ext: '.png' }));
        expect(std).not.toHaveBeenCalled();

        await buttons[1].trigger('click');
        expect(String(std.mock.calls[0][0])).toContain('/blob/pdf-1/raw?download=true');
    });

    it('downloads images when there is no map to preview over', async () => {
        const wrapper = await render({ preview: false });

        await wrapper.findAll('.blob-open')[0].trigger('click');
        expect(addAttachment).not.toHaveBeenCalled();
        expect(std).toHaveBeenCalledTimes(1);
    });

    it('offers delete to the uploader & the Entity creator', async () => {
        expect((await render()).findAll('[title="Delete File"]')).toHaveLength(1);
        expect((await render({ creator: true })).findAll('[title="Delete File"]')).toHaveLength(2);
        expect((await render({ edit: false })).findAll('[title="Delete File"]')).toHaveLength(0);
    });

    it('surfaces a failure to load', async () => {
        GET.mockResolvedValue({ data: undefined, error: { message: 'Forbidden' } });
        expect((await render()).text()).toContain('Forbidden');
    });
});
