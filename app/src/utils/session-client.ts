/**
 * What a login session was made with, worked out from the user agent the API stored for it.
 *
 * The native apps are Capacitor WebViews, which is how they tell from a browser:
 * - the Android app's WebView adds `; wv)` to the user agent
 * - the iOS app's WKWebView sends no `Version/` or `Safari/` token, which Safari and the browsers on iOS do
 */

export type SessionClientKind = 'android-app' | 'ios-app' | 'browser' | 'script';

export type SessionClient = {
    kind: SessionClientKind;
    /** Headline, ie: `Android app` */
    label: string;
    /** Platform line, ie: `Android 16 · tablet` or `Chrome 158 · Windows 10` */
    detail: string;
};

export type SessionClientInput = {
    user_agent?: string | null;
    browser?: string | null;
    os?: string | null;
    device_type?: string | null;
};

const SCRIPT = /^(curl|wget|python|node|undici|axios|go-http-client|postmanruntime|java|okhttp)\b|HeadlessChrome/i;
const IOS_DEVICE = /\b(iPhone|iPad|iPod)\b/;
const IOS_BROWSER = /\b(Safari|CriOS|FxiOS|EdgiOS|OPiOS)\//;

function present(value: string | null | undefined): string {
    const text = (value || '').trim();
    return text === 'Unknown' ? '' : text;
}

/** The platform has a version that means nothing: macOS and Chrome OS report a frozen one */
function platform(os: string | null | undefined): string {
    return present(os).replace(/^(macOS|Chrome OS)\b.*$/, '$1');
}

/** `Mobile Chrome 157.0.8103.37` => `Chrome 157` */
function browserName(browser: string | null | undefined): string {
    const text = present(browser).replace(/^Mobile\s+/, '');
    const match = text.match(/^(.*?)\s+(\d+)(?:\.[\d.]*)?$/);
    return match ? `${match[1]} ${match[2]}` : text;
}

function join(parts: Array<string>): string {
    return parts.filter(Boolean).join(' · ');
}

/** Only a tablet is worth saying, mobile and desktop follow from the platform and the icon */
function device(type: string | null | undefined): string {
    return (type || '').toLowerCase() === 'tablet' ? 'tablet' : '';
}

export function sessionClient(session: SessionClientInput): SessionClient {
    const ua = session.user_agent || '';

    if (SCRIPT.test(ua)) {
        const tool = ua.split(/\s+/)[0] || 'Unknown';
        return {
            kind: 'script',
            label: 'Script',
            detail: /HeadlessChrome/.test(ua) ? (browserName(session.browser) || 'Headless Chrome') : tool.slice(0, 40),
        };
    }

    if (/;\s*wv\)/.test(ua)) {
        return {
            kind: 'android-app',
            label: 'Android app',
            detail: join([platform(session.os), device(session.device_type)]),
        };
    }

    if (IOS_DEVICE.test(ua) && !IOS_BROWSER.test(ua)) {
        return {
            kind: 'ios-app',
            label: 'iOS app',
            detail: join([platform(session.os), device(session.device_type)]),
        };
    }

    return {
        kind: 'browser',
        label: 'Web browser',
        detail: join([browserName(session.browser), platform(session.os), device(session.device_type)]),
    };
}

/** The API stores the whole `x-forwarded-for` chain, ie: `203.0.113.5, 10.0.1.32`, the first address is the client */
export function sessionAddress(ip: string | null | undefined): string {
    return (ip || '').split(',')[0].trim();
}
