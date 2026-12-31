import { describe, it, expect } from 'vitest';
import {
    isHlsSource,
    playbackOrder,
    splitCredentials,
    whepUrl,
    whipUrl,
    populateProtocolUrl,
    populateProtocols,
    shareUrl,
    shareTarget,
    SHARE_DURATIONS
} from '../components/util/video/protocol.ts';

const protocols = {
    hls: { name: 'HLS', url: 'https://media.example.com:9997/stream/abc/index.m3u8' },
    webrtc: { name: 'WebRTC', url: 'https://media.example.com:8889/abc' },
    rtsp: { name: 'RTSP', url: 'rtsp://media.example.com:8554/abc' },
};

describe('isHlsSource', () => {
    it('detects http(s) proxy sources', () => {
        expect(isHlsSource('https://cam.example.com/live/index.m3u8')).toBe(true);
        expect(isHlsSource('http://cam.example.com/live/index.m3u8')).toBe(true);
    });

    it('is true for a source redacted to its protocol', () => {
        expect(isHlsSource('https:')).toBe(true);
        expect(isHlsSource('rtsp:')).toBe(false);
    });

    it('rejects non-http sources & missing values', () => {
        expect(isHlsSource('rtsp://cam.example.com/live')).toBe(false);
        expect(isHlsSource('srt://cam.example.com:8890?streamid=read:abc')).toBe(false);
        expect(isHlsSource('not a url')).toBe(false);
        expect(isHlsSource(null)).toBe(false);
        expect(isHlsSource(undefined)).toBe(false);
    });
});

describe('playbackOrder', () => {
    it('defaults to WebRTC with an HLS fallback for non-HLS sources', () => {
        expect(playbackOrder(protocols, false)).toEqual(['webrtc', 'hls']);
    });

    it('defaults to HLS with a WebRTC fallback for proxied HLS sources', () => {
        expect(playbackOrder(protocols, true)).toEqual(['hls', 'webrtc']);
    });

    it('omits protocols the media server does not offer', () => {
        expect(playbackOrder({ hls: protocols.hls }, false)).toEqual(['hls']);
        expect(playbackOrder({ webrtc: protocols.webrtc }, true)).toEqual(['webrtc']);
        expect(playbackOrder({ rtsp: protocols.rtsp }, false)).toEqual([]);
        expect(playbackOrder(undefined, false)).toEqual([]);
    });

    it('omits WebRTC when the browser does not support it', () => {
        expect(playbackOrder(protocols, false, false)).toEqual(['hls']);
    });
});

describe('splitCredentials', () => {
    it('extracts embedded credentials and strips them from the URL', () => {
        expect(splitCredentials('https://user:p%40ss@media.example.com:8889/abc')).toEqual({
            url: 'https://media.example.com:8889/abc',
            username: 'user',
            password: 'p@ss',
        });
    });

    it('ignores unpopulated credential templates', () => {
        const { url, username, password } = splitCredentials('https://{{username}}:{{password}}@media.example.com:8889/abc');
        expect(url).toBe('https://media.example.com:8889/abc');
        expect(username).toBe('');
        expect(password).toBe('');
    });

    it('returns empty credentials when none are present', () => {
        expect(splitCredentials('https://media.example.com:8889/abc')).toEqual({
            url: 'https://media.example.com:8889/abc',
            username: '',
            password: '',
        });
    });
});

describe('whepUrl', () => {
    it('appends the MediaMTX WHEP endpoint', () => {
        expect(whepUrl('https://media.example.com:8889/abc')).toBe('https://media.example.com:8889/abc/whep');
        expect(whepUrl('https://media.example.com:8889/abc/')).toBe('https://media.example.com:8889/abc/whep');
    });
});

describe('whipUrl', () => {
    it('appends the WHIP endpoint to the stream path', () => {
        expect(whipUrl('https://media.example.com:8889/abc')).toBe('https://media.example.com:8889/abc/whip');
        expect(whipUrl('https://media.example.com:8889/abc/')).toBe('https://media.example.com:8889/abc/whip');
    });
});

describe('populateProtocolUrl', () => {
    it('fills credential placeholders', () => {
        expect(populateProtocolUrl('https://{{username}}:{{password}}@media.example.com:8889/abc', {
            mode: 'publish',
            username: 'write',
            password: 'p@ss'
        })).toBe('https://write:p%40ss@media.example.com:8889/abc');
    });

    it('fills the SRT mode placeholder', () => {
        expect(populateProtocolUrl('srt://media.example.com:8890?streamid={{mode}}:abc:{{username}}:{{password}}', {
            mode: 'read',
            username: 'read',
            password: 'secret'
        })).toBe('srt://media.example.com:8890?streamid=read:abc:read:secret');
    });
});

describe('populateProtocols', () => {
    it('fills the read credentials of every protocol', () => {
        const populated = populateProtocols({
            hls: { name: 'HLS', url: 'https://{{username}}:{{password}}@media.example.com:9997/stream/abc/index.m3u8' },
            webrtc: { name: 'WebRTC', url: 'https://{{username}}:{{password}}@media.example.com:8889/abc' },
        }, { mode: 'read', username: 'read56', password: 'secret' });

        expect(splitCredentials(populated.webrtc!.url)).toEqual({
            url: 'https://media.example.com:8889/abc',
            username: 'read56',
            password: 'secret'
        });
        expect(populated.hls!.url).toBe('https://read56:secret@media.example.com:9997/stream/abc/index.m3u8');
    });

    it('leaves an unsecured lease untouched', () => {
        expect(populateProtocols(protocols, { mode: 'read', username: null, password: null })).toEqual(protocols);
    });
});

describe('shareUrl', () => {
    it('prefers RTSP with read credentials', () => {
        expect(shareUrl({
            ...protocols,
            rtsp: { name: 'RTSP', url: 'rtsp://{{username}}:{{password}}@media.example.com:8554/abc' }
        }, { username: 'read', password: 'secret' })).toBe('rtsp://read:secret@media.example.com:8554/abc');
    });

    it('falls back to HLS then WebRTC', () => {
        expect(shareUrl({ hls: protocols.hls, webrtc: protocols.webrtc }, {})).toBe(protocols.hls.url);
        expect(shareUrl({ webrtc: protocols.webrtc }, {})).toBe(protocols.webrtc.url);
        expect(shareUrl({}, {})).toBeUndefined();
    });
});

describe('shareTarget', () => {
    const webrtc = (login: string) => ({
        webrtc: { name: 'WebRTC', url: `https://${login}media.example.com:8889/abc` }
    });

    it('is the lease & read credentials of a secure lease', () => {
        expect(shareTarget(webrtc('read1:secret@'))).toEqual({ lease: 'abc', secure: true, username: 'read1', password: 'secret' });
    });

    it('leaves out credentials the user was not given', () => {
        expect(shareTarget(webrtc('{{username}}:{{password}}@'))).toEqual({ lease: 'abc', secure: true });
    });

    it('marks a lease that is not secure', () => {
        expect(shareTarget(webrtc(''))).toEqual({ lease: 'abc', secure: false });
    });

    it('is undefined for HLS sources & without WebRTC', () => {
        expect(shareTarget(webrtc('read1:secret@'), true)).toBeUndefined();
        expect(shareTarget({ hls: protocols.hls })).toBeUndefined();
    });

    it('never offers a link without an expiry', () => {
        expect(SHARE_DURATIONS.length).toBeGreaterThan(0);
        for (const { seconds } of SHARE_DURATIONS) {
            expect(seconds).toBeGreaterThan(0);
            expect(seconds).toBeLessThanOrEqual(60 * 60 * 24 * 7);
        }
    });
});
