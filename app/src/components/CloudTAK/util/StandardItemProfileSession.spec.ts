import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

vi.mock('@tak-ps/vue-tabler', () => ({
    TablerIconButton: { name: 'TablerIconButton', emits: ['click'], render: () => h('button') },
}));

import StandardItemProfileSession from './StandardItemProfileSession.vue';

const StandardItem = defineComponent({
    setup(_props, { slots }) {
        return () => h('div', slots.default?.());
    },
});

const stubs = { StandardItem, StatusDot: true };

function session(overrides: Record<string, unknown> = {}) {
    return {
        id: '1',
        username: 'me@example.com',
        created: '2026-12-12T16:41:00Z',
        ip: '2001:db8:2800:6380::29ef, 10.0.0.33',
        device_type: 'mobile',
        browser: 'Chrome WebView 158.0.0.0',
        os: 'Android 10',
        user_agent: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.0.0 Mobile Safari/537.36',
        active: true,
        ...overrides,
    };
}

function render(overrides: Record<string, unknown> = {}) {
    return mount(StandardItemProfileSession, {
        props: { session: session(overrides) },
        global: { stubs },
    });
}

describe('StandardItemProfileSession', () => {
    it('names the Android app and shows only the client address', () => {
        const wrapper = render();
        expect(wrapper.find('[data-test=session-client]').text()).toBe('Android app');
        expect(wrapper.find('[data-test=session-detail]').text()).toBe('Android 10');
        expect(wrapper.text()).toContain('2001:db8:2800:6380::29ef');
        expect(wrapper.text()).not.toContain('10.0.0.33');
    });

    it('shows the date before the address so a long address cannot push it out', () => {
        const wrapper = render();
        const created = wrapper.find('[data-test=session-created]');
        expect(created.attributes('title')).toBe(new Date('2026-12-12T16:41:00Z').toLocaleString());
        expect(created.text()).not.toContain(':00 ');
        const text = wrapper.text();
        expect(text.indexOf(created.text())).toBeLessThan(text.indexOf('2001:db8'));
    });

    it('adds the year to the date of an older session', () => {
        const year = new Date().getFullYear();
        const current = render({ created: new Date().toISOString() }).find('[data-test=session-created]').text();
        const older = render({ created: `${year - 1}-06-01T10:00:00Z` }).find('[data-test=session-created]').text();
        expect(current).not.toContain(String(year));
        expect(older).toContain(String(year - 1));
    });

    it('names a browser and gives the browser as detail', () => {
        const wrapper = render({
            browser: 'Chrome 158.0.0.0',
            os: 'Windows 10',
            device_type: 'Desktop',
            ip: '203.0.113.16, 10.0.1.32',
            user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
        });
        expect(wrapper.find('[data-test=session-client]').text()).toBe('Web browser');
        expect(wrapper.find('[data-test=session-detail]').text()).toBe('Chrome 158 · Windows 10');
    });

    it('uses a different icon for each kind of client', () => {
        const icons = new Set<string>();
        for (const overrides of [
            {},
            { browser: 'WebKit 605.1.15', os: 'iOS 18.7', user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148' },
            { browser: 'Chrome 158.0.0.0', os: 'Windows 10', user_agent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36' },
            { browser: 'Unknown', os: 'Unknown', user_agent: 'curl/8.5.0' },
        ]) {
            const wrapper = render(overrides);
            icons.add(wrapper.find('[data-test=session-client-icon]').classes().join(' '));
        }
        expect(icons.size).toBe(4);
    });

    it('asks to terminate the session', async () => {
        const wrapper = render();
        wrapper.findComponent({ name: 'TablerIconButton' }).vm.$emit('click', new Event('click'));
        expect(wrapper.emitted('terminate')?.[0]).toEqual(['1']);
    });
});
