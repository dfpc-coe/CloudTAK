import { mount, flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

const GET = vi.fn();
const PUT = vi.fn();

vi.mock('../../../std.ts', () => ({
    server: {
        GET: (...args: unknown[]) => GET(...args),
        PUT: (...args: unknown[]) => PUT(...args)
    },
    stdurl: (path: string) => new URL(path, 'https://cloudtak.example.com')
}));

import ConfigScim from './ConfigScim.vue';

async function mountScim(config: Record<string, unknown>) {
    GET.mockResolvedValue({ data: config, error: undefined });
    PUT.mockResolvedValue({ data: {}, error: undefined });

    document.body.innerHTML = "<div id='admin-config-actions'></div>";

    const wrapper = mount(ConfigScim, { attachTo: document.body });

    await flushPromises();

    return wrapper;
}

async function action(title: string) {
    document.querySelector<HTMLElement>(`#admin-config-actions [title="${title}"]`)!.click();
    await flushPromises();
}

describe('Admin/AdminConfig/ConfigScim', () => {
    afterEach(() => {
        GET.mockReset();
        PUT.mockReset();
    });

    it('hides the Agency settings until Agency provisioning is enabled', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::agency::enabled': false,
            'scim::agency::prefix': 'Agency-'
        });

        expect(GET).toHaveBeenCalledWith('/api/config', {
            params: { query: { keys: 'scim::enabled,scim::token,scim::agency::enabled,scim::agency::prefix,scim::group::enabled,scim::group::prefix' } }
        });

        expect(wrapper.text()).toContain('Enable Agency Provisioning via SCIM Groups');
        expect(wrapper.text()).not.toContain('Agency Group Prefix');
    });

    it('shows the prefix with an example Group name and saves every key', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::agency::enabled': true,
            'scim::agency::prefix': 'Agency-'
        });

        expect(wrapper.text()).toContain('Agency Group Prefix');
        expect(wrapper.text()).toContain('Example Group name: Agency-12');

        await action('Edit');
        await action('Save');

        expect(PUT).toHaveBeenCalledWith('/api/config', {
            body: {
                'scim::enabled': true,
                'scim::token': 'token',
                'scim::agency::enabled': true,
                'scim::agency::prefix': 'Agency-',
                'scim::group::enabled': false
            }
        });
    });

    it('hides the TAK Server Group prefix until TAK Server Group provisioning is enabled', async () => {
        const disabled = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::group::enabled': false,
            'scim::group::prefix': 'tak_'
        });

        expect(disabled.text()).toContain('Store TAK Server Groups from SCIM Groups');
        expect(disabled.text()).not.toContain('TAK Server Group Prefix');

        const enabled = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::group::enabled': true,
            'scim::group::prefix': 'tak_'
        });

        expect(enabled.text()).toContain('TAK Server Group Prefix');
        expect(enabled.text()).toContain('Example Group name: tak_Blue Team_READ');
    });

    it('confirms before saving a change to who provisions TAK Server Groups', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::group::enabled': true,
            'scim::group::prefix': 'tak_'
        });

        await action('Edit');
        await action('Save');

        expect(PUT).toHaveBeenCalledTimes(1);

        await action('Edit');
        await wrapper.findAll('input[type="checkbox"]')[2].setValue(false);
        await action('Save');

        expect(PUT).toHaveBeenCalledTimes(1);
        expect(wrapper.text()).toContain('removes every Group and membership the Identity Provider provisioned');

        await action('Save');

        expect(PUT).toHaveBeenCalledTimes(2);
        expect(wrapper.text()).not.toContain('Save again to confirm');
    });

    it('confirms before saving a changed TAK Server Group prefix', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::group::enabled': true,
            'scim::group::prefix': 'tak_'
        });

        await action('Edit');
        await wrapper.findAll('input[type="text"]').at(-1)!.setValue('group_');
        await action('Save');

        expect(PUT).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('Changing the TAK Server Group Prefix removes every Group');

        await action('Save');

        expect(PUT).toHaveBeenCalledTimes(1);
    });

    it('requires a prefix when TAK Server Group provisioning is enabled', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::group::enabled': true,
            'scim::group::prefix': ''
        });

        await action('Edit');
        await action('Save');

        expect(PUT).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('A TAK Server Group Prefix is required when TAK Server Group provisioning is enabled');
    });

    it('requires a prefix when Agency provisioning is enabled', async () => {
        const wrapper = await mountScim({
            'scim::enabled': true,
            'scim::token': 'token',
            'scim::agency::enabled': true,
            'scim::agency::prefix': ''
        });

        await action('Edit');
        await action('Save');

        expect(PUT).not.toHaveBeenCalled();
        expect(wrapper.text()).toContain('An Agency Group Prefix is required when Agency provisioning is enabled');
    });
});
