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
 * Fill the placeholders of every protocol URL of a lease
 */
export function populateProtocols(
    protocols: VideoLeaseProtocols,
    opts: Parameters<typeof populateProtocolUrl>[1],
): VideoLeaseProtocols {
    const populated: Record<string, unknown> = {};

    for (const [key, protocol] of Object.entries(protocols)) {
        populated[key] = protocol ? { ...protocol, url: populateProtocolUrl(protocol.url, opts) } : protocol;
    }

    return populated as VideoLeaseProtocols;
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

/** Lifetimes offered for a share link - one is always chosen, a link cannot be unlimited */
export const SHARE_DURATIONS = [
    { label: '1 Hour', seconds: 60 * 60 },
    { label: '8 Hours', seconds: 60 * 60 * 8 },
    { label: '1 Day', seconds: 60 * 60 * 24 },
    { label: '7 Days', seconds: 60 * 60 * 24 * 7 },
];

export type ShareTarget = {
    lease: string;
    /** Only a secure lease can be shared */
    secure: boolean;
    username?: string;
    password?: string;
};

/**
 * What is needed to request a link to watch a stream in a browser without a
 * CloudTAK account, undefined if it has no WebRTC page to link to, which
 * includes HLS sources as they are re-served
 */
export function shareTarget(protocols: VideoLeaseProtocols, hls = false): ShareTarget | undefined {
    if (hls || !protocols.webrtc) return undefined;

    const url = new URL(protocols.webrtc.url);
    const lease = url.pathname.split('/').find((part) => part !== '');
    if (!lease) return undefined;

    const secure = url.username !== '';
    const { username, password } = splitCredentials(protocols.webrtc.url);

    return username ? { lease, secure, username, password } : { lease, secure };
}
