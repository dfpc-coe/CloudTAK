import createClient from "openapi-fetch";
import { Browser } from '@capacitor/browser';
import { Preferences } from '@capacitor/preferences';
import type { Middleware } from "openapi-fetch";
import type { paths } from '@cloudtak/api-types'
import type { paths as tilePaths } from '@cloudtak/tiles-types'
import type { APIError } from './types.js'
import type { Router } from 'vue-router'
import { isNativePlatform, openSecondaryView } from './utils/capacitor.ts';
import { reportError } from './lib/reporting/index.ts';
import { db } from './database.ts';
import { parseWorkerBootConfig } from './utils/worker-boot.ts';
import { version } from '../package.json';

/**
 * Default timeout applied to every API request issued through `std()` and the
 * typed `server` client.
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 20000;

/** Identifies the client and its version to the API on every request */
export const REQUESTED_WITH = `CloudTAK/${version}`;

export const serverUrl = await getRuntimeServerUrl();
export const server = await getServer();

// Registered by the app store - exchanges the stored refresh token for a new
// login token and returns it, or undefined when the session cannot be extended
let sessionRefresher: (() => Promise<string | undefined>) | undefined;

export function setSessionRefresher(fn: (() => Promise<string | undefined>) | undefined): void {
    sessionRefresher = fn;
}

export async function getServer() {
    const timedFetch = fetchWithTimeout(DEFAULT_REQUEST_TIMEOUT_MS);

    const server = createClient<paths>({
        baseUrl: serverUrl,
        fetch: timedFetch,
    });

    server.use(...clientMiddleware(timedFetch));

    return server;
}

export type TilesConfig = paths['/api/config/tiles']['get']['responses']['200']['content']['application/json'];

let tilesConfig: Promise<TilesConfig> | undefined;

/** Tile server configuration, requested once per session */
export function getTilesConfig(): Promise<TilesConfig> {
    if (!tilesConfig) {
        const pending = server.GET('/api/config/tiles').then(({ data, error }) => {
            if (error) throw new Error(error.message || 'Failed to load tile configuration');
            return data;
        });

        pending.catch(() => {
            if (tilesConfig === pending) tilesConfig = undefined;
        });

        tilesConfig = pending;
    }

    return tilesConfig;
}

/**
 * Typed client for the tile server advertised by `/api/config/tiles`
 *
 * TileJSON only carries a token on its tile URLs when `token` is passed as a query parameter
 */
export async function getTiles() {
    const data = await getTilesConfig();
    if (!data.url) throw new Error('Tile configuration did not include a tile server URL');

    const timedFetch = fetchWithTimeout(DEFAULT_REQUEST_TIMEOUT_MS);

    const tiles = createClient<tilePaths>({
        baseUrl: data.url,
        fetch: timedFetch,
    });

    tiles.use(...clientMiddleware(timedFetch));

    return tiles;
}

function clientMiddleware(timedFetch: typeof fetch): Middleware[] {
    const authMiddleware: Middleware = {
        async onRequest({ request }) {
            const token = await getRuntimeToken();

            request.headers.set('X-Requested-With', REQUESTED_WITH);

            if (token && !request.headers.has('Authorization')) {
                request.headers.set('Authorization', `Bearer ${token}`);
            }

            return request;
        },
    };

    const normalizeMiddleware: Middleware = {
        async onResponse({ response }) {
            return await normalizeErrorResponse(response);
        },
    };

    const errorReportMiddleware: Middleware = {
        async onResponse({ request, response }) {
            const status = response.status;

            const shouldReport =
                status >= 500 ||
                (status >= 400 && ![401, 403].includes(status));

            if (!shouldReport) return;

            // Avoid infinite loop - never report failures on the error endpoint itself.
            if (request.url.includes('/api/error')) return;

            let body: string;
            try {
                body = (await response.clone().text()) || '<empty>';
            } catch {
                body = '<unreadable>';
            }

            reportError(`HTTP ${status}: ${request.method} ${request.url}`, body);
        },
    };

    // Mirrors std(): a 401 on an expired session is verified against /login,
    // the session is refreshed, and the original request is replayed once
    const replayable = new WeakMap<Request, Request>();

    const refreshMiddleware: Middleware = {
        async onRequest({ request }) {
            if (!isWebWorker()) replayable.set(request, request.clone());
            return request;
        },
        async onResponse({ request, response }) {
            if (response.status !== 401 || isWebWorker()) return response;

            const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
            const loginRes = await fetch(stdurl('/login'), {
                headers: token ? { Authorization: `Bearer ${token}` } : {}
            });

            if (loginRes.status !== 401) return response;

            const refreshed = sessionRefresher ? await sessionRefresher() : undefined;

            if (!refreshed) {
                await Preferences.remove({ key: 'token' });
                return response;
            }

            const original = replayable.get(request) ?? request;
            const headers = new Headers(original.headers);
            headers.set('Authorization', `Bearer ${refreshed}`);

            return await timedFetch(new Request(original, { headers, duplex: 'half' } as RequestInit));
        },
    };

    // onResponse runs in reverse order - normalize sees the final response
    return [normalizeMiddleware, authMiddleware, refreshMiddleware, errorReportMiddleware];
}

/**
 * Authorization header for an explicit token, or none so the client's
 * middleware supplies the session token
 */
export function bearer(token?: string | null): Record<string, string> | undefined {
    return token ? { Authorization: `Bearer ${token}` } : undefined;
}

/**
 * A fetch that rejects after `timeoutMs` so a stalled connection never hangs
 * a caller - the caller's own AbortSignal is honoured as well
 */
export function fetchWithTimeout(timeoutMs: number): typeof fetch {
    return async (input, init) => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        const upstream = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        const signal = upstream ? anySignal([upstream, controller.signal]) : controller.signal;

        try {
            return await fetch(input, { ...init, signal });
        } catch (err) {
            throw networkError(err, {
                timedOut: controller.signal.aborted && !upstream?.aborted,
                url: input instanceof Request ? input.url : String(input)
            });
        } finally {
            clearTimeout(timeoutId);
        }
    };
}

const STATUS_MESSAGES: Record<number, string> = {
    400: 'The server could not understand the request',
    401: 'You are not signed in or your session has expired',
    403: 'You do not have permission to do this',
    404: 'The requested item could not be found',
    408: 'The server took too long to respond',
    413: 'The request was too large for the server to accept',
    429: 'Too many requests - wait a moment and try again',
    500: 'The server ran into an unexpected problem',
    502: 'The server could not be reached - it may be restarting',
    503: 'The server is temporarily unavailable',
    504: 'The server took too long to respond',
};

export function httpErrorMessage(status: number): string {
    const message = STATUS_MESSAGES[status]
        || (status >= 500 ? 'The server ran into an unexpected problem' : 'The request could not be completed');

    return `${message} (HTTP ${status})`;
}

/**
 * Human readable Error for a fetch() that rejected before any response arrived
 *
 * Callers classify these by type and wording: an unreachable server stays a
 * TypeError and a timeout message contains "timed out"
 */
export function networkError(err: unknown, opts: { timedOut?: boolean, url?: string } = {}): Error {
    if (opts.timedOut) {
        return describe(new Error('The request timed out - check your connection and try again', { cause: err }), opts.url);
    }

    if (!(err instanceof TypeError)) return err instanceof Error ? err : toError(err);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return describe(new TypeError('You appear to be offline - check your network connection', { cause: err }), opts.url);
    }

    return describe(new TypeError('Unable to reach the server - check your network connection', { cause: err }), opts.url);
}

function toError(err: unknown): Error {
    if (err && typeof err === 'object' && 'name' in err && 'message' in err) return err as Error;
    return new Error(String(err));
}

function describe(error: Error, url?: string): Error {
    const detail = toError(error.cause).message;
    // @ts-expect-error Shown in TablerAlert's "Advanced" dropdown
    error.body = url ? `${detail}: ${url}` : detail;
    return error;
}

/**
 * Give an error Response without a usable JSON `message` a readable one,
 * so `res.error.message` is always populated for callers of the typed client
 */
export async function normalizeErrorResponse(response: Response): Promise<Response> {
    if (response.status < 400) return response;

    let text = '';
    try {
        text = await response.clone().text();
    } catch {
        // Unreadable bodies are treated as empty
    }

    try {
        const body = JSON.parse(text) as { message?: unknown } | null;
        if (body && typeof body === 'object' && typeof body.message === 'string' && body.message.length) {
            return response;
        }
    } catch {
        // Not JSON
    }

    const headers = new Headers(response.headers);
    headers.set('Content-Type', 'application/json');
    headers.delete('Content-Length');
    headers.delete('Content-Encoding');

    return new Response(JSON.stringify({
        status: response.status,
        message: httpErrorMessage(response.status),
        details: text.slice(0, 2048)
    }), {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

export async function getRuntimeToken(): Promise<string | undefined> {
    if (!isWebWorker()) {
        const { value } = await Preferences.get({ key: 'token' });
        return value || undefined;
    }

    return (await db.config.get('token'))?.value as string | undefined;
}

async function getRuntimeServerUrl(): Promise<string> {
    if (!isWebWorker()) {
        const { value } = await Preferences.get({ key: 'serverUrl' });
        return value || getRuntimeOrigin();
    }

    // Handed over on Worker.name by the main thread - never read from
    // IndexedDB here, a stalled read would block the worker before it can
    // even signal ready
    return parseWorkerBootConfig(self.name)?.serverUrl || getRuntimeOrigin();
}

function getRuntimeOrigin(): string {
    if (typeof location !== 'undefined' && location.origin) {
        return location.origin;
    }

    if (typeof window !== 'undefined' && window.location.origin) {
        return window.location.origin;
    }

    if (typeof self !== 'undefined' && self.location.origin) {
        return self.location.origin;
    }

    return 'http://localhost';
}

export function stdurl(url: string | URL): URL {
    try {
        url = new URL(url);
    } catch (err) {
        if (err instanceof TypeError) {
            url = new URL(String(serverUrl).replace(/\/$/, '') + url);
        } else {
            throw err;
        }
    }

    return url;
}

/**
 * Standardize interactions with the backend API
 *
 * @param {URL|String} url      - Full URL or API fragment to request
 * @param {Object} [opts={}]    - Options
 */
export async function std(
    url: string | URL,
    opts: {
        token?: string;
        download?: boolean | string;
        headers?: Record<string, string>;
        body?: unknown;
        method?: string;
        signal?: AbortSignal;
        timeout?: number;
    } = {}
): Promise<unknown> {
    url = stdurl(url)
    if (!opts) opts = {};

    if (!opts.headers) opts.headers = {};

    const authToken = opts.token || await getRuntimeToken();

    if (!(opts.body instanceof FormData) && typeof opts.body === 'object' && !opts.headers['Content-Type']) {
        opts.body = JSON.stringify(opts.body);
        opts.headers['Content-Type'] = 'application/json';
    }

    if (authToken && !opts.headers.Authorization) {
        opts.headers['Authorization'] = 'Bearer ' + authToken;
    }

    opts.headers['X-Requested-With'] = REQUESTED_WITH;

    // Guard every request with a timeout so a stalled connection (common on
    // native cold-starts where the network stack is not yet warm) rejects
    // instead of hanging forever and trapping the UI on the loading splash.
    const timeoutMs = opts.timeout ?? DEFAULT_REQUEST_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
    const signal = opts.signal
        ? anySignal([opts.signal, timeoutController.signal])
        : timeoutController.signal;

    let res: Response;
    try {
        res = await fetch(url, { ...(opts as RequestInit), signal });
    } catch (err) {
        throw networkError(err, {
            timedOut: timeoutController.signal.aborted && !opts.signal?.aborted,
            url: String(url)
        });
    } finally {
        clearTimeout(timeoutId);
    }

    if ((res.status < 200 || res.status >= 400) && ![401].includes(res.status)) {
        const bdy = await (await normalizeErrorResponse(res)).json() as Record<string, unknown> | APIError;

        const errbody = bdy as APIError;
        const err = new Error(errbody.message || httpErrorMessage(res.status));
        // Shown in TablerAlert's "Advanced" dropdown
        // @ts-expect-error TODO Fix this
        err.body = typeof errbody.details === 'string' && errbody.details.length ? errbody.details : bdy;
        throw err;
    } else if (res.status === 401) {
        // Verify the token is actually invalid before removing it.
        // An upstream service may return an unrelated 401 that does not
        // mean the stored token has expired or been revoked.
        const loginHeaders: Record<string, string> = {};
        if (authToken) loginHeaders['Authorization'] = `Bearer ${authToken}`;
        const loginRes = await fetch(stdurl('/login'), { headers: loginHeaders });

        if (loginRes.status === 401 && !isWebWorker()) {
            const refreshed = !opts.token && sessionRefresher ? await sessionRefresher() : undefined;

            if (refreshed) {
                return await std(url, { ...opts, token: refreshed, headers: { ...opts.headers, Authorization: `Bearer ${refreshed}` } });
            }

            await Preferences.remove({ key: 'token' });
        }

        throw new Error('401');
    }

    const ContentType = res.headers.get('Content-Type');
    if (opts.download) {
        downloadBlob(await res.blob(), res, typeof opts.download === 'string' ? opts.download : 'download');

        return res;
    } else if (ContentType && ContentType.includes('application/json')) {
        return await res.json();
    } else {
        return res;
    }
}

/**
 * Combine multiple AbortSignals into a single signal that aborts when any of
 * the inputs abort. Avoids relying on `AbortSignal.any`, which is unavailable
 * in older WebKit/WKWebView runtimes.
 */
function anySignal(signals: AbortSignal[]): AbortSignal {
    const controller = new AbortController();

    for (const signal of signals) {
        if (signal.aborted) {
            controller.abort();
            break;
        }

        signal.addEventListener('abort', () => controller.abort(), { once: true });
    }

    return controller.signal;
}

export function downloadBlob(blob: Blob, response: Response, fallbackName: string): void {
    const contentDisposition = response.headers.get('Content-Disposition');
    let name = fallbackName;

    if (contentDisposition) {
        const matches = /filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/.exec(contentDisposition);
        if (matches?.[1]) {
            name = matches[1].replace(/['"]/g, '');
        }
    }

    const fileUrl = URL.createObjectURL(new File([blob], name));
    const link = document.createElement('a');
    link.href = fileUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(fileUrl);
}

export async function downloadUrl(
    url: string | URL,
    opts: {
        filename?: string;
        token?: boolean;
        native?: boolean;
    } = {}
): Promise<void> {
    if (isWebWorker()) throw new Error('Downloads require a browser context');

    const href = stdurl(url);

    if (opts.token) {
        const token = await getRuntimeToken();
        if (token) href.searchParams.set('token', token);
    }

    if (opts.native !== false && isNativePlatform()) {
        await Browser.open({ url: href.toString() });
        return;
    }

    const link = document.createElement('a');
    link.href = href.toString();
    link.rel = 'noopener';
    if (opts.filename) link.download = opts.filename;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function isWebWorker() {
    return typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
}


export function stdclick($router: Router, event: MouseEvent | KeyboardEvent, path: string) {
    if (event.ctrlKey === true) {
        const routeData = $router.resolve(path);
        void openSecondaryView(routeData.href);
    } else {
        $router.push(path);
    }
}

export function humanSeconds(seconds: number): string {
        const date = new Date(seconds * 1000);
        const str = [];
        if (date.getUTCDate()-1 !== 0) str.push(date.getUTCDate()-1 + " days");
        if (date.getUTCHours() !== 0 ) str.push(date.getUTCHours() + " hrs");
        if (date.getUTCMinutes() !== 0) str.push(date.getUTCMinutes() + " mins");
        if (date.getUTCSeconds() !== 0) str.push(date.getUTCSeconds() + " secs");
        if (date.getUTCMilliseconds() !== 0) str.push(date.getUTCMilliseconds() + " ms");
        return str.join(', ');
}

