import type { VideoLeaseProtocols } from '../../types.ts';

export type ProtocolKey = keyof VideoLeaseProtocols;

export type ProtocolFamily = {
    id: string
    label: string
    hint: string
    secure?: ProtocolKey
    plain?: ProtocolKey
    publish: boolean
};

export const ProtocolFamilies: ProtocolFamily[] = [
    { id: 'rtsp', label: 'RTSP', hint: 'Most drones and players', secure: 'rtsps', plain: 'rtsp', publish: true },
    { id: 'rtmp', label: 'RTMP', hint: 'DJI controllers, OBS', secure: 'rtmps', plain: 'rtmp', publish: true },
    { id: 'srt', label: 'SRT', hint: 'Hardware encoders', plain: 'srt', publish: true },
    { id: 'hls', label: 'HLS', hint: 'Any web browser', plain: 'hls', publish: false },
    { id: 'webrtc', label: 'WebRTC', hint: 'Lowest delay', plain: 'webrtc', publish: true },
];

export type AddressPartKind = 'scheme' | 'login' | 'host' | 'port' | 'path';

export type AddressPart = {
    kind: AddressPartKind
    text: string
};

export type AddressOptions = {
    mode: string
    username?: string | null
    password?: string | null
    login?: boolean
};

const USERINFO = '{{username}}:{{password}}@';
const LOGIN = /(\{\{username\}\}:\{\{password\}\}@|\?user=\{\{username\}\}&pass=\{\{password\}\}|:\{\{username\}\}:\{\{password\}\})/;

// Only a login carried as URL userinfo can be handed to a client separately from the address
export function loginSeparable(template: string): boolean {
    return template.includes(USERINFO);
}

export function addressParts(template: string, opts: AddressOptions): AddressPart[] {
    const parts: AddressPart[] = [];
    const login = opts.login !== false || !loginSeparable(template);
    let authority = false;

    const chunks = template.replace('{{mode}}', opts.mode).split(LOGIN);

    for (let i = 0; i < chunks.length; i++) {
        let rest = chunks[i];

        if (i % 2 === 1) {
            if (login) {
                parts.push({
                    kind: 'login',
                    text: rest
                        .replace('{{username}}', opts.username || '')
                        .replace('{{password}}', opts.password || '')
                });
            }

            continue;
        }

        const scheme = rest.match(/^[a-z][a-z0-9+.-]*:\/\//i);
        if (scheme) {
            parts.push({ kind: 'scheme', text: scheme[0] });
            rest = rest.slice(scheme[0].length);
        }

        if (!authority && rest) {
            const host = rest.match(/^([^:/?#]+)(:\d+)?/);
            if (host) {
                parts.push({ kind: 'host', text: host[1] });
                if (host[2]) parts.push({ kind: 'port', text: host[2] });
                rest = rest.slice(host[0].length);
                authority = true;
            }
        }

        if (rest) parts.push({ kind: 'path', text: rest });
    }

    return parts;
}

export function addressUrl(template: string, opts: AddressOptions): string {
    return addressParts(template, opts).map((part) => part.text).join('');
}
