import { defineStore } from 'pinia';
import type { Subscription } from 'dexie';
import { Preferences } from '@capacitor/preferences';
import { StatusBar, Style } from '@capacitor/status-bar';
import KV from '../base/kv.ts';
import { db, liveQuery } from '../database.ts';
import { withTimeout } from '../utils/async.ts';
import { clearPluginFiles } from '../utils/plugin-store.ts';
import { unloadPlugins } from '../plugin-loader.ts';
import { clearOfflineTiles } from './modules/offline-tiles.ts';
import Config from '../base/config.ts';
import ServerManager from '../base/server.ts';
import router from '../router.ts';
import { isBundledPlatform, isNativePlatform, openExternalUrl } from '../utils/capacitor.ts';
import { syncStatusBarHeight, watchStatusBarHeight, watchKeyboardHeight } from '../utils/system-insets.ts';
import { GeolocationPermission } from './device.ts';
import { server, setSessionRefresher } from '../std.ts';
import type { Login_CreateRes } from '../types.ts';

// A failed refresh is not retried for this long so a dead session does not
// hammer the API from every expiry check
const REFRESH_RETRY_MS = 10 * 60 * 1000;

let refreshInflight: Promise<string | undefined> | undefined;
let refreshFailedAt = 0;

let logoutInflight: Promise<void> | undefined;
let revokeInflight: Promise<void> | undefined;
let signedOutUrl = '/login';

function decodeToken(token: string): { expiry: number; lifetime: number } {
    const payload = JSON.parse(atob(token.split('.')[1]));
    return {
        expiry: payload.exp * 1000,
        lifetime: (payload.exp - payload.iat) * 1000,
    };
}

export type DisplayStyleMode = 'System Default' | 'Light' | 'Dark';
export type ResolvedThemeMode = 'light' | 'dark';

// IndexedDB and network steps during bootstrap are bounded so a hung
// operation can never strand the user on the loading splash.
const BOOT_LOCAL_TIMEOUT_MS = 2000;
const BOOT_NETWORK_TIMEOUT_MS = 10000;
const TEARDOWN_TIMEOUT_MS = 10000;

// Kept outside Pinia state so Vue does not attempt to proxy them.
let displayStyleSub: Subscription | undefined;
let brandingSub: Subscription | undefined;
let stopStatusBarWatch: (() => void) | undefined;
let stopKeyboardWatch: (() => void) | undefined;
// Bumped by teardown() so a bootstrap still awaiting the native insets does not
// register watchers that nothing would ever remove
let nativeInsetsGeneration = 0;

const BRANDING_CONFIG_KEYS = [
    'login::name',
    'login::logo',
    'login::brand::enabled',
    'login::brand::logo',
    'login::background::enabled',
    'login::background::color',
    'login::signup',
    'login::forgot',
    'login::username'
] as const;
const systemThemeQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : undefined;

function resolveTheme(style: string | undefined): ResolvedThemeMode {
    if (style === 'Light') return 'light';
    if (style === 'Dark') return 'dark';
    return systemThemeQuery?.matches ? 'dark' : 'light';
}

function handleSystemThemeChange(): void {
    const store = useAppStore();
    if (store.displayStyle === 'System Default') {
        store.applyTheme();
    }
}

export const useAppStore = defineStore('cloudtak-app', {
    state: (): {
        tokenExpiry: number | null;
        tokenLifetime: number | null;
        user: boolean;
        isMobileDetected: boolean;
        loginLogo: string | undefined;
        loginName: string | undefined;
        displayStyle: DisplayStyleMode;
        resolvedTheme: ResolvedThemeMode;
        loading: boolean;
        loadingStage: string;
        reloadRequired: boolean;
        certificate: { required: boolean; expired: boolean; dismissed: boolean };
    } => ({
        tokenExpiry: null,
        tokenLifetime: null,
        user: false,
        isMobileDetected: false,
        loginLogo: undefined,
        loginName: undefined,
        displayStyle: 'System Default',
        resolvedTheme: 'dark',
        loading: true,
        loadingStage: '',
        reloadRequired: false,
        certificate: { required: false, expired: false, dismissed: false },
    }),
    getters: {
        certificatePrompt: (state): boolean => {
            return state.user && state.certificate.required && !state.certificate.dismissed;
        },
    },
    actions: {
        async setServerUrl(serverUrl: string): Promise<void> {
            await Preferences.set({ key: 'serverUrl', value: serverUrl });
        },

        // The stored session was signed in to through the Identity Provider
        async getSSO(): Promise<boolean> {
            const { value } = await Preferences.get({ key: 'sso' });
            return value === 'true';
        },

        async setSSO(sso: boolean): Promise<void> {
            if (sso) {
                await Preferences.set({ key: 'sso', value: 'true' });
            } else {
                await Preferences.remove({ key: 'sso' });
            }
        },

        async persistSession(opts: { token: string; refresh?: string; username: string; session: string }): Promise<void> {
            await Preferences.set({ key: 'token', value: opts.token });
            await KV.generate('token', opts.token);
            await KV.generate('username', opts.username);

            if (opts.refresh) {
                await Preferences.set({ key: 'refresh', value: opts.refresh });
            } else {
                await Preferences.remove({ key: 'refresh' });
            }

            this.applyToken(opts.token);

            // Native location delivery authenticates with its own copy of the
            // token - keep it current if a watch is already running
            await GeolocationPermission.updateNativeHeaders({ Authorization: `Bearer ${opts.token}` });

            await Preferences.set({
                key: 'sessionId',
                value: opts.session
            });

            await KV.generate('sessionId', opts.session);
        },

        applyToken(token: string): void {
            const decoded = decodeToken(token);
            this.tokenExpiry = decoded.expiry;
            this.tokenLifetime = decoded.lifetime;
        },

        setCertificateStatus(status: { certRenewalRequired?: boolean; certExpired?: boolean }): void {
            const required = status.certRenewalRequired === true;
            const expired = status.certExpired === true;

            this.certificate = {
                required,
                expired,
                // A reminder stays dismissed until the certificate stops working
                dismissed: this.certificate.dismissed && required && !expired,
            };
        },

        /**
         * Ask the server whether the TAK certificate still works, returning
         * true when it must be replaced before TAK requests succeed
         */
        async checkCertificate(): Promise<boolean> {
            try {
                const res = await server.GET('/api/login/certificate');
                if (res.error) throw new Error(res.error.message);

                this.setCertificateStatus(res.data);
            } catch (err) {
                console.warn('Certificate check did not complete', err);
            }

            return this.certificate.expired;
        },

        async getSessionId(): Promise<string | undefined> {
            const { value } = await Preferences.get({ key: 'sessionId' });
            return value ?? undefined;
        },

        async getUsername(): Promise<string | undefined> {
            return await KV.value('username');
        },

        // Best-effort — the server enforces token expiry, so a stalled
        // cleanup is abandoned rather than allowed to hang logout or boot.
        async clearSession(): Promise<void> {
            try {
                await withTimeout(Promise.all([
                    Preferences.remove({ key: 'token' }),
                    Preferences.remove({ key: 'refresh' }),
                    Preferences.remove({ key: 'sessionId' }),
                    Preferences.remove({ key: 'sso' }),
                    KV.delete('token'),
                    KV.delete('sessionId')
                ]), BOOT_LOCAL_TIMEOUT_MS, 'Session cleanup');
            } catch (err) {
                console.warn('Session cleanup did not complete', err);
            }
        },

        // Wipe every trace of the user from the device. Only the native
        // server URL survives so the app does not fall back to setup.
        async destroySession(): Promise<void> {
            await this.clearSession();

            const { value: serverUrl } = await Preferences.get({ key: 'serverUrl' });
            await Preferences.clear();
            if (isBundledPlatform() && serverUrl) {
                await Preferences.set({ key: 'serverUrl', value: serverUrl });
            }

            try {
                localStorage.clear();
                sessionStorage.clear();
            } catch (err) {
                console.warn('Browser storage cleanup did not complete', err);
            }

            try {
                if (await unloadPlugins()) this.reloadRequired = true;
            } catch (err) {
                console.warn('Plugin unload did not complete', err);
            }

            await clearPluginFiles().catch((err) => {
                console.warn('Plugin cleanup did not complete', err);
            });

            await clearOfflineTiles().catch((err) => {
                console.warn('Offline map cleanup did not complete', err);
            });

            await db.delete();
            await db.open();
        },

        applyTheme(style?: string): void {
            const theme = resolveTheme(style ?? this.displayStyle);
            this.resolvedTheme = theme;

            document.documentElement.setAttribute('data-bs-theme', theme);
            document.documentElement.setAttribute('data-bs-theme-base', 'neutral');
            document.documentElement.setAttribute('data-bs-theme-primary', 'blue');
        },

        // Boot paths must await this: if bootstrap settles before the login
        // navigation lands, the router view mounts the map — and the Atlas
        // worker — without a session.
        async routeLogin(): Promise<void> {
            // Already there - a navigation would drop the query an SSO login returns with
            if (window.location.pathname === '/login') return;

            const redirect = encodeURIComponent(window.location.pathname);
            if (router.hasRoute('login')) {
                await router.replace(`/login?redirect=${redirect}`);
            } else {
                window.location.href = `/login?redirect=${redirect}`;
            }
        },

        /**
         * Continue the running app on a login that replaces the one it started with
         */
        async adoptSession(login: Login_CreateRes): Promise<void> {
            await this.persistSession({
                token: login.token,
                refresh: login.refresh,
                username: login.email,
                session: login.session,
            });

            this.setCertificateStatus(login);

            setSessionRefresher(() => this.refreshSession());

            const { useMapStore } = await import('./map.ts');
            await useMapStore().updateToken(login.token);
        },

        /**
         * Exchange the stored refresh token for a new login token, returning
         * the new token or undefined when the session cannot be extended
         */
        async refreshSession(): Promise<string | undefined> {
            if (refreshInflight) return await refreshInflight;
            if (Date.now() - refreshFailedAt < REFRESH_RETRY_MS) return undefined;

            refreshInflight = (async () => {
                const { value: refresh } = await Preferences.get({ key: 'refresh' });
                if (!refresh) return undefined;

                const res = await server.POST('/api/login/refresh', { body: { refresh } });

                if (res.error) {
                    // Anything but a rejection is a network fault - the old
                    // refresh token is still good, so try again later
                    if (res.response.status === 401) {
                        await Preferences.remove({ key: 'refresh' });
                    }
                    refreshFailedAt = Date.now();
                    return undefined;
                }

                await this.adoptSession(res.data);

                return res.data.token;
            })().catch((err: unknown) => {
                console.error('Session refresh failed', err);
                refreshFailedAt = Date.now();
                return undefined;
            }).finally(() => {
                refreshInflight = undefined;
            });

            return await refreshInflight;
        },

        /**
         * Restore the stored login - with `extend` every launch also rotates
         * the token pair in the background so the session's inactivity
         * window restarts; boot only waits on it when the token has expired
         */
        async refreshLogin(opts: { extend?: boolean } = {}): Promise<void> {
            this.loading = true;

            try {
                const { value: token } = await Preferences.get({ key: 'token' });

                if (!token || Date.now() > decodeToken(token).expiry) {
                    if (!await this.refreshSession()) throw new Error(token ? 'Token expired' : 'No token found');
                } else {
                    this.applyToken(token);
                    if (opts.extend) void this.refreshSession();
                }

                setSessionRefresher(() => this.refreshSession());

                this.user = true;
            } catch (err) {
                console.error(err);
                this.tokenExpiry = null;

                await this.clearSession();
                await this.routeLogin();
            } finally {
                this.loading = false;
            }
        },

        // The token expired or was rejected by the server. Unlike logout()
        // this keeps the local database so cached data survives the re-login.
        async sessionExpired(): Promise<void> {
            if (await this.refreshSession()) return;

            this.user = false;
            this.tokenExpiry = null;
            setSessionRefresher(undefined);
            await this.clearSession();
            await this.routeLogin();
        },

        // The server terminated this session - nothing to revoke, just wipe
        // the device and return to login
        async sessionRevoked(): Promise<void> {
            revokeInflight ??= this.revoke();
            return await revokeInflight;
        },

        async revoke(): Promise<void> {
            this.signingOut();

            try {
                // The Atlas worker must release IndexedDB before it is deleted
                const { useMapStore } = await import('./map.ts');
                await withTimeout(useMapStore().destroy(), TEARDOWN_TIMEOUT_MS, 'Map teardown');
            } catch (err) {
                console.warn('Map teardown did not complete', err);
            }

            try {
                await withTimeout(this.destroySession(), TEARDOWN_TIMEOUT_MS, 'Session wipe');
            } catch (err) {
                console.warn('Session wipe did not complete', err);
            } finally {
                window.location.href = signedOutUrl;
            }
        },

        // Swaps the router view for the loading splash so nothing
        // unauthenticated stays interactive while the session is torn down
        signingOut(): void {
            this.user = false;
            this.tokenExpiry = null;
            setSessionRefresher(undefined);
            this.loadingStage = 'Signing out…';
            this.loading = true;
        },

        async logout(): Promise<void> {
            logoutInflight ??= this.revokeAndLogout();
            return await logoutInflight;
        },

        async revokeAndLogout(): Promise<void> {
            this.signingOut();

            // Revoke server side so the login tokens and push registration die with the session
            try {
                const [username, session] = await Promise.all([this.getUsername(), this.getSessionId()]);
                if (username && session) {
                    await withTimeout(server.DELETE('/api/user/{:username}/session/{:session}', {
                        params: { path: { ':username': username, ':session': session } },
                    }), BOOT_NETWORK_TIMEOUT_MS, 'Session revoke');
                }
            } catch (err) {
                console.warn('Session revoke did not complete', err);
            }

            // The Identity Provider session lives in the browser that signed in
            if (await this.getSSO()) {
                if (isBundledPlatform()) {
                    try {
                        await openExternalUrl('/api/logout');
                    } catch (err) {
                        console.warn('Failed to open the SSO logout page', err);
                    }
                } else {
                    signedOutUrl = '/api/logout';
                }
            }

            await this.sessionRevoked();
        },

        async bootstrap(): Promise<boolean> {
            this.loadingStage = 'Connecting to server…';

            if (!isBundledPlatform()) {
                await this.setServerUrl(window.location.origin);
            } else {
                const { value } = await Preferences.get({ key: 'serverUrl' });
                const serverUrl = value?.trim();

                if (!serverUrl) {
                    window.location.href = '/setup.html';
                    return false;
                }
            }

            this.loadingStage = 'Setting up styles…';

            if (isNativePlatform()) {
                try {
                    // Transparent status bar drawn over the map; a scrim in
                    // Map.vue tints the inset area to match the top controls
                    await StatusBar.setOverlaysWebView({ overlay: true });
                    await StatusBar.setStyle({ style: Style.Dark });

                    // Android WebViews don't reliably report env(safe-area-inset-top),
                    // so publish the native height as a fallback for --status-bar-height
                    // and keep it current as the phone rotates (the bar is shorter or hidden
                    // in landscape). iOS relies on env() alone.
                    const generation = ++nativeInsetsGeneration;
                    const superseded = (): boolean => generation !== nativeInsetsGeneration;
                    // A failed first read must not stop the watchers from being set up
                    await syncStatusBarHeight().catch((err: unknown) => {
                        console.warn('Failed to read the status bar height', err);
                    });
                    // A teardown or a newer bootstrap owns the watchers from here on - leave theirs alone
                    if (!superseded()) {
                        stopStatusBarWatch?.();
                        stopStatusBarWatch = watchStatusBarHeight();
                        // The keyboard does not resize the webview, so landscape layouts need its height
                        stopKeyboardWatch?.();
                        stopKeyboardWatch = undefined;
                        const stopKeyboard = await watchKeyboardHeight();
                        if (superseded()) stopKeyboard();
                        else stopKeyboardWatch = stopKeyboard;
                    }
                } catch (err) {
                    console.warn('Failed to configure native status bar overlay', err);
                }
            }

            this.applyTheme();

            displayStyleSub = liveQuery(() => db.profile.get('display_style')).subscribe((entry) => {
                const style = entry?.value;
                this.displayStyle = style === 'Light' || style === 'Dark' ? style : 'System Default';
                this.applyTheme(this.displayStyle);
            });

            systemThemeQuery?.addEventListener('change', handleSystemThemeChange);

            // Branding must never block boot: cached values now, network only for missing keys
            brandingSub = liveQuery(() => db.config.bulkGet(['login::logo', 'login::name'])).subscribe(([logo, name]) => {
                this.loginLogo = logo?.value as string | undefined;
                this.loginName = name?.value as string | undefined;
            });

            void Config.list([...BRANDING_CONFIG_KEYS])
                .then(() => Config.sync())
                .catch((err) => {
                    console.warn('Failed to load login branding', err);
                });

            this.loadingStage = 'Checking your account…';

            let status;
            try {
                const username = await withTimeout(db.profile.get('username'), BOOT_LOCAL_TIMEOUT_MS, 'Profile lookup');

                status = username
                    ? 'configured'
                    : (await withTimeout(ServerManager.get(), BOOT_NETWORK_TIMEOUT_MS, 'Server status check')).status;
            } catch (err) {
                console.warn('Server Error (Likely the server is in a configured state)', err);
                status = 'configured';
            }

            if (status === 'unconfigured') {
                await this.clearSession();
                await router.push('/configure');
                return false;
            }

            const { value: token } = await Preferences.get({ key: 'token' });

            if (token) {
                this.loadingStage = 'Signing you in…';
                await this.refreshLogin({ extend: true });
            } else if (router.currentRoute.value.name !== 'login') {
                await this.routeLogin();
            }

            return true;
        },

        teardown(): void {
            nativeInsetsGeneration++;
            stopStatusBarWatch?.();
            stopStatusBarWatch = undefined;
            stopKeyboardWatch?.();
            stopKeyboardWatch = undefined;

            systemThemeQuery?.removeEventListener('change', handleSystemThemeChange);

            if (displayStyleSub) {
                displayStyleSub.unsubscribe();
                displayStyleSub = undefined;
            }

            if (brandingSub) {
                brandingSub.unsubscribe();
                brandingSub = undefined;
            }
        },
    },
});
