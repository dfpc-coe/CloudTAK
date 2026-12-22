import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const POST = vi.hoisted(() => vi.fn());

vi.mock('../../std.ts', () => ({
    server: { POST },
    setSessionRefresher: vi.fn()
}));

vi.mock('../../router.ts', () => ({ default: {} }));

vi.mock('vue-router', () => ({
    useRoute: () => ({ query: {} }),
    useRouter: () => ({ replace: vi.fn() })
}));

vi.mock('../../utils/login-config.ts', () => ({
    loadLoginConfig: vi.fn(async () => {}),
    loginConfig: {
        loaded: true,
        login: undefined,
        passkey: { enabled: true },
        oidc: { enabled: true, enforced: false, discovery: 'https://sso.example.com', name: 'SSO', logo: '' }
    }
}));

import LoginBox from './LoginBox.vue';
import { useAppStore } from '../../stores/app.ts';

async function render(renew: boolean) {
    const appStore = useAppStore();
    vi.spyOn(appStore, 'getUsername').mockResolvedValue('user@example.com');
    const wrapper = mount(LoginBox, { props: { renew } });
    await flushPromises();
    return { appStore, wrapper };
}

const button = (wrapper: ReturnType<typeof mount>, text: string) =>
    wrapper.findAll('button').find((b) => b.text() === text);

describe('LoginBox', () => {
    beforeEach(() => {
        POST.mockReset();
        setActivePinia(createPinia());
    });

    it('offers every sign in method on the login page', async () => {
        const { wrapper } = await render(false);

        expect(button(wrapper, 'Sign In')).toBeDefined();
        expect(button(wrapper, 'Not Me')).toBeDefined();
        expect(wrapper.text()).toContain('Sign in with SSO');
        expect(wrapper.text()).toContain('Sign in with Passkey');
    });

    it('only asks for a password when renewing', async () => {
        const { appStore, wrapper } = await render(true);
        appStore.user = true;
        appStore.setCertificateStatus({ certRenewalRequired: true });
        await flushPromises();

        expect(wrapper.text()).toContain('user@example.com');
        expect(wrapper.text()).not.toContain('Sign in with');
        expect(button(wrapper, 'Not Me')).toBeUndefined();

        await button(wrapper, 'Not Now')!.trigger('click');
        expect(appStore.certificatePrompt).toBe(false);

        // Still expiring stays dismissed, revoked prompts again
        appStore.setCertificateStatus({ certRenewalRequired: true });
        expect(appStore.certificatePrompt).toBe(false);
        appStore.setCertificateStatus({ certRenewalRequired: true, certExpired: true });
        expect(appStore.certificatePrompt).toBe(true);
    });

    it('keeps a revoked certificate prompt open until renewal succeeds', async () => {
        const { appStore, wrapper } = await render(true);
        appStore.user = true;
        appStore.setCertificateStatus({ certRenewalRequired: true, certExpired: true });
        await flushPromises();

        expect(button(wrapper, 'Not Now')).toBeUndefined();
        expect(button(wrapper, 'Sign Out')).toBeDefined();

        POST.mockResolvedValueOnce({ error: { message: 'Invalid password' } });
        await wrapper.find('input').setValue('wrong');
        await button(wrapper, 'Renew Certificate')!.trigger('click');
        await flushPromises();

        expect(wrapper.text()).toContain('Invalid password');
        expect(appStore.certificatePrompt).toBe(true);

        POST.mockResolvedValueOnce({ data: {} });
        await button(wrapper, 'Renew Certificate')!.trigger('click');
        await flushPromises();

        expect(POST).toHaveBeenLastCalledWith('/api/login/certificate', { body: { password: 'wrong' } });
        expect(appStore.certificatePrompt).toBe(false);
        expect(wrapper.emitted('done')).toHaveLength(1);
    });
});
