import type { VideoLeaseProtocols } from '../../../types.ts';

export type PlaybackProtocol = 'webrtc' | 'hls';

export function protocolName(protocol: PlaybackProtocol): string {
    return protocol === 'webrtc' ? 'WebRTC' : 'HLS';
}

/**
 * Leases proxying an existing HTTP(S) source are HLS streams being re-served
 * by MediaMTX - keep HLS as their default. Everything else (RTSP/RTMP/SRT/etc)
 * is served over WebRTC with HLS as the fallback.
 */
export function isHlsSource(source?: string | null): boolean {
    return !!source && /^https?:/i.test(source);
}

/**
 * Ordered list of protocols to attempt for playback - the first entry is the
 * default and each subsequent entry is a fallback
 */
export function playbackOrder(
    protocols: VideoLeaseProtocols | undefined,
    hls = false,
    webrtcSupported = true,
): PlaybackProtocol[] {
    if (!protocols) return [];

    const preferred: PlaybackProtocol[] = hls
        ? ['hls', 'webrtc']
        : ['webrtc', 'hls'];

    return preferred.filter((protocol) => {
        if (!protocols[protocol]) return false;
        if (protocol === 'webrtc' && !webrtcSupported) return false;
        return true;
    });
}

/**
 * Split embedded basic-auth credentials out of a stream URL so they can be
 * sent via the Authorization header instead of being exposed in the URL
 */
export function splitCredentials(input: string): {
    url: string;
    username: string;
    password: string;
} {
    const url = new URL(input);

    let username = decodeURIComponent(url.username);
    let password = decodeURIComponent(url.password);
    url.username = '';
    url.password = '';

    // Unpopulated `{{username}}:{{password}}` templates carry no credentials
    if (/^\{\{.*\}\}$/.test(username)) {
        username = '';
        password = '';
    }

    return { url: url.toString(), username, password };
}

/**
 * MediaMTX serves WHEP at `<webrtc path url>/whep`
 */
export function whepUrl(webrtc: string): string {
    const url = new URL(webrtc);
    url.pathname = url.pathname.replace(/\/?$/, '/whep');
    return url.toString();
}

/**
 * MediaMTX accepts WHIP publishers at `<webrtc path url>/whip`
 */
export function whipUrl(webrtc: string): string {
    const url = new URL(webrtc);
    url.pathname = url.pathname.replace(/\/?$/, '/whip');
    return url.toString();
}

/**
 * Fill the `{{username}}`, `{{password}}` and `{{mode}}` placeholders of a
 * lease protocol URL as returned by the lease metadata route
 */
export function populateProtocolUrl(
    template: string,
    opts: {
        mode: 'read' | 'publish';
        username?: string | null;
        password?: string | null;
    },
): string {
    return template
        .replace('{{mode}}', opts.mode)
        .replace('{{username}}', encodeURIComponent(opts.username || ''))
        .replace('{{password}}', encodeURIComponent(opts.password || ''));
}

/**
 * URL advertised to other TAK clients for a lease, RTSP being the protocol
 * ATAK, WinTAK and iTAK all play natively
 */
export function shareUrl(
    protocols: VideoLeaseProtocols,
    credentials: { username?: string | null; password?: string | null },
): string | undefined {
    const protocol = protocols.rtsp || protocols.hls || protocols.webrtc;
    if (!protocol) return undefined;

    return populateProtocolUrl(protocol.url, { mode: 'read', ...credentials });
}

/**
 * URL of the page MediaMTX serves to watch a stream in a browser without a
 * CloudTAK account. Credentials are left out, the browser asks for those of a
 * secure lease. HLS sources are re-served without being a MediaMTX path, so
 * they have no such page
 */
export function browserUrl(protocols: VideoLeaseProtocols, hls = false): string | undefined {
    if (hls || !protocols.webrtc) return undefined;

    return splitCredentials(protocols.webrtc.url).url;
}
