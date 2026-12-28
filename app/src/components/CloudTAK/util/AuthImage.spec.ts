import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchImage = vi.fn();

vi.mock('./proxyImages.ts', () => ({
    fetchImage: (...args: unknown[]) => fetchImage(...args),
}));

import AuthImage from './AuthImage.vue';

describe('AuthImage', () => {
    const create = vi.fn();
    const revoke = vi.fn();

    beforeEach(() => {
        let count = 0;
        create.mockImplementation(() => `blob:http://localhost/${++count}`);
        URL.createObjectURL = create;
        URL.revokeObjectURL = revoke;
        fetchImage.mockResolvedValue(new Blob(['x'], { type: 'image/png' }));
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('shows the image from an object URL and never from its address', async () => {
        const wrapper = mount(AuthImage, {
            props: { src: 'http://localhost/api/attachment/abc', alt: 'Photo' },
            attrs: { class: 'thumb' }
        });

        expect(wrapper.attributes('src')).toBeUndefined();
        await flushPromises();

        expect(fetchImage).toHaveBeenCalledWith('http://localhost/api/attachment/abc');
        expect(wrapper.attributes('src')).toBe('blob:http://localhost/1');
        expect(wrapper.attributes('alt')).toBe('Photo');
        expect(wrapper.classes()).toContain('thumb');
    });

    it('loads the new image when the address changes and releases the old one', async () => {
        const wrapper = mount(AuthImage, { props: { src: 'http://localhost/api/attachment/abc' } });
        await flushPromises();

        await wrapper.setProps({ src: 'http://localhost/api/attachment/def' });
        await flushPromises();

        expect(revoke).toHaveBeenCalledWith('blob:http://localhost/1');
        expect(wrapper.attributes('src')).toBe('blob:http://localhost/2');

        wrapper.unmount();
        expect(revoke).toHaveBeenCalledWith('blob:http://localhost/2');
    });

    it('emits an error when the image cannot be loaded', async () => {
        fetchImage.mockRejectedValue(new Error('Image request failed: 404'));

        const wrapper = mount(AuthImage, { props: { src: 'http://localhost/api/attachment/abc' } });
        await flushPromises();

        expect(wrapper.attributes('src')).toBeUndefined();
        expect(wrapper.emitted('error')).toHaveLength(1);
    });
});
