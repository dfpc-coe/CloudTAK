/**
 * SSO login for the Capacitor app. The bundled app and the server are
 * different origins, so the login runs in the system browser and returns
 * through the app's URL scheme with a one-time code. The code is redeemed
 * together with a verifier only this app holds, so the URL alone is worthless.
 */
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';
import { server, stdurl } from '../std.ts';
import type { Login_CreateRes } from '../types.ts';
import { isNativePlatform } from './capacitor.ts';

/** Matches the Android `custom_url_scheme` string and the iOS CFBundleURLSchemes */
export const APP_SCHEME = 'io.cloudtak.app';

/** First native build that registers APP_SCHEME - web bundles also reach older builds over the air */
export const NATIVE_SSO_VERSION = '14.20.0';

const PENDING_KEY = 'ssoPending';

export type SSOCallback = { code: string } | { error: string };

type Pending = { verifier: string; redirect?: string };

export function versionAtLeast(version: string, minimum: string): boolean {
    const a = version.split('.').map((part) => parseInt(part) || 0);
    const b = minimum.split('.').map((part) => parseInt(part) || 0);

    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    }

    return true;
}

export async function supportsNativeSSO(): Promise<boolean> {
    if (!isNativePlatform()) return false;

    try {
        const { version } = await App.getInfo();
        return versionAtLeast(version, NATIVE_SSO_VERSION);
    } catch (err) {
        console.warn('Failed to read the app version', err);
        return false;
    }
}

function base64url(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function createChallenge(): Promise<{ verifier: string; challenge: string }> {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export function parseSSOCallback(raw: string): SSOCallback | null {
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }

    if (url.protocol !== `${APP_SCHEME}:` || url.hostname !== 'login') return null;

    const error = url.searchParams.get('sso_error');
    if (error) return { error };

    const code = url.searchParams.get('code');
    if (code) return { code };

    return null;
}

async function readPending(): Promise<Pending | null> {
    const { value } = await Preferences.get({ key: PENDING_KEY });
    if (!value) return null;

    try {
        const pending = JSON.parse(value) as Pending;
        return typeof pending.verifier === 'string' ? pending : null;
    } catch {
        return null;
    }
}

export async function startNativeSSO(redirect?: string): Promise<void> {
    const { verifier, challenge } = await createChallenge();

    // Android may recreate the app while the browser is open, so this cannot live in memory
    await Preferences.set({ key: PENDING_KEY, value: JSON.stringify({ verifier, redirect } satisfies Pending) });

    const url = stdurl('/api/login/oidc');
    url.searchParams.set('app_challenge', challenge);
    if (redirect) url.searchParams.set('redirect', redirect);

    await Browser.open({ url: url.toString() });
}

/**
 * Returns null when no login is pending, such as the same URL delivered twice
 */
export async function completeNativeSSO(code: string): Promise<{ login: Login_CreateRes; redirect?: string } | null> {
    const pending = await readPending();
    if (!pending) return null;

    await Preferences.remove({ key: PENDING_KEY });

    const res = await server.POST('/api/login/oidc/exchange', {
        body: { code, verifier: pending.verifier }
    });
    if (res.error) throw new Error(res.error.message);

    return { login: res.data, redirect: pending.redirect };
}

export async function closeSSOBrowser(): Promise<void> {
    try {
        await Browser.close();
    } catch {
        // Android Custom Tabs cannot be closed programmatically
    }
}

export async function listenForSSOCallback(handler: (callback: SSOCallback) => void): Promise<() => void> {
    const listener = await App.addListener('appUrlOpen', (event) => {
        const callback = parseSSOCallback(event.url);
        if (callback) handler(callback);
    });

    // The launch URL is never cleared, so a cold start only counts while a login is pending
    if (await readPending()) {
        const launch = await App.getLaunchUrl();
        const callback = launch?.url ? parseSSOCallback(launch.url) : null;
        if (callback) handler(callback);
    }

    return () => { void listener.remove(); };
}
