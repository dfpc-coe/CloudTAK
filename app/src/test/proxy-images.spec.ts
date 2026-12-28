import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { inlineHtmlImages, fetchImage, proxyImageUrl, isImageLink, featureHtmlDescription } from '../components/CloudTAK/util/proxyImages.ts';
import * as std from '../std.ts';
import { stdurl } from '../std.ts';

function imgs(html: string) {
    const template = document.createElement('template');
    template.innerHTML = html;
    return Array.from(template.content.querySelectorAll('img'));
}

describe('inlineHtmlImages', () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

    function mockFetch(status = 200) {
        return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
            const res = new Response(null, { status: status === 200 ? 204 : status });
            Object.defineProperty(res, 'ok', { value: status === 200 });
            res.blob = async () => new Blob([PNG], { type: 'image/png' });
            return res;
        });
    }

    beforeEach(() => {
        vi.spyOn(std, 'getRuntimeToken').mockResolvedValue('abc123');
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('inlines remote images, sending the token in a header and never in the address', async () => {
        const fetch = mockFetch();
        const html = '<p>AQI</p><img src="https://files.airnowtech.org/airnow/today/aqi.png" alt="AQI">';
        const out = await inlineHtmlImages(html);

        const [img] = imgs(out);
        expect(img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
        expect(img.getAttribute('alt')).toBe('AQI');
        expect(out.startsWith('<p>AQI</p>')).toBe(true);
        expect(out).not.toContain('abc123');

        const [url, init] = fetch.mock.calls[0];
        expect(new URL(String(url)).pathname).toBe('/api/proxy/image');
        expect(new URL(String(url)).searchParams.get('url')).toBe('https://files.airnowtech.org/airnow/today/aqi.png');
        expect(new URL(String(url)).searchParams.has('token')).toBe(false);
        expect(init?.headers).toEqual({ Authorization: 'Bearer abc123' });
    });

    it('removes the source of an image that fails to load', async () => {
        mockFetch(502);
        const out = await inlineHtmlImages('<img src="http://example.com/a.png" alt="a">');
        expect(imgs(out)[0].hasAttribute('src')).toBe(false);
    });

    it('leaves relative, data and same-origin sources alone', async () => {
        const fetch = mockFetch();
        const same = `${stdurl('/').origin}/api/attachment/abc`;
        const html = `<img src="/icons/a.png"><img src="data:image/png;base64,AAAA"><img src="${same}">`;
        const out = await inlineHtmlImages(html);

        expect(imgs(out).map(i => i.getAttribute('src'))).toEqual(['/icons/a.png', 'data:image/png;base64,AAAA', same]);
        expect(fetch).not.toHaveBeenCalled();
    });

    it('returns html without images unchanged', async () => {
        const html = '<style>.x{color:red}</style><b>hello</b> &amp; world';
        expect(await inlineHtmlImages(html)).toBe(html);
    });
});

describe('fetchImage', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('refuses an address that is not served by CloudTAK', async () => {
        const fetch = vi.spyOn(globalThis, 'fetch');
        await expect(fetchImage('https://example.com/a.png')).rejects.toThrow('not served by CloudTAK');
        expect(fetch).not.toHaveBeenCalled();
    });
});

describe('featureHtmlDescription', () => {
    it('returns the raw value of an html typed description', () => {
        const value = '<img src="https://files.airnowtech.org/a.png">';
        const description = JSON.stringify({ '@type': 'html', value });
        expect(featureHtmlDescription({ description })).toBe(value);
    });

    it('returns null for plain or non-html descriptions', () => {
        expect(featureHtmlDescription({ description: 'just text' })).toBeNull();
        expect(featureHtmlDescription({ description: JSON.stringify({ '@type': 'text', value: 'x' }) })).toBeNull();
        expect(featureHtmlDescription({ description: JSON.stringify({ '@type': 'html', value: 5 }) })).toBeNull();
        expect(featureHtmlDescription({ description: 'null' })).toBeNull();
        expect(featureHtmlDescription({})).toBeNull();
        expect(featureHtmlDescription(null)).toBeNull();
    });
});

describe('proxyImageUrl', () => {
    it('proxies remote http(s) URLs without a token', () => {
        const src = new URL(proxyImageUrl('https://example.com/a.png')!);
        expect(src.pathname).toBe('/api/proxy/image');
        expect(src.searchParams.get('url')).toBe('https://example.com/a.png');
        expect(src.searchParams.has('token')).toBe(false);
    });

    it('passes same-origin URLs through untouched', () => {
        const same = stdurl('/api/attachment/abc').href;
        expect(proxyImageUrl(same)).toBe(same);
    });

    it('returns null for non-http and relative sources', () => {
        expect(proxyImageUrl('data:image/png;base64,AAAA')).toBeNull();
        expect(proxyImageUrl('/relative.png')).toBeNull();
    });
});

describe('isImageLink', () => {
    it('uses the mime type when present', () => {
        expect(isImageLink({ mime: 'image/jpeg', url: 'https://example.com/x' })).toBe(true);
        expect(isImageLink({ mime: 'text/html', url: 'https://example.com/x.jpg' })).toBe(true);
        expect(isImageLink({ mime: 'text/html', url: 'https://example.com/x' })).toBe(false);
    });

    it('falls back to the URL extension', () => {
        expect(isImageLink({ url: 'https://example.com/x.webp?w=1' })).toBe(true);
        expect(isImageLink({ url: 'https://example.com/x.pdf' })).toBe(false);
        expect(isImageLink({ url: 'not a url' })).toBe(false);
        expect(isImageLink({})).toBe(false);
    });
});
