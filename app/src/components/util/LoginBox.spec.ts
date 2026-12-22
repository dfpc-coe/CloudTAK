import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const POST = vi.hoisted(() => vi.fn());
const route = vi.hoisted(() => ({ query: {} as Record<string, string>, fullPath: '/menu/settings' }));
const replace = vi.hoisted(() => vi.fn());
const startSSO = vi.hoisted(() => vi.fn());
const completeSSO = vi.hoisted(() => vi.fn());

vi.mock('../../std.ts', () => ({
    server: { POST },
    setSessionRefresher: vi.fn()
}));

vi.mock('../../router.ts', () => ({ default: {} }));

vi.mock('vue-router', () => ({
    useRoute: () => route,
    useRouter: () => ({ replace })
}));

vi.mock('../../utils/sso.ts', async (original) => ({
    ...await original<typeof import('../../utils/sso.ts')>(),
    startSSO,
    completeSSO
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

const login = {
    token: `header.${btoa(JSON.stringify({ iat: 1, exp: 2 }))}.signature`,
    refresh: 'refresh',
    access: 'user',
    email: 'user@example.com',
    session: 'session'
};

async function render(renew: boolean, sso = false) {
    const appStore = useAppStore();
    vi.spyOn(appStore, 'getUsername').mockResolvedValue('user@example.com');
    vi.spyOn(appStore, 'getSSO').mockResolvedValue(sso);
    const setSSO = vi.spyOn(appStore, 'setSSO').mockResolvedValue();
    const persist = vi.spyOn(appStore, 'persistSession').mockResolvedValue();
    const wrapper = mount(LoginBox, { props: { renew } });
    await flushPromises();
    return { appStore, persist, setSSO, wrapper };
}

const button = (wrapper: ReturnType<typeof mount>, text: string) =>
    wrapper.findAll('button').find((b) => b.text() === text);

describe('LoginBox', () => {
    beforeEach(() => {
        POST.mockReset();
        replace.mockReset();
        startSSO.mockReset();
        completeSSO.mockReset();
        route.query = {};
        setActivePinia(createPinia());
    });

    it('offers every sign in method on the login page', async () => {
        const { wrapper } = await render(false);

        expect(button(wrapper, 'Sign In')).toBeDefined();
        expect(button(wrapper, 'Not Me')).toBeDefined();
        expect(wrapper.text()).toContain('Sign in with Passkey');

        await button(wrapper, 'Sign in with SSO')!.trigger('click');
        expect(startSSO).toHaveBeenCalledWith(undefined);
    });

    it('exchanges the code an SSO login returns with', async () => {
        route.query = { code: 'one-time', redirect: '/menu' };
        completeSSO.mockResolvedValueOnce({ login, redirect: '/menu/settings' });

        const { persist, setSSO, wrapper } = await render(false);

        expect(replace).toHaveBeenCalledWith({ query: { redirect: '/menu' } });
        expect(completeSSO).toHaveBeenCalledWith('one-time');
        expect(persist).toHaveBeenCalledWith(expect.objectContaining({ token: login.token, username: login.email }));
        expect(setSSO).toHaveBeenCalledWith(true);
        expect(wrapper.emitted('done')).toEqual([['/menu/settings']]);
    });

    it('shows why an SSO login failed', async () => {
        route.query = { sso_error: 'User is disabled' };

        const { wrapper } = await render(false);

        expect(wrapper.text()).toContain('User is disabled');
        expect(completeSSO).not.toHaveBeenCalled();
        expect(wrapper.emitted('done')).toBeUndefined();

        completeSSO.mockRejectedValueOnce(new Error('Login verification failed'));
        route.query = { code: 'one-time' };

        const failed = await render(false);
        await flushPromises();

        expect(failed.wrapper.text()).toContain('Login verification failed');
        expect(button(failed.wrapper, 'Sign In')).toBeDefined();
    });

    it('renews an SSO session by signing in again', async () => {
        const { appStore, wrapper } = await render(true, true);
        appStore.user = true;
        appStore.setCertificateStatus({ certRenewalRequired: true, certExpired: true });
        await flushPromises();

        expect(wrapper.text()).toContain('Sign in again to issue a new one');
        expect(wrapper.find('input').exists()).toBe(false);
        expect(button(wrapper, 'Renew Certificate')).toBeUndefined();

        await button(wrapper, 'Renew with SSO')!.trigger('click');
        expect(startSSO).toHaveBeenCalledWith('/menu/settings');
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
