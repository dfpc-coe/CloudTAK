import { describe, expect, it } from 'vitest';
import { sessionAddress, sessionClient } from './session-client.ts';

// User agents as the API stored them (with what its parser made of them), taken from real sessions
const SESSIONS = {
    androidPhone: {
        user_agent: 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/158.0.0.0 Mobile Safari/537.36',
        browser: 'Chrome WebView 158.0.0.0', os: 'Android 10', device_type: 'mobile',
    },
    androidTablet: {
        user_agent: 'Mozilla/5.0 (Linux; Android 16; SM-X115 Build/BP2A.250605.031.A3; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/157.0.8103.38 Safari/537.36',
        browser: 'Chrome WebView 157.0.8103.38', os: 'Android 16', device_type: 'tablet',
    },
    iosApp: {
        user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        browser: 'WebKit 605.1.15', os: 'iOS 18.7', device_type: 'mobile',
    },
    iosSafari: {
        user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1',
        browser: 'Mobile Safari 27.2', os: 'iOS 27.2', device_type: 'mobile',
    },
    iosChrome: {
        user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/157.0.8103.37 Mobile/15E148 Safari/604.1',
        browser: 'Mobile Chrome 157.0.8103.37', os: 'iOS 27.2.1', device_type: 'mobile',
    },
    androidChrome: {
        user_agent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Mobile Safari/537.36',
        browser: 'Mobile Chrome 157.0.0.0', os: 'Android 10', device_type: 'mobile',
    },
    windowsChrome: {
        user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
        browser: 'Chrome 158.0.0.0', os: 'Windows 10', device_type: 'Desktop',
    },
    macFirefox: {
        user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:156.0) Gecko/20100101 Firefox/156.0',
        browser: 'Firefox 156.0', os: 'macOS 10.15', device_type: 'Desktop',
    },
    chromeOs: {
        user_agent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
        browser: 'Chrome 154.0.0.0', os: 'Chrome OS 14541.0.0', device_type: 'Desktop',
    },
    curl: { user_agent: 'curl/8.5.0', browser: 'Unknown', os: 'Unknown', device_type: 'Desktop' },
    python: { user_agent: 'Python-urllib/3.12', browser: 'Unknown', os: 'Unknown', device_type: 'Desktop' },
    headless: {
        user_agent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/149.0.7827.55 Safari/537.36',
        browser: 'Chrome Headless 149.0.7827.55', os: 'Linux', device_type: 'Desktop',
    },
};

describe('sessionClient', () => {
    it('tells the Android app from a browser on Android', () => {
        expect(sessionClient(SESSIONS.androidPhone)).toEqual({ kind: 'android-app', label: 'Android app', detail: 'Android 10' });
        expect(sessionClient(SESSIONS.androidTablet)).toEqual({ kind: 'android-app', label: 'Android app', detail: 'Android 16 · tablet' });
        expect(sessionClient(SESSIONS.androidChrome)).toEqual({ kind: 'browser', label: 'Web browser', detail: 'Chrome 157 · Android 10' });
    });

    it('tells the iOS app from Safari and Chrome on iOS', () => {
        expect(sessionClient(SESSIONS.iosApp)).toEqual({ kind: 'ios-app', label: 'iOS app', detail: 'iOS 18.7' });
        expect(sessionClient(SESSIONS.iosSafari)).toEqual({ kind: 'browser', label: 'Web browser', detail: 'Safari 27 · iOS 27.2' });
        expect(sessionClient(SESSIONS.iosChrome)).toEqual({ kind: 'browser', label: 'Web browser', detail: 'Chrome 157 · iOS 27.2.1' });
    });

    it('describes desktop browsers without the version of a frozen platform', () => {
        expect(sessionClient(SESSIONS.windowsChrome).detail).toBe('Chrome 158 · Windows 10');
        expect(sessionClient(SESSIONS.macFirefox).detail).toBe('Firefox 156 · macOS');
        expect(sessionClient(SESSIONS.chromeOs).detail).toBe('Chrome 154 · Chrome OS');
    });

    it('calls tools and headless browsers scripts', () => {
        expect(sessionClient(SESSIONS.curl)).toEqual({ kind: 'script', label: 'Script', detail: 'curl/8.5.0' });
        expect(sessionClient(SESSIONS.python)).toEqual({ kind: 'script', label: 'Script', detail: 'Python-urllib/3.12' });
        expect(sessionClient(SESSIONS.headless)).toEqual({ kind: 'script', label: 'Script', detail: 'Chrome Headless 149' });
    });

    it('treats a session without a user agent as a browser', () => {
        expect(sessionClient({ user_agent: '', browser: 'Unknown', os: 'Unknown', device_type: 'Desktop' }))
            .toEqual({ kind: 'browser', label: 'Web browser', detail: '' });
        expect(sessionClient({})).toEqual({ kind: 'browser', label: 'Web browser', detail: '' });
    });
});

describe('sessionAddress', () => {
    it('keeps the client address of the forwarded chain', () => {
        expect(sessionAddress('203.0.113.16, 10.0.1.32')).toBe('203.0.113.16');
        expect(sessionAddress('2001:db8:2800:6380::29ef, 10.0.0.33')).toBe('2001:db8:2800:6380::29ef');
        expect(sessionAddress('203.0.113.16')).toBe('203.0.113.16');
        expect(sessionAddress(undefined)).toBe('');
    });
});
