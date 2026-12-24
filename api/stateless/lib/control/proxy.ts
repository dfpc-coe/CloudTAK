import Err from '@openaddresses/batch-error';
import { Headers, Response } from 'undici';
import { isSafeUrl, fetch as safeFetch } from '@tak-ps/node-safeurl';
import type ConfigStateless from '../../config.js';
import * as Default from '../constants.js';
import { FullConfigDefaults } from '../../../common/defaults.js';

export const ALLOWED_METHODS = ['GET', 'POST'] as const;

const FORWARDED_REQUEST_HEADER_ALLOWLIST = new Set([
    'accept',
    'accept-language',
    'authorization',
    'content-type',
    'if-match',
    'if-none-match',
    'user-agent',
    'x-api-key',
    'x-requested-with',
]);

const BLOCKED_REQUEST_HEADERS = new Set([
    'connection',
    'content-length',
    'cookie',
    'host',
    'origin',
    'proxy-authenticate',
    'proxy-authorization',
    'sec-fetch-dest',
    'sec-fetch-mode',
    'sec-fetch-site',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
]);

const BLOCKED_RESPONSE_HEADERS = new Set([
    'connection',
    'keep-alive',
    'proxy-authenticate',
    'proxy-authorization',
    'set-cookie',
    'te',
    'trailer',
    'transfer-encoding',
    'upgrade',
]);

export type ProxyLimits = {
    responseBytes: number;
    timeoutMs: number;
};

function normalizeOrigin(entry: string): string {
    let url: URL;

    try {
        url = new URL(entry);
    } catch {
        throw new Err(400, null, `Invalid whitelist entry: ${entry}`);
    }

    if (!['http:', 'https:'].includes(url.protocol)) {
        throw new Err(400, null, `Invalid whitelist entry protocol: ${entry}`);
    }

    if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) {
        throw new Err(400, null, 'Whitelist entries must be origin-only (scheme + host + optional port), without path, query, fragment, or credentials');
    }

    return url.origin;
}

export function sanitizeRequestHeaders(input?: Record<string, string>): Headers {
    const headers = new Headers();

    for (const [key, value] of Object.entries(input || {})) {
        const normalized = key.toLowerCase();

        if (normalized.startsWith('x-forwarded-') || normalized === 'x-real-ip') {
            throw new Err(400, null, `Header ${key} is not allowed`);
        }

        if (BLOCKED_REQUEST_HEADERS.has(normalized)) {
            throw new Err(400, null, `Header ${key} is not allowed`);
        }

        if (!FORWARDED_REQUEST_HEADER_ALLOWLIST.has(normalized) && !normalized.startsWith('x-')) {
            throw new Err(400, null, `Header ${key} is not allowed`);
        }

        headers.set(normalized, String(value));
    }

    return headers;
}

export function sanitizeResponseHeaders(headers: Headers): Record<string, string> {
    const sanitized: Record<string, string> = {};

    for (const [key, value] of headers.entries()) {
        if (BLOCKED_RESPONSE_HEADERS.has(key.toLowerCase())) continue;
        sanitized[key] = value;
    }

    return sanitized;
}

export function serializeRequestBody(method: typeof ALLOWED_METHODS[number], headers: Headers, body: unknown): string | undefined {
    if (body === undefined || body === null) return undefined;
    if (method === 'GET') throw new Err(400, null, 'GET proxy requests cannot include a body');

    let serialized: string;
    if (typeof body === 'string') {
        serialized = body;
    } else {
        serialized = JSON.stringify(body);
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
    }

    if (Buffer.byteLength(serialized) > Default.ProxyRequestBytes) {
        throw new Err(400, null, 'Proxy request body exceeds the 256KB limit');
    }

    return serialized;
}

async function readResponseBodyWithLimit(response: Response, limit: number, message: string): Promise<Buffer> {
    const declaredLength = response.headers.get('content-length');
    if (declaredLength && Number(declaredLength) > limit) {
        throw new Err(400, null, message);
    }

    const body = response.body;
    if (!body) return Buffer.alloc(0);

    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        if (value) {
            total += value.byteLength;

            if (total > limit) {
                try {
                    await reader.cancel();
                } catch {
                    // Ignore cancellation errors
                }

                throw new Err(400, null, message);
            }

            chunks.push(value);
        }
    }

    return Buffer.concat(chunks, total);
}

export async function readUpstreamBody(response: Response, limit: number): Promise<{
    body: unknown;
    encoding?: 'base64';
}> {
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    const buf = await readResponseBodyWithLimit(response, limit, `Proxy response body exceeds the ${limit} byte limit`);

    if (contentType.includes('application/json') || contentType.endsWith('+json')) {
        return { body: JSON.parse(buf.toString('utf-8')) };
    }

    if (
        contentType.startsWith('text/')
        || contentType.includes('application/xml')
        || contentType.includes('text/xml')
        || contentType.includes('application/javascript')
        || contentType.includes('application/x-www-form-urlencoded')
    ) {
        return { body: buf.toString('utf-8') };
    }

    return {
        body: buf.toString('base64'),
        encoding: 'base64',
    };
}

export function parseProxyUrl(raw: string): URL {
    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        throw new Err(400, null, 'Invalid proxy URL');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Err(400, null, 'Proxy only supports http and https URLs');
    }

    if (parsed.username || parsed.password) {
        throw new Err(400, null, 'Proxy URLs cannot include embedded credentials');
    }

    return parsed;
}

export async function proxyWhitelist(config: ConfigStateless): Promise<Map<string, Partial<ProxyLimits>>> {
    const raw = await config.models.Setting.typed('proxy::whitelist', []);

    const whitelist = new Map<string, Partial<ProxyLimits>>();

    for (const entry of raw.value) {
        const origin = String(entry.origin).trim();
        if (!origin) continue;

        whitelist.set(normalizeOrigin(origin), {
            responseBytes: entry.max_response_bytes,
            timeoutMs: entry.timeout_ms,
        });
    }

    return whitelist;
}

export function isTimeout(err: unknown): boolean {
    return err instanceof Error && (err.name === 'TimeoutError' || isTimeout(err.cause));
}

export async function resolveProxyTarget(config: ConfigStateless, raw: string): Promise<{
    url: URL;
    limits: ProxyLimits;
}> {
    const url = parseProxyUrl(raw);

    const enabled = await config.models.Setting.typed('proxy::enabled', false);
    if (!enabled.value) {
        throw new Err(403, null, 'Proxy is disabled');
    }

    const whitelist = await proxyWhitelist(config);

    if (!whitelist.size) {
        throw new Err(403, null, 'No proxy origins have been configured');
    }

    const entry = whitelist.get(url.origin);
    if (!entry) {
        throw new Err(403, null, `Proxy origin ${url.origin} is not allowed`);
    }

    const { safe, reason } = await isSafeUrl(url.href, { allow: [...whitelist.keys()] });
    if (!safe) throw new Err(403, null, `Blocked proxy URL: ${reason}`);

    const defaults = await config.models.Setting.typedMany({
        'proxy::max_response_bytes': FullConfigDefaults['proxy::max_response_bytes'] as number,
        'proxy::timeout_ms': FullConfigDefaults['proxy::timeout_ms'] as number,
    });

    return {
        url,
        limits: {
            responseBytes: entry.responseBytes ?? defaults['proxy::max_response_bytes'],
            timeoutMs: entry.timeoutMs ?? defaults['proxy::timeout_ms'],
        },
    };
}

const IMAGE_SIGNATURES: Array<{ mime: string; test: (buf: Buffer) => boolean }> = [
    { mime: 'image/png', test: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) },
    { mime: 'image/jpeg', test: b => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF },
    { mime: 'image/gif', test: b => b.subarray(0, 4).toString('latin1') === 'GIF8' },
    { mime: 'image/webp', test: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
    { mime: 'image/bmp', test: b => b[0] === 0x42 && b[1] === 0x4D },
    { mime: 'image/x-icon', test: b => b[0] === 0x00 && b[1] === 0x00 && b[2] === 0x01 && b[3] === 0x00 },
    { mime: 'image/tiff', test: b => ['II*\0', 'MM\0*'].includes(b.subarray(0, 4).toString('latin1')) },
];

// Exact matches only: SVG can carry script and a list such as
// "image/png, text/html" is rendered by browsers as its last entry
const DECLARED_IMAGE_TYPES = new Set([
    ...IMAGE_SIGNATURES.map(sig => sig.mime),
    'image/vnd.microsoft.icon',
    'image/avif',
    'image/heic',
    'image/heif',
    'image/jxl',
]);

export function sniffImageType(buf: Buffer): string | null {
    if (buf.byteLength < 12) return null;
    for (const sig of IMAGE_SIGNATURES) {
        if (sig.test(buf)) return sig.mime;
    }
    return null;
}

/**
 * Origins the image proxy may fetch even when they resolve to a private address
 *
 * Only an exact match against the plugin whitelist qualifies, and only while the
 * plugin proxy is enabled - a malformed whitelist never blocks public images
 */
async function imageProxyAllow(config: ConfigStateless, origin: string): Promise<string[]> {
    const enabled = await config.models.Setting.typed('proxy::enabled', false);
    if (!enabled.value) return [];

    try {
        const whitelist = await proxyWhitelist(config);
        return whitelist.has(origin) ? [origin] : [];
    } catch {
        return [];
    }
}

export async function fetchProxyImage(config: ConfigStateless, raw: string): Promise<{ contentType: string; body: Buffer }> {
    const parsed = parseProxyUrl(raw);

    const allow = await imageProxyAllow(config, parsed.origin);
    const { safe, reason } = await isSafeUrl(parsed.href, { allow });
    if (!safe) throw new Err(403, null, `Blocked proxy URL: ${reason}`);

    const upstream = await safeFetch(parsed, {
        method: 'GET',
        headers: { accept: 'image/*' },
        redirect: 'manual',
        timeout: Default.ProxyTimeoutMs,
        safeUrlAllow: allow,
    });

    if (!upstream.ok) {
        await upstream.body?.cancel().catch(() => undefined);
        throw new Err(502, null, `Proxy image upstream returned ${upstream.status}`);
    }

    const body = await readResponseBodyWithLimit(upstream, Default.ProxyImageBytes, 'Proxy image exceeds the 10MB limit');

    // Servers (S3 in particular) commonly mislabel images as octet-stream so
    // trust the bytes first and the declared type second
    const declared = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentType = sniffImageType(body)
        || (DECLARED_IMAGE_TYPES.has(declared) ? declared : null);

    if (!contentType) {
        throw new Err(400, null, 'Proxy image URL did not return an image');
    }

    return { contentType, body };
}
