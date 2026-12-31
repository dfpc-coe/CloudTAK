import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';

const { POST, write } = vi.hoisted(() => ({ POST: vi.fn(), write: vi.fn() }));

vi.mock('../std.ts', () => ({ server: { POST } }));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write } }));

import VideoShareButton from '../components/CloudTAK/util/VideoShareButton.vue';
import { SHARE_DURATIONS } from '../components/util/video/protocol.ts';

const URL = 'https://media.example.com:8889/abc?share=token';

async function open(target = { lease: 'abc', secure: true, username: 'read1', password: 'secret' }) {
    const wrapper = mount(VideoShareButton, { props: { target }, attachTo: document.body });
    await wrapper.find('[aria-haspopup="true"]').trigger('click');
    await flushPromises();
    return wrapper;
}

const options = () => Array.from(document.body.querySelectorAll<HTMLButtonElement>('.dropdown-menu .btn-group button'));

describe('VideoShareButton', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        POST.mockReset();
        write.mockReset();
        POST.mockResolvedValue({ data: { url: URL, expiration: '2026-12-31T20:00:00.000Z' } });
    });

    it('is disabled with an explanation for a lease that is not secure', async () => {
        const wrapper = mount(VideoShareButton, { props: { target: { lease: 'abc', secure: false } }, attachTo: document.body });

        const button = wrapper.find('[role="button"]');
        expect(button.attributes('title')).toBe('Only a secure Video Lease can be shared by link');
        expect(button.attributes('aria-disabled')).toBe('true');

        await button.trigger('click');
        await flushPromises();

        expect(document.body.querySelector('.dropdown-menu')).toBeNull();
        expect(POST).not.toHaveBeenCalled();

        wrapper.unmount();
    });

    it('requests nothing until an expiry is chosen', async () => {
        const wrapper = await open();

        expect(options().map((button) => button.textContent)).toEqual(SHARE_DURATIONS.map((option) => option.label));
        expect(POST).not.toHaveBeenCalled();
        expect(document.body.querySelector('input')).toBeNull();

        wrapper.unmount();
    });

    it('creates a link with the chosen expiry & copies it', async () => {
        const wrapper = await open();

        options()[1].click();
        await flushPromises();

        expect(POST).toHaveBeenCalledWith('/api/video/lease/{:lease}/share', {
            params: { path: { ':lease': 'abc' } },
            body: { duration: SHARE_DURATIONS[1].seconds, username: 'read1', password: 'secret' }
        });
        expect(write).toHaveBeenCalledWith({ string: URL });
        expect(document.body.querySelector('input')?.value).toBe(URL);
        expect(document.body.textContent).toContain('Copied.');

        wrapper.unmount();
    });

    it('still shows the link when the clipboard refuses it', async () => {
        write.mockRejectedValue(new Error('NotAllowedError'));
        const wrapper = await open();

        options()[0].click();
        await flushPromises();

        expect(document.body.querySelector('input')?.value).toBe(URL);
        expect(document.body.textContent).not.toContain('Copied.');

        wrapper.unmount();
    });

    it('shows a refusal instead of a link', async () => {
        POST.mockResolvedValue({ error: { message: 'Only a secure lease can be shared by link' } });
        const wrapper = await open();

        options()[0].click();
        await flushPromises();

        expect(write).not.toHaveBeenCalled();
        expect(document.body.querySelector('input')).toBeNull();
        expect(document.body.textContent).toContain('Only a secure lease can be shared by link');

        wrapper.unmount();
    });
});
