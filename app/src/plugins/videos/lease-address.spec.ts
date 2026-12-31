import { describe, it, expect } from 'vitest';
import { addressParts, addressUrl, loginSeparable } from './lease-address.ts';

const path = '221b33e2-e917-4781-9767-818c4b85fd52';
const creds = { mode: 'read', username: 'read1', password: 'secret' };

describe('lease-address', () => {
    it('fills a userinfo login', () => {
        const template = `rtsps://{{username}}:{{password}}@video.example.com:8322/${path}`;

        expect(addressUrl(template, creds)).toBe(`rtsps://read1:secret@video.example.com:8322/${path}`);
        expect(addressParts(template, creds)).toEqual([
            { kind: 'scheme', text: 'rtsps://' },
            { kind: 'login', text: 'read1:secret@' },
            { kind: 'host', text: 'video.example.com' },
            { kind: 'port', text: ':8322' },
            { kind: 'path', text: `/${path}` },
        ]);
    });

    it('drops a userinfo login when asked', () => {
        const template = `https://{{username}}:{{password}}@video.example.com:9997/stream/${path}/index.m3u8`;

        expect(loginSeparable(template)).toBe(true);
        expect(addressUrl(template, { ...creds, login: false })).toBe(`https://video.example.com:9997/stream/${path}/index.m3u8`);
    });

    it('keeps a query login that cannot be supplied separately', () => {
        const template = `rtmps://video.example.com:1936/${path}?user={{username}}&pass={{password}}`;

        expect(loginSeparable(template)).toBe(false);
        expect(addressUrl(template, { ...creds, login: false })).toBe(`rtmps://video.example.com:1936/${path}?user=read1&pass=secret`);
        expect(addressParts(template, creds).at(-1)).toEqual({ kind: 'login', text: '?user=read1&pass=secret' });
    });

    it('fills the mode and login of an SRT streamid', () => {
        const template = `srt://video.example.com:8890?streamid={{mode}}:${path}:{{username}}:{{password}}`;

        expect(addressUrl(template, { ...creds, mode: 'publish' })).toBe(`srt://video.example.com:8890?streamid=publish:${path}:read1:secret`);
    });

    it('leaves an address without a login untouched', () => {
        const template = `rtsp://video.example.com:8554/${path}`;

        expect(addressUrl(template, { mode: 'read' })).toBe(template);
        expect(addressParts(template, { mode: 'read' }).map((part) => part.kind)).toEqual(['scheme', 'host', 'port', 'path']);
    });
});
