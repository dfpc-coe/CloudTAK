import { stdurl, bearer, getRuntimeToken } from '../../../std.ts';

/**
 * Rewrite a remote image URL to load through the CloudTAK image proxy so it
 * is permitted by the Content-Security-Policy - same-origin URLs pass through
 *
 * The result carries no token - request it with fetchImage
 */
export function proxyImageUrl(src: string): string | null {
    let url: URL;
    try {
        url = new URL(src);
    } catch {
        return null;
    }

    if (!['http:', 'https:'].includes(url.protocol)) return null;
    if (url.origin === stdurl('/').origin) return url.href;

    const proxied = stdurl('/api/proxy/image');
    proxied.searchParams.set('url', url.href);

    return proxied.href;
}

/**
 * Request an image of the CloudTAK API with the session token in a header
 */
export async function fetchImage(src: string | URL): Promise<Blob> {
    const url = stdurl(src);
    if (url.origin !== stdurl('/').origin) throw new Error('Image is not served by CloudTAK');

    const res = await fetch(url, {
        headers: bearer(await getRuntimeToken())
    });

    if (!res.ok) throw new Error(`Image request failed: ${res.status}`);

    return await res.blob();
}

function dataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read image'));
        reader.readAsDataURL(blob);
    });
}

const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|avif|bmp|svg)$/i;

/**
 * Whether a CoT link points at an image, by declared mime type or URL extension
 */
export function isImageLink(link: { url?: string; mime?: string }): boolean {
    if (link.mime && link.mime.toLowerCase().startsWith('image/')) return true;
    if (!link.url) return false;

    try {
        return IMAGE_EXTENSIONS.test(new URL(link.url).pathname);
    } catch {
        return false;
    }
}

/**
 * Inline the remote <img> sources of an HTML fragment as data URLs, loaded through the image proxy
 *
 * An image that can't be loaded loses its source
 */
export async function inlineHtmlImages(html: string): Promise<string> {
    if (!/<img\b/i.test(html)) return html;

    // A template preserves head-only elements (style, meta, title) that a
    // full document parse would move out of the body
    const template = document.createElement('template');
    template.innerHTML = html;

    await Promise.all(Array.from(template.content.querySelectorAll('img[src]')).map(async (img) => {
        const proxied = proxyImageUrl(img.getAttribute('src') || '');
        if (!proxied || !new URL(proxied).pathname.endsWith('/api/proxy/image')) return;

        try {
            img.setAttribute('src', await dataUrl(await fetchImage(proxied)));
        } catch {
            img.removeAttribute('src');
        }
    }));

    return template.innerHTML;
}

/**
 * Extract the value of an HTML description (`{"@type":"html","value":...}`) from feature properties
 */
export function featureHtmlDescription(properties: Record<string, unknown> | null | undefined): string | null {
    const raw = properties?.description;
    if (typeof raw !== 'string' || !raw) return null;

    try {
        const desc = JSON.parse(raw);
        if (desc['@type'] === 'html' && typeof desc.value === 'string' && desc.value) {
            return desc.value;
        }
    } catch {
        return null;
    }

    return null;
}
