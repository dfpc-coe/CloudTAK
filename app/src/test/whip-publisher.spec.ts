import { describe, it, expect } from 'vitest';
import WhipPublisher from '../components/util/video/WhipPublisher.ts';

const capabilities = {
    headerExtensions: [],
    codecs: [
        { mimeType: 'video/VP8', clockRate: 90000 },
        { mimeType: 'video/rtx', clockRate: 90000 },
        { mimeType: 'video/H264', clockRate: 90000, sdpFmtpLine: 'profile-level-id=42e01f' },
        { mimeType: 'video/H264', clockRate: 90000, sdpFmtpLine: 'profile-level-id=640c1f' },
        { mimeType: 'video/AV1', clockRate: 90000 },
        { mimeType: 'video/red', clockRate: 90000 },
    ],
};

describe('WhipPublisher.codecPreferences', () => {
    it('keeps only the pinned codec and its transport formats', () => {
        const codecs = WhipPublisher.codecPreferences(capabilities, 'video/h264');

        expect(codecs?.map((c) => c.mimeType)).toEqual(['video/H264', 'video/H264', 'video/rtx', 'video/red']);
    });

    it('returns undefined when the codec cannot be encoded', () => {
        expect(WhipPublisher.codecPreferences(capabilities, 'video/H265')).toBeUndefined();
        expect(WhipPublisher.codecPreferences(null, 'video/H264')).toBeUndefined();
    });
});
