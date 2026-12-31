import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import Err from '@openaddresses/batch-error';
import jwt from 'jsonwebtoken';
import Config from '../../../common/config.js';
import { eq, sql } from 'drizzle-orm';
import { AuthResourceAccess } from '../../../common/auth.js';
import { Type, Static } from '@sinclair/typebox';
import { VideoLease } from '../../../common/schema.js';
import { VideoLeaseResponse } from '../../../common/types.js';
import { VideoLease_SourceType } from '../../../common/enums.js';
import { fetch, isSafeUrl } from '@tak-ps/node-safeurl';
import TAKServerControl from '../../../common/control/takserver.js';
import { userChannelList, connectionChannelList, ensureWriteChannelNames, readableNames, writableNames } from '../../../common/control/tak-channels.js';
import type { Channel } from '../../../common/control/tak-channels.js';
import { segment } from '@tak-ps/node-tak/lib/utils/segment';

export enum ProtocolPopulation {
    TEMPLATE,
    WRITE,
    READ,
}

export enum Protocol {
    RTSP = 'rtsp',
    RTML = 'rtmp',
    HLS = 'hls',
    WEBRTC = 'webrtc',
    SRT = 'srt',
}

export enum Action {
    PUBLISH = 'publish',
    READ = 'read',
    PLAYBACK = 'playback',
    API = 'api',
    METRICS = 'metrics',
    PPROF = 'pprof',
}

const ProxyProtocols = ['http:', 'https:', 'rtsp:', 'rtsps:', 'rtmp:', 'rtmps:', 'srt:'];

export const StreamProtocol = Type.Object({
    name: Type.String(),
    url: Type.String(),
    encrypted: Type.Optional(Type.Boolean({
        description: 'The traffic of this protocol is encrypted',
    })),
});

export const Protocols = Type.Object({
    rtmps: Type.Optional(StreamProtocol),
    rtmp: Type.Optional(StreamProtocol),
    rtsps: Type.Optional(StreamProtocol),
    rtsp: Type.Optional(StreamProtocol),
    webrtc: Type.Optional(StreamProtocol),
    hls: Type.Optional(StreamProtocol),
    srt: Type.Optional(StreamProtocol),
});

export const VideoConfig = Type.Object({
    api: Type.Boolean(),
    apiAddress: Type.String(),

    metrics: Type.Boolean(),
    metricsAddress: Type.String(),

    pprof: Type.Boolean(),
    pprofAddress: Type.String(),

    playback: Type.Boolean(),
    playbackAddress: Type.String(),

    rtsp: Type.Boolean(),
    rtspAddress: Type.String(),
    rtspsAddress: Type.String(),
    rtspEncryption: Type.Optional(Type.String()),
    rtspAuthMethods: Type.Array(Type.String()),

    rtmp: Type.Boolean(),
    rtmpAddress: Type.String(),
    rtmpsAddress: Type.String(),
    rtmpEncryption: Type.Optional(Type.String()),

    hls: Type.Boolean(),
    hlsAddress: Type.String(),

    webrtc: Type.Boolean(),
    webrtcAddress: Type.String(),

    srt: Type.Boolean(),
    srtAddress: Type.String(),
});

export const PathConfig = Type.Object({
    name: Type.String(),
    source: Type.String(),
    record: Type.Boolean(),
});

export const PathListItem = Type.Object({
    name: Type.String(),
    confName: Type.String(),

    source: Type.Union([
        Type.Object({
            id: Type.String(),
            type: Type.String(),
        }),
        Type.Null(),
    ]),

    ready: Type.Boolean(),
    readyTime: Type.Union([Type.Null(), Type.String()]),
    tracks: Type.Array(Type.String()),
    bytesReceived: Type.Integer(),
    bytesSent: Type.Integer(),
    readers: Type.Array(Type.Object({
        type: Type.String(),
        id: Type.String(),
    })),
});

export const Recording = Type.Object({
    name: Type.String(),
    segmenets: Type.Array(Type.Object({
        start: Type.String(),
    })),
});

export const PathsList = Type.Object({
    pageCount: Type.Integer(),
    itemCount: Type.Integer(),
    items: Type.Array(PathListItem),
});

export const Configuration = Type.Object({
    configured: Type.Boolean(),
    url: Type.Optional(Type.String()),
    external: Type.Optional(Type.String()),
    config: Type.Optional(VideoConfig),
    paths: Type.Optional(Type.Array(PathListItem)),
});

export default class VideoServiceControl {
    config: Config;

    constructor(config: Config) {
        this.config = config;
    }

    async url(): Promise<URL | null> {
        try {
            const url = await this.config.models.Setting.from('media::url');
            if (!url.value) return null;
            return new URL(url.value);
        } catch (err) {
            if (err instanceof Error && err.message.includes('Not Found')) {
                return null;
            } else {
                throw new Err(500, err instanceof Error ? err : new Error(String(err)), 'Media Service Configuration Error');
            }
        }
    }

    async settings(): Promise<{
        configured: boolean;
        url?: string;
        token?: string;
    }> {
        let video;

        try {
            const kv = await this.config.models.Setting.from('media::url');
            if (kv.value && typeof kv.value === 'string' && new URL(kv.value)) {
                video = kv.value;
            } else {
                throw new Err(400, null, 'Media Service URL is not configured');
            }
        } catch (err) {
            if (err instanceof Error && err.message.includes('Not Found')) {
                return {
                    configured: false,
                };
            } else if (err instanceof Err) {
                throw err;
            } else {
                throw new Err(500, err instanceof Error ? err : new Error(String(err)), 'Media Service Configuration Error');
            }
        }

        return {
            configured: true,
            url: video,
            token: jwt.sign({
                internal: true,
                access: AuthResourceAccess.MEDIA,
            }, this.config.SigningSecret),
        };
    }

    headers(token?: string): Headers {
        const headers = new Headers();
        if (token) {
            headers.append('Authorization', `Bearer ${token}`);
        }

        return headers;
    }

    async configuration(): Promise<Static<typeof Configuration>> {
        const video = await this.settings();

        if (!video.configured) return video;

        const headers = this.headers(video.token);

        const url = new URL('/v3/config/global/get', video.url);
        url.port = '9997';

        const res = await fetch(url, {
            headers: Object.fromEntries(headers.entries()),
            safeUrlAllow: [new URL(video.url!).hostname],
        });
        if (!res.ok) throw new Err(500, null, await res.text());
        const body = await res.typed(VideoConfig);

        const paths = await this.paths();

        // Special case for supporting internal Docker Compose network
        let external = video.url;
        if (video.url && new URL(video.url).hostname === 'media') {
            external = 'http://localhost';
        }

        return {
            configured: video.configured,
            url: video.url,
            external,
            config: body,
            paths,
        };
    }

    /**
     * List all Paths currently known to the Media Server
     */
    async paths(): Promise<Static<typeof PathListItem>[]> {
        const video = await this.settings();
        if (!video.configured) return [];

        const headers = this.headers(video.token);

        // TODO support paging
        const url = new URL('/path', video.url);
        url.port = '9997';

        const res = await fetch(url, {
            headers: Object.fromEntries(headers.entries()),
            safeUrlAllow: [new URL(video.url!).hostname],
        });
        if (!res.ok) throw new Err(500, null, await res.text());

        return (await res.typed(PathsList)).items;
    }

    async protocols(
        lease: Static<typeof VideoLeaseResponse>,
        populated = ProtocolPopulation.TEMPLATE,
    ): Promise<Static<typeof Protocols>> {
        const protocols: Static<typeof Protocols> = {};
        const c = await this.configuration();

        if (!c.configured || !c.external) return protocols;

        const external = c.external;

        // Format: rtsp://localhost:8554/mystream, rtsps://localhost:8322/mystream
        const rtsp = (scheme: 'rtsp' | 'rtsps', address: string, name: string): Static<typeof StreamProtocol> => {
            const url = new URL(`/${lease.path}`, external.replace(/^http(s)?:/, `${scheme}:`));
            url.port = address.slice(address.lastIndexOf(':') + 1);

            const encrypted = scheme === 'rtsps';

            if (lease.read_user && lease.stream_user) {
                if (populated === ProtocolPopulation.READ && lease.read_user && lease.read_pass) {
                    url.username = lease.read_user;
                    url.password = lease.read_pass;

                    return { name, url: String(url), encrypted };
                } else if (populated === ProtocolPopulation.WRITE && lease.stream_user && lease.stream_pass) {
                    url.username = lease.stream_user;
                    url.password = lease.stream_pass;

                    return { name, url: String(url), encrypted };
                } else {
                    const rtspurl = new URL(String(url));
                    rtspurl.username = 'username';
                    rtspurl.password = 'password';

                    return {
                        name,
                        url: String(rtspurl).replace(/username:password/, '{{username}}:{{password}}'),
                        encrypted,
                    };
                }
            }

            return { name, url: String(url), encrypted };
        };

        // Format: rtmp://localhost/mystream, rtmps://localhost:1936/mystream
        const rtmp = (scheme: 'rtmp' | 'rtmps', address: string, name: string): Static<typeof StreamProtocol> => {
            const url = new URL(`/${lease.path}`, external.replace(/^http(s)?:/, `${scheme}:`));
            url.port = address.slice(address.lastIndexOf(':') + 1);

            const protocol: Static<typeof StreamProtocol> = {
                name,
                url: String(url),
                encrypted: scheme === 'rtmps',
            };

            if (lease.stream_user && lease.read_user) {
                if (populated === ProtocolPopulation.TEMPLATE) {
                    protocol.url = `${protocol.url}?user={{username}}&pass={{password}}`;
                } else if (populated === ProtocolPopulation.READ) {
                    protocol.url = `${protocol.url}?user=${lease.read_user}&pass=${lease.read_pass}`;
                } else if (populated === ProtocolPopulation.WRITE) {
                    protocol.url = `${protocol.url}?user=${lease.stream_user}&pass=${lease.stream_pass}`;
                }
            }

            return protocol;
        };

        // MediaMTX listens with TLS when encryption is `optional` or `strict`, and `strict` closes the plain port
        if (c.config && c.config.rtsp) {
            const encryption = c.config.rtspEncryption || 'no';

            if (encryption !== 'no') {
                protocols.rtsps = rtsp('rtsps', c.config.rtspsAddress, 'Real-Time Streaming Protocol Secure (RTSPS)');
            }

            if (encryption !== 'strict') {
                protocols.rtsp = rtsp('rtsp', c.config.rtspAddress, 'Real-Time Streaming Protocol (RTSP)');
            }
        }

        if (c.config && c.config.rtmp) {
            const encryption = c.config.rtmpEncryption || 'no';

            if (encryption !== 'no') {
                protocols.rtmps = rtmp('rtmps', c.config.rtmpsAddress, 'Real-Time Messaging Protocol Secure (RTMPS)');
            }

            if (encryption !== 'strict') {
                protocols.rtmp = rtmp('rtmp', c.config.rtmpAddress, 'Real-Time Messaging Protocol (RTMP)');
            }
        }

        if (c.config && c.config.srt) {
            // Format: srt://localhost:8890?streamid=publish:mystream
            const url = new URL(c.external.replace(/^http(s)?:/, 'srt:'));
            url.port = c.config.srtAddress.replace(':', '');

            // MediaMTX streamid format: <read|publish>:<path>[:<user>:<pass>]
            let streamid: string;
            if (populated === ProtocolPopulation.READ) {
                streamid = `read:${lease.path}`;
            } else if (populated === ProtocolPopulation.WRITE) {
                streamid = `publish:${lease.path}`;
            } else {
                streamid = `{{mode}}:${lease.path}`;
            }

            if (lease.stream_user && lease.read_user) {
                if (populated === ProtocolPopulation.READ) {
                    streamid += `:${lease.read_user}:${lease.read_pass}`;
                } else if (populated === ProtocolPopulation.WRITE) {
                    streamid += `:${lease.stream_user}:${lease.stream_pass}`;
                } else {
                    streamid += ':{{username}}:{{password}}';
                }
            }

            protocols.srt = {
                name: 'Secure Reliable Transport (SRT)',
                url: String(url) + `?streamid=${streamid}`,
                encrypted: false,
            };
        }

        if (c.config && c.config.hls) {
            // Format: http://localhost:9997/mystream/index.m3u8 - Proxied
            const url = new URL(`/stream/${lease.path}/index.m3u8`, c.external);
            url.port = '9997';

            if (lease.stream_user && lease.read_user) {
                if (populated === ProtocolPopulation.READ && lease.read_user && lease.read_pass) {
                    const hlsurl = new URL(String(url));
                    hlsurl.username = lease.read_user;
                    hlsurl.password = lease.read_pass;

                    protocols.hls = {
                        name: 'HTTP Live Streaming (HLS)',
                        url: String(hlsurl),
                    };
                } else if (populated === ProtocolPopulation.WRITE && lease.stream_user && lease.stream_pass) {
                    const hlsurl = new URL(String(url));
                    hlsurl.username = lease.stream_user;
                    hlsurl.password = lease.stream_pass;

                    protocols.hls = {
                        name: 'HTTP Live Streaming (HLS)',
                        url: String(hlsurl),
                    };
                } else {
                    const hlsurl = new URL(String(url));
                    hlsurl.username = 'username';
                    hlsurl.password = 'password';

                    protocols.hls = {
                        name: 'HTTP Live Streaming (HLS)',
                        url: String(hlsurl).replace(/username:password/, '{{username}}:{{password}}'),
                    };
                }
            } else {
                protocols.hls = {
                    name: 'HTTP Live Streaming (HLS)',
                    url: String(url),
                };
            }
        }

        if (c.config && c.config.webrtc) {
            // Format: http://localhost:8889/mystream
            const url = new URL(`/${lease.path}`, c.external);
            url.port = c.config.webrtcAddress.replace(':', '');

            if (lease.stream_user && lease.read_user) {
                if (populated === ProtocolPopulation.READ && lease.read_user && lease.read_pass) {
                    url.username = lease.read_user;
                    url.password = lease.read_pass;

                    protocols.webrtc = {
                        name: 'Web Real-Time Communication (WebRTC)',
                        url: String(url),
                    };
                } else if (populated === ProtocolPopulation.WRITE && lease.stream_user && lease.stream_pass) {
                    url.username = lease.stream_user;
                    url.password = lease.stream_pass;

                    protocols.webrtc = {
                        name: 'Web Real-Time Communication (WebRTC)',
                        url: String(url),
                    };
                } else {
                    url.username = 'username';
                    url.password = 'password';

                    protocols.webrtc = {
                        name: 'Web Real-Time Communication (WebRTC)',
                        url: String(url).replace(/username:password/, '{{username}}:{{password}}'),
                    };
                }
            } else {
                protocols.webrtc = {
                    name: 'Web Real-Time Communication (WebRTC)',
                    url: String(url),
                };
            }
        }

        // HLS and the WebRTC signalling go through the media URL, and WebRTC media is always encrypted
        const secure = new URL(external).protocol === 'https:';
        if (protocols.hls) protocols.hls.encrypted = secure;
        if (protocols.webrtc) protocols.webrtc.encrypted = secure;

        return protocols;
    }

    /**
     * Feed URL pushed to the TAK Server Video Manager - SRT is preferred
     * for low latency with HLS as the fallback
     */
    feedUrl(protocols: Static<typeof Protocols>): string {
        const feed = protocols.srt || protocols.hls;
        if (!feed) throw new Err(400, null, 'Media Server must support SRT or HLS to publish a video stream');
        return feed.url;
    }

    async updateSecure(
        lease: Static<typeof VideoLeaseResponse>,
        secure: boolean,
        rotate?: boolean,
    ): Promise<void> {
        const video = await this.settings();

        if (!video.configured) return;

        if (secure && (!lease.stream_user || !lease.stream_pass || !lease.read_user || !lease.read_pass)) {
            await this.config.models.VideoLease.commit(lease.id, {
                stream_user: `write${lease.id}`,
                stream_pass: randomBytes(12).toString('hex'),
                read_user: `read${lease.id}`,
                read_pass: randomBytes(12).toString('hex'),
            });
        } else if (secure && rotate) {
            await this.config.models.VideoLease.commit(lease.id, {
                read_user: `read${lease.id}`,
                read_pass: randomBytes(12).toString('hex'),
            });
        } else if (!secure && (lease.stream_user || lease.stream_pass || lease.read_user || lease.read_pass)) {
            await this.config.models.VideoLease.commit(lease.id, {
                stream_user: null,
                stream_pass: null,
                read_user: null,
                read_pass: null,
            });
        }
    }

    async generate(opts: {
        name: string;
        ephemeral: boolean;
        expiration: string | null;
        source_id: string | null | undefined;
        source_type?: VideoLease_SourceType;
        source_model?: string;
        path: string;
        username?: string;
        connection?: number;
        layer?: number;
        recording: boolean;
        publish: boolean;
        secure: boolean;
        share: boolean;
        channel?: string | null;
        proxy?: string | null;
        admin?: boolean;
    }): Promise<Static<typeof VideoLeaseResponse>> {
        const video = await this.settings();
        if (!video.configured) throw new Err(400, null, 'Media Integration is not configured');

        const headers = this.headers(video.token);

        if (opts.username && opts.connection) {
            throw new Err(400, null, 'Either username or connection must be set but not both');
        } else if (opts.share && !opts.channel) {
            throw new Err(400, null, 'Channel must be set when share is true');
        } else if (opts.publish && !opts.channel) {
            throw new Err(400, null, 'Channel must be set when publish is true');
        }

        if (opts.channel) await this.ensureWrite(opts.channel, opts);

        let hls = false;
        if (opts.proxy) {
            const { proxy, allow } = await this.ensureProxy(opts.proxy, video.url!);
            hls = ['http:', 'https:'].includes(proxy.protocol);

            if (hls) {
                let res;
                try {
                    res = await fetch(proxy, { safeUrlAllow: allow });
                } catch (err) {
                    throw new Err(500, err instanceof Error ? err : new Error(String(err)), 'Failed to generate proxy stream');
                }

                if (res.status === 404) {
                    throw new Err(400, null, 'External Video Server reports Video Stream not found');
                } else if (!res.ok) {
                    throw new Err(res.status, null, `External Video Server failed stream video - HTTP Error ${res.status}, ${await res.text()}`);
                }
            }
        }

        let lease = await this.config.models.VideoLease.generate({
            name: opts.name,
            expiration: opts.expiration,
            ephemeral: opts.ephemeral,
            path: opts.path,
            recording: opts.recording,
            publish: opts.publish,
            source_id: opts.source_id,
            source_type: opts.source_type,
            source_model: opts.source_model,
            username: opts.username,
            connection: opts.connection,
            layer: opts.layer,
            share: opts.share,
            channel: opts.channel,
            proxy: opts.proxy,
        });

        await this.updateSecure(lease, opts.secure);
        lease = await this.config.models.VideoLease.from(lease.id);

        const url = new URL(`/path`, video.url);
        url.port = '9997';

        headers.append('Content-Type', 'application/json');

        if (lease.publish) {
            const api = await new TAKServerControl(this.config).asServer();

            try {
                await api.Video.create({
                    uuid: lease.path,
                    active: true,
                    alias: lease.name,
                    groups: [lease.channel!],
                    feeds: [{
                        uuid: lease.path,
                        active: true,
                        alias: lease.name,
                        url: this.feedUrl(await this.protocols(lease, ProtocolPopulation.READ)),
                    }],
                });
            } catch (err) {
                console.error(err);
            }
        }

        if (!hls) {
            const res = await fetch(url, {
                method: 'POST',
                headers: Object.fromEntries(headers.entries()),
                safeUrlAllow: [new URL(video.url!).hostname],
                body: JSON.stringify({
                    name: lease.path,
                    source: lease.proxy || undefined,
                    record: lease.recording,
                }),
            });

            if (!res.ok) throw new Err(500, null, await res.text());
        }

        return lease;
    }

    /** Longest a share link can remain valid, in seconds */
    static ShareMax = 60 * 60 * 24 * 7;

    /**
     * Expiration of a requested lease - null when permanent, undefined when no duration is given.
     * Only Administrators may request more than 24 hours or a permanent lease
     */
    static expiration(req: { duration?: number; permanent?: boolean }, admin: boolean): string | null | undefined {
        if (!admin && req.duration && req.duration > 60 * 60 * 24) {
            throw new Err(400, null, 'Only Administrators can request a lease > 24 hours');
        } else if (!admin && req.permanent) {
            throw new Err(400, null, 'Only Administrators can request permanent leases');
        }

        if (req.permanent) return null;
        if (req.duration === undefined) return undefined;

        return new Date(Date.now() + req.duration * 1000).toISOString();
    }

    /**
     * Internal addresses a proxy source is permitted to use
     */
    async proxyAllow(media?: string): Promise<string[]> {
        if (!media) media = (await this.url())?.href;

        return [
            ...(media ? [new URL(media).hostname] : []),
            ...(await this.config.models.Setting.typed('media::proxy::allow', [])).value,
        ];
    }

    /**
     * The media server pulls a proxy source itself, so it has to be a supported
     * stream URL that does not resolve to an internal address
     */
    async ensureProxy(source: string, media: string): Promise<{ proxy: URL; allow: string[] }> {
        const allow = await this.proxyAllow(media);

        let proxy: URL;
        try {
            proxy = new URL(source);
        } catch {
            throw new Err(400, null, 'Invalid Video Stream URL');
        }

        if (!ProxyProtocols.includes(proxy.protocol)) {
            throw new Err(400, null, `Unsupported Video Stream Protocol: ${proxy.protocol}`);
        } else if (!source.startsWith(proxy.protocol)) {
            throw new Err(400, null, 'Video Stream URL must start with a lowercase protocol');
        }

        if (!this.config.nosafeurl) {
            // isSafeUrl only accepts http(s), so stream protocols are host-checked as http
            const { safe, reason } = await isSafeUrl(
                ['http:', 'https:'].includes(proxy.protocol) ? source : `http://${proxy.host}`,
                { allow },
            );
            if (!safe) throw new Err(400, null, `Blocked URL: ${reason}`);
        }

        return { proxy, allow };
    }

    /**
     * The channel of a lease must be one its requester can send to - System
     * Admins may assign any channel
     */
    async ensureWrite(channel: string, opts: { username?: string; connection?: number; admin?: boolean }): Promise<void> {
        if (opts.admin) return;

        if (opts.connection) {
            const connection = await this.config.models.Connection.from(opts.connection);
            ensureWriteChannelNames(await connectionChannelList(this.config, connection), [channel], 'the Connection is');
        } else if (opts.username) {
            ensureWriteChannelNames(await userChannelList(this.config, opts.username), [channel], 'you are');
        }
    }

    /**
     * Fetches a lease and performs permission checks based on the provided options
     *
     * @param leaseid Integer Lease ID or String Lease Path
     *
     * @param opts Options containing connection, username,
     * @param opts.connection Connection ID if accessing via Connection
     * @param opts.username Username if accessing via CloudTAK Map
     * @param opts.admin Boolean indicating if the user is an admin
     * @param opts.write The lease is being changed - a shared lease then takes being able to send to its channel
     */
    async from(
        id: number | string,
        opts: {
            connection?: number;
            username?: string;
            admin: boolean;
            write?: boolean;
        },
    ): Promise<Static<typeof VideoLeaseResponse>> {
        const lease = await this.fromUnchecked(id);

        if (opts.admin) return lease;

        if (opts.connection) {
            if (lease.connection !== opts.connection) {
                throw new Err(400, null, 'Connections can only access leases created in the context of the connection');
            } else {
                return lease;
            }
        } else if (opts.username) {
            if (opts.username === lease.username) {
                return lease;
            } else {
                const channels = await userChannelList(this.config, opts.username);

                if (!lease.share || !lease.channel || !readableNames(channels).has(lease.channel)) {
                    throw new Err(400, null, 'You can only access a lease you created or that is assigned to a channel you are in');
                } else if (opts.write && !writableNames(channels).has(lease.channel)) {
                    throw new Err(403, null, 'You have read-only access to the channel this lease is assigned to');
                }

                return lease;
            }
        } else {
            return lease;
        }
    }

    /**
     * Publish credentials and the proxy source are only returned to the owner and to users who can send
     * to the channel the lease is shared with - other readers are given the protocol of the source alone
     */
    redact<T extends Static<typeof VideoLeaseResponse>>(lease: T, username: string, channels: Channel[]): T {
        if (lease.username === username) return lease;
        if (lease.channel && writableNames(channels).has(lease.channel)) return lease;

        let proxy: string | null = null;
        if (lease.proxy) {
            try {
                proxy = new URL(lease.proxy).protocol;
            } catch {
                proxy = 'unknown:';
            }
        }

        return { ...lease, stream_user: null, stream_pass: null, proxy };
    }

    /**
     * Share links are signed with a key of their own so that they are never valid as an API token
     */
    private shareKey(): string {
        return createHmac('sha256', this.config.SigningSecret).update('video-share').digest('hex');
    }

    private shareRead(lease: Static<typeof VideoLeaseResponse>): string {
        return createHmac('sha256', this.shareKey()).update(`${lease.read_user}:${lease.read_pass}`).digest('hex').slice(0, 16);
    }

    /**
     * Are these the read credentials of a secure lease
     */
    holdsRead(lease: Static<typeof VideoLeaseResponse>, username?: string, password?: string): boolean {
        if (!lease.read_user || !lease.read_pass) return false;

        const digest = (value: string) => createHmac('sha256', this.shareKey()).update(value).digest();

        return timingSafeEqual(digest(`${username}:${password}`), digest(`${lease.read_user}:${lease.read_pass}`))
            && username === lease.read_user;
    }

    /**
     * Time limited link to the WebRTC page of a secure lease, valid without its read credentials
     * until it expires or the read credentials are rotated
     *
     * @param duration Seconds the link can be used to start watching
     */
    async share(
        lease: Static<typeof VideoLeaseResponse>,
        duration: number,
    ): Promise<{ url: string; expiration: string }> {
        if (!lease.read_user || !lease.read_pass) {
            throw new Err(400, null, 'Only a secure lease can be shared by link');
        } else if (lease.proxy && /^https?:/i.test(lease.proxy)) {
            throw new Err(400, null, 'A lease with an HLS source cannot be shared by link');
        }

        const protocols = await this.protocols(lease);
        if (!protocols.webrtc) throw new Err(400, null, 'Media Server does not serve WebRTC');

        const url = new URL(protocols.webrtc.url);
        url.username = '';
        url.password = '';
        url.searchParams.set('share', jwt.sign({
            path: lease.path,
            read: this.shareRead(lease),
        }, this.shareKey(), { expiresIn: duration }));

        return {
            url: String(url),
            expiration: new Date(Date.now() + duration * 1000).toISOString(),
        };
    }

    /**
     * Does the query string of a Media Server request carry a valid share link token for the lease
     */
    shared(lease: Static<typeof VideoLeaseResponse>, query: string): boolean {
        const token = new URLSearchParams(query).get('share');
        if (!token || !lease.read_user || !lease.read_pass) return false;

        try {
            const decoded = jwt.verify(token, this.shareKey());
            if (typeof decoded === 'string' || typeof decoded.exp !== 'number') return false;

            return decoded.path === lease.path && decoded.read === this.shareRead(lease);
        } catch {
            return false;
        }
    }

    async fromUnchecked(id: number | string): Promise<Static<typeof VideoLeaseResponse>> {
        if (typeof id === 'string') {
            return await this.config.models.VideoLease.from(eq(VideoLease.path, id));
        } else {
            return await this.config.models.VideoLease.from(id);
        }
    }

    async commit(
        leaseid: number,
        body: {
            name?: string;
            channel?: string | null;
            share?: boolean;
            secure?: boolean;
            secure_rotate?: boolean;
            expiration?: string | null;
            recording?: boolean;
            publish?: boolean;
            source_id: string | null | undefined;
            source_type?: VideoLease_SourceType;
            source_model?: string;
            proxy?: string | null;
        },
        opts: {
            connection?: number;
            username?: string;
            admin: boolean;
        },
    ): Promise<Static<typeof VideoLeaseResponse>> {
        const video = await this.settings();
        if (!video.configured) throw new Err(400, null, 'Media Integration is not configured');

        let lease = await this.from(leaseid, { ...opts, write: true });

        if (body.channel && body.channel !== lease.channel) await this.ensureWrite(body.channel, opts);

        if (lease.connection && !opts.connection) {
            throw new Err(400, null, 'Lease must be edited in the context of a Connection');
        } else if (lease.username && !opts.username) {
            throw new Err(400, null, 'Lease must be edited in the context of the CloudTAK Map');
        } else if (
            (body.share && body.channel === undefined && !lease.channel)
            || (body.share && body.channel === null)
            || (lease.share && body.channel === null)
        ) {
            throw new Err(400, null, 'Channel must be set when share is true');
        } else if (
            (body.publish && body.channel === undefined && !lease.channel)
            || (body.publish && body.channel === null)
            || (lease.publish && body.channel === null)
        ) {
            throw new Err(400, null, 'Channel must be set when publish is true');
        }

        const proxy = body.proxy !== undefined ? body.proxy : lease.proxy;
        if (proxy) await this.ensureProxy(proxy, video.url!);

        if (body.secure !== undefined) {
            // Performs Permission Check
            await this.updateSecure(lease, body.secure, body.secure_rotate);
        }

        lease = await this.config.models.VideoLease.commit(leaseid, body);

        try {
            const api = await new TAKServerControl(this.config).asServer();

            // Remove any existing connection - covers publish being toggled off
            // and channel changes, which the TAK Server Video API cannot apply in place
            try {
                await api.Video.delete(lease.path);
            } catch (err) {
                console.error(err);
            }

            if (lease.publish) {
                try {
                    await api.Video.create({
                        uuid: lease.path,
                        active: true,
                        alias: lease.name,
                        groups: [lease.channel!],
                        feeds: [{
                            uuid: lease.path,
                            active: true,
                            alias: lease.name,
                            url: this.feedUrl(await this.protocols(lease, ProtocolPopulation.READ)),
                        }],
                    });
                } catch (err) {
                    console.error(err);
                }
            }
        } catch (err) {
            console.error(err);
        }

        try {
            await this.path(lease.path);

            const url = new URL(`/path/${segment(lease.path)}`, video.url);
            url.port = '9997';

            const headers = this.headers(video.token);
            headers.append('Content-Type', 'application/json');

            const res = await fetch(url, {
                method: 'PATCH',
                headers: Object.fromEntries(headers.entries()),
                safeUrlAllow: [new URL(video.url!).hostname],
                body: JSON.stringify({
                    name: lease.path,
                    source: lease.proxy,
                    record: lease.recording,
                }),
            });

            if (!res.ok) throw new Err(500, null, await res.text());
        } catch (err) {
            if (err instanceof Err && err.status === 404) {
                const url = new URL(`/path`, video.url);
                url.port = '9997';

                const headers = this.headers(video.token);
                headers.append('Content-Type', 'application/json');

                const res = await fetch(url, {
                    method: 'POST',
                    headers: Object.fromEntries(headers.entries()),
                    safeUrlAllow: [new URL(video.url!).hostname],
                    body: JSON.stringify({
                        name: lease.path,
                        source: lease.proxy,
                        record: lease.recording,
                    }),
                });

                if (!res.ok) throw new Err(500, null, await res.text());
            } else {
                throw err;
            }
        }

        return lease;
    }

    /**
     * Fetch Path Information from Media Server
     */
    async path(pathid: string): Promise<Static<typeof PathListItem>> {
        const video = await this.settings();
        if (!video.configured) throw new Err(400, null, 'Media Integration is not configured');

        const headers = this.headers(video.token);

        const url = new URL(`/path/${segment(pathid)}`, video.url);
        url.port = '9997';

        const res = await fetch(url, {
            method: 'GET',
            headers: Object.fromEntries(headers.entries()),
            safeUrlAllow: [new URL(video.url!).hostname],
        });

        if (res.ok) {
            return await res.typed(PathListItem);
        } else {
            throw new Err(res.status, new Error(await res.text()), 'Media Server Error');
        }
    }

    /**
     * Path Information for a Lease a viewer is about to play, failing with a message the viewer can act on
     */
    async playable(lease: { name: string; path: string; username: string | null; expiration: string | null }): Promise<Static<typeof PathListItem>> {
        if (lease.expiration && new Date(lease.expiration).getTime() < Date.now()) {
            const renew = lease.username ? `ask ${lease.username} to renew it` : 'it must be renewed before it can be played';
            throw new Err(400, null, `The Video Lease "${lease.name}" has expired - ${renew}`);
        }

        try {
            return await this.path(lease.path);
        } catch (err) {
            if (err instanceof Err && err.status === 404) {
                throw new Err(404, null, `The Media Server has not loaded the Video Lease "${lease.name}" yet - try again in a few seconds`);
            } else if (err instanceof Err && err.status === 400) {
                throw err;
            }

            throw new Err(502, err instanceof Error ? err : new Error(String(err)), 'The Media Server did not answer when asked about this stream - try again shortly');
        }
    }

    async recordings(path: string): Promise<Static<typeof Recording>> {
        const video = await this.settings();
        if (!video.configured) throw new Err(400, null, 'Media Integration is not configured');

        const headers = this.headers(video.token);

        const url = new URL(`/v3/recordings/get/${segment(path)}`, video.url);
        url.port = '9997';

        const res = await fetch(url, {
            method: 'GET',
            headers: Object.fromEntries(headers.entries()),
            safeUrlAllow: [new URL(video.url!).hostname],
        });

        if (res.ok) {
            return await res.typed(Recording);
        } else {
            throw new Err(res.status, new Error(await res.text()), 'Media Server Error');
        }
    }

    async delete(
        leaseid: number,
        opts: {
            username?: string;
            connection?: number;
            admin: boolean;
        },
    ): Promise<void> {
        const video = await this.settings();

        if (!opts.username && !opts.connection) {
            throw new Err(400, null, 'Either connection or username config must be provided');
        } else if (opts.username && opts.connection) {
            throw new Err(400, null, 'connection and username cannot both be provided');
        }

        if (!video.configured) throw new Err(400, null, 'Media Integration is not configured');

        const headers = this.headers(video.token);

        const lease = await this.from(leaseid, opts);

        if (opts.connection && lease.connection !== opts.connection) {
            throw new Err(400, null, `Lease does not belong to connection ${opts.connection}`);
        } else if (!opts.admin && opts.username && lease.username !== opts.username) {
            throw new Err(400, null, `Lease does not belong to user ${opts.username}`);
        }

        await this.config.models.ProfileVideo.delete(sql`lease = ${leaseid}`);

        await this.config.models.VideoLease.delete(leaseid);

        const url = new URL(`/path/${segment(lease.path)}`, video.url);
        url.port = '9997';

        await fetch(url, {
            method: 'DELETE',
            headers: Object.fromEntries(headers.entries()),
            safeUrlAllow: [new URL(video.url!).hostname],
        });

        try {
            const api = await new TAKServerControl(this.config).asServer();

            await api.Video.delete(lease.path);
        } catch (err) {
            console.error(err);
        }

        return;
    }
}
