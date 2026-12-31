import test from 'node:test';
import assert from 'node:assert';
import ECSVideoControl, { ProtocolPopulation } from '../stateless/lib/control/video-service.js';

const lease = {
    path: 'abc',
    read_user: 'reader',
    read_pass: 'rpass',
    stream_user: 'writer',
    stream_pass: 'wpass',
} as unknown as Parameters<ECSVideoControl['protocols']>[0];

/** The protocols of a lease, for a Media Server configured with the given encryption */
async function protocols(encryption?: string, external = 'https://video.example.com', populated = ProtocolPopulation.TEMPLATE) {
    const control = new ECSVideoControl({} as ConstructorParameters<typeof ECSVideoControl>[0]);

    control.configuration = async () => ({
        configured: true,
        external,
        config: {
            rtsp: true,
            rtspAddress: ':8554',
            rtspsAddress: ':8322',
            rtspEncryption: encryption,
            rtmp: true,
            rtmpAddress: ':1935',
            rtmpsAddress: ':1936',
            rtmpEncryption: encryption,
            hls: true,
            webrtc: true,
            webrtcAddress: ':8889',
            srt: true,
            srtAddress: ':8890',
        },
    }) as unknown as Awaited<ReturnType<ECSVideoControl['configuration']>>;

    return await control.protocols(lease, populated);
}

test('Video protocols: no encrypted addresses while encryption is off or unknown', async () => {
    for (const encryption of ['no', undefined]) {
        const listed = await protocols(encryption);

        assert.deepEqual(Object.keys(listed), ['rtsp', 'rtmp', 'srt', 'hls', 'webrtc']);
        assert.equal(listed.rtsp!.encrypted, false);
        assert.equal(listed.rtmp!.encrypted, false);
    }
});

test('Video protocols: optional encryption lists both addresses', async () => {
    const listed = await protocols('optional');

    assert.deepEqual(Object.keys(listed), ['rtsps', 'rtsp', 'rtmps', 'rtmp', 'srt', 'hls', 'webrtc']);
    assert.deepEqual(listed.rtsps, {
        name: 'Real-Time Streaming Protocol Secure (RTSPS)',
        url: 'rtsps://{{username}}:{{password}}@video.example.com:8322/abc',
        encrypted: true,
    });
    assert.deepEqual(listed.rtmps, {
        name: 'Real-Time Messaging Protocol Secure (RTMPS)',
        url: 'rtmps://video.example.com:1936/abc?user={{username}}&pass={{password}}',
        encrypted: true,
    });
});

test('Video protocols: strict encryption drops the plain addresses', async () => {
    const listed = await protocols('strict');

    assert.deepEqual(Object.keys(listed), ['rtsps', 'rtmps', 'srt', 'hls', 'webrtc']);
});

test('Video protocols: encrypted addresses carry the login they are populated with', async () => {
    const listed = await protocols('optional', undefined, ProtocolPopulation.WRITE);

    assert.equal(listed.rtsps!.url, 'rtsps://writer:wpass@video.example.com:8322/abc');
    assert.equal(listed.rtmps!.url, 'rtmps://video.example.com:1936/abc?user=writer&pass=wpass');
});

test('Video protocols: HLS and WebRTC follow the media URL, SRT is not encrypted', async () => {
    const tls = await protocols('optional');
    assert.equal(tls.hls!.encrypted, true);
    assert.equal(tls.webrtc!.encrypted, true);
    assert.equal(tls.srt!.encrypted, false);

    const plain = await protocols('no', 'http://video.example.com');
    assert.equal(plain.hls!.encrypted, false);
    assert.equal(plain.webrtc!.encrypted, false);
});
