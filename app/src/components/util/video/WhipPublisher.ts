/**
 * WhipPublisher - WebRTC/WHIP publisher for MediaMTX streams.
 *
 * The send side counterpart of WhepReader, sharing its signalling:
 *   - ICE servers are discovered via an OPTIONS request (Link headers)
 *   - ICE candidates are trickled via PATCH (application/trickle-ice-sdpfrag)
 *   - Failures tear the session down and restart after a short pause,
 *     the captured tracks are kept so the camera is not reopened
 *
 * Credentials are sent via the Authorization header (never in the URL).
 */

import WhepReader from './WhepReader.ts';

export type WhipPublisherState = 'connecting' | 'live' | 'reconnecting' | 'closed';

export type WhipPublisherConfig = {
    /** Absolute URL of the WHIP endpoint */
    url: string;
    user?: string;
    pass?: string;
    stream: MediaStream;
    /**
     * Video codec to pin, H264 by default as it is the only WebRTC codec
     * MediaMTX can re-serve over every protocol (RTSP, RTMP, HLS, SRT)
     */
    videoCodec?: string;
    /** Upper bound of the video encoder (bits per second) */
    maxBitrate?: number;
    /** Pause between restarts after an error (ms) */
    retryPause?: number;
    /** Abort a connection attempt that has not connected in this time (ms) */
    connectTimeout?: number;
    onState?: (state: WhipPublisherState) => void;
    onError?: (err: string) => void;
};

type OfferData = ReturnType<typeof WhepReader.parseOffer>;

// Retransmission and error correction formats that ride along with the pinned codec
const TRANSPORT_CODECS = ['video/rtx', 'video/red', 'video/ulpfec', 'video/flexfec-03'];

export default class WhipPublisher {
    static DEFAULT_RETRY_PAUSE = 2000;
    static DEFAULT_CONNECT_TIMEOUT = 15000;
    static DEFAULT_VIDEO_CODEC = 'video/H264';
    static DEFAULT_MAX_BITRATE = 2_500_000;

    static isSupported(): boolean {
        return typeof RTCPeerConnection !== 'undefined'
            && typeof fetch !== 'undefined'
            && typeof navigator !== 'undefined'
            && !!navigator.mediaDevices?.getUserMedia;
    }

    /**
     * Codec list restricting a video transceiver to a single codec,
     * undefined when the browser cannot encode it
     */
    static codecPreferences(
        capabilities: RTCRtpCapabilities | null,
        mimeType: string,
    ): RTCRtpCodec[] | undefined {
        if (!capabilities) return undefined;

        const wanted = mimeType.toLowerCase();
        const primary = capabilities.codecs.filter((c) => c.mimeType.toLowerCase() === wanted);
        if (!primary.length) return undefined;

        const transport = capabilities.codecs.filter((c) => TRANSPORT_CODECS.includes(c.mimeType.toLowerCase()));

        return [...primary, ...transport];
    }

    private conf: WhipPublisherConfig;
    private state: WhipPublisherState = 'connecting';
    private tracks: MediaStreamTrack[];
    private restartTimeout: number | null = null;
    private connectTimeout: number | null = null;
    private pc: RTCPeerConnection | null = null;
    private offerData: OfferData | null = null;
    private sessionUrl: string | null = null;
    private queuedCandidates: RTCIceCandidate[] = [];

    constructor(conf: WhipPublisherConfig) {
        this.conf = conf;
        this.tracks = conf.stream.getTracks();
        this.start();
    }

    close(): void {
        this.setState('closed');
        this.teardown();

        if (this.restartTimeout !== null) {
            clearTimeout(this.restartTimeout);
            this.restartTimeout = null;
        }
    }

    /**
     * Swap the outgoing track of the same kind without renegotiating,
     * used to flip between the front and back cameras
     */
    async replaceTrack(track: MediaStreamTrack): Promise<void> {
        this.tracks = [
            ...this.tracks.filter((t) => t.kind !== track.kind),
            track,
        ];

        if (this.pc === null) return;

        for (const transceiver of this.pc.getTransceivers()) {
            if (transceiver.sender.track?.kind === track.kind) {
                await transceiver.sender.replaceTrack(track);
            }
        }
    }

    private setState(state: WhipPublisherState): void {
        if (this.state === state) return;
        this.state = state;
        if (this.conf.onState !== undefined) this.conf.onState(state);
    }

    private teardown(): void {
        this.clearConnectTimeout();

        if (this.pc !== null) {
            this.pc.close();
            this.pc = null;
        }

        this.offerData = null;
        this.queuedCandidates = [];

        if (this.sessionUrl !== null) {
            fetch(this.sessionUrl, { method: 'DELETE' }).catch(() => {});
            this.sessionUrl = null;
        }
    }

    private handleError(err: string): void {
        if (this.state === 'closed' || this.restartTimeout !== null) return;

        this.teardown();
        this.setState('reconnecting');

        this.restartTimeout = window.setTimeout(() => {
            this.restartTimeout = null;
            this.start();
        }, this.conf.retryPause ?? WhipPublisher.DEFAULT_RETRY_PAUSE);

        console.warn(`WHIP publish failed: ${err}`);

        if (this.conf.onError !== undefined) {
            this.conf.onError(err);
        }
    }

    private start(): void {
        this.armConnectTimeout();

        this.requestICEServers()
            .then((iceServers) => this.setupPeerConnection(iceServers))
            .then((offer) => this.sendOffer(offer))
            .then((answer) => this.setAnswer(answer))
            .catch((err) => {
                this.handleError(err instanceof Error ? err.message : String(err));
            });
    }

    private armConnectTimeout(): void {
        this.clearConnectTimeout();

        const timeout = this.conf.connectTimeout ?? WhipPublisher.DEFAULT_CONNECT_TIMEOUT;
        if (!timeout) return;

        this.connectTimeout = window.setTimeout(() => {
            this.connectTimeout = null;
            this.handleError(this.sessionUrl === null
                ? 'media server did not answer in time'
                : `media connection timed out (ice ${this.pc?.iceConnectionState ?? 'unknown'})`);
        }, timeout);
    }

    private clearConnectTimeout(): void {
        if (this.connectTimeout !== null) {
            clearTimeout(this.connectTimeout);
            this.connectTimeout = null;
        }
    }

    private authHeader(): Record<string, string> {
        if (this.conf.user !== undefined && this.conf.user !== '') {
            const credentials = btoa(`${this.conf.user}:${this.conf.pass ?? ''}`);
            return { Authorization: `Basic ${credentials}` };
        }
        return {};
    }

    private requestICEServers(): Promise<RTCIceServer[]> {
        return fetch(this.conf.url, {
            method: 'OPTIONS',
            headers: this.authHeader(),
        }).then((res) => WhepReader.linkToIceServers(res.headers.get('Link')), (err) => {
            throw new Error(`media server unreachable (${err instanceof Error ? err.message : String(err)})`);
        });
    }

    private setupPeerConnection(iceServers: RTCIceServer[]): Promise<string> {
        if (this.state === 'closed') {
            throw new Error('closed');
        }

        const pc = new RTCPeerConnection({ iceServers });
        this.pc = pc;

        for (const track of this.tracks) {
            if (track.kind === 'video') {
                track.contentHint = 'motion';

                const transceiver = pc.addTransceiver(track, {
                    direction: 'sendonly',
                    sendEncodings: [{
                        maxBitrate: this.conf.maxBitrate ?? WhipPublisher.DEFAULT_MAX_BITRATE,
                    }],
                });

                this.pinVideoCodec(transceiver);
            } else {
                pc.addTransceiver(track, { direction: 'sendonly' });
            }
        }

        pc.onicecandidate = (evt) => this.onLocalCandidate(evt);
        pc.onconnectionstatechange = () => this.onConnectionState();

        return pc.createOffer().then((offer) => {
            const sdp = offer.sdp ?? '';
            this.offerData = WhepReader.parseOffer(sdp);

            return pc.setLocalDescription({ type: 'offer', sdp }).then(() => sdp);
        });
    }

    private pinVideoCodec(transceiver: RTCRtpTransceiver): void {
        const mimeType = this.conf.videoCodec ?? WhipPublisher.DEFAULT_VIDEO_CODEC;

        // Browsers disagree on which capability set setCodecPreferences validates against
        for (const capabilities of [
            RTCRtpSender.getCapabilities?.('video') ?? null,
            RTCRtpReceiver.getCapabilities?.('video') ?? null,
        ]) {
            const codecs = WhipPublisher.codecPreferences(capabilities, mimeType);
            if (!codecs) continue;

            try {
                transceiver.setCodecPreferences(codecs);
                return;
            } catch (err) {
                console.warn(`Failed to pin ${mimeType}`, err);
            }
        }
    }

    private sendOffer(offer: string): Promise<string> {
        if (this.state === 'closed') {
            throw new Error('closed');
        }

        return fetch(this.conf.url, {
            method: 'POST',
            headers: {
                ...this.authHeader(),
                'Content-Type': 'application/sdp',
            },
            body: offer,
        }).then((res) => {
            switch (res.status) {
                case 201:
                    break;
                case 401:
                case 403:
                    throw new Error('unauthorized');
                case 400:
                    return res.json().then((e: { error?: string }) => {
                        throw new Error(e.error || 'bad request');
                    });
                default:
                    throw new Error(`media server refused the stream (${res.status})`);
            }

            this.sessionUrl = new URL(res.headers.get('location') ?? '', this.conf.url).toString();

            return res.text();
        });
    }

    private setAnswer(answer: string): Promise<void> {
        if (this.state === 'closed' || this.pc === null) {
            throw new Error('closed');
        }

        return this.pc
            .setRemoteDescription(new RTCSessionDescription({ type: 'answer', sdp: answer }))
            .then(() => {
                if (this.state === 'closed') return;

                if (this.queuedCandidates.length !== 0) {
                    this.sendLocalCandidates(this.queuedCandidates);
                    this.queuedCandidates = [];
                }
            });
    }

    private onLocalCandidate(evt: RTCPeerConnectionIceEvent): void {
        if (this.state === 'closed' || evt.candidate === null) return;

        if (this.sessionUrl === null) {
            this.queuedCandidates.push(evt.candidate);
        } else {
            this.sendLocalCandidates([evt.candidate]);
        }
    }

    private sendLocalCandidates(candidates: RTCIceCandidate[]): void {
        if (this.sessionUrl === null || this.offerData === null) return;

        fetch(this.sessionUrl, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/trickle-ice-sdpfrag',
                'If-Match': '*',
            },
            body: WhepReader.generateSdpFragment(this.offerData, candidates),
        })
            .then((res) => {
                if (res.status !== 204) {
                    throw new Error(`bad status code ${res.status}`);
                }
            })
            .catch((err) => {
                this.handleError(err instanceof Error ? err.message : String(err));
            });
    }

    private onConnectionState(): void {
        if (this.state === 'closed' || this.pc === null) return;

        if (this.pc.connectionState === 'connected') {
            this.clearConnectTimeout();
            this.setState('live');
        } else if (this.pc.connectionState === 'failed' || this.pc.connectionState === 'closed') {
            this.handleError(`media connection ${this.pc.connectionState} (ice ${this.pc.iceConnectionState})`);
        }
    }
}
