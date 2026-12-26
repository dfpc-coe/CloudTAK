import { afterEach, describe, expect, it } from 'vitest';
import '@videojs/html/live-video/player';
import '@videojs/html/live-video/skin';
import type { LiveVideoPlayerElement } from '@videojs/html/live-video';
import { exposeStreamSource } from '../components/util/video/stream-source.ts';

/** The same player and skin as VideoPlayer.vue, around a video element jsdom cannot play itself */
function player(prepare?: (video: HTMLVideoElement) => void) {
    const element = document.createElement('live-video-player') as LiveVideoPlayerElement;
    const skin = document.createElement('live-video-skin');
    const video = document.createElement('video');

    let paused = true;
    let stream: MediaStream | null = null;
    Object.defineProperties(video, {
        paused: { get: () => paused },
        srcObject: { get: () => stream, set: (value: MediaStream | null) => { stream = value; } }
    });
    prepare?.(video);

    skin.append(video);
    element.append(skin);
    document.body.append(element);

    return {
        element,
        video,
        /** What the browser does when a WebRTC track arrives & play() is called */
        playStream() {
            video.srcObject = {} as MediaStream;
            paused = false;
            video.dispatchEvent(new Event('play'));
            video.dispatchEvent(new Event('playing'));
        },
        async started(): Promise<boolean> {
            await new Promise((resolve) => setTimeout(resolve, 0));
            return (element.store.state as { started: boolean }).started;
        }
    };
}

describe('exposeStreamSource', () => {
    afterEach(() => {
        document.body.innerHTML = '';
    });

    it('lets the player see that a MediaStream has started playing', async () => {
        const subject = player(exposeStreamSource);

        expect(await subject.started()).toBe(false);
        subject.playStream();
        expect(await subject.started()).toBe(true);
    });

    // Fails once Video.js handles srcObject itself, which makes the helper redundant
    it('is still needed by the installed Video.js', async () => {
        const subject = player();

        subject.playStream();
        expect(await subject.started()).toBe(false);
    });

    it('leaves currentSrc alone when there is no MediaStream', () => {
        const video = document.createElement('video');
        exposeStreamSource(video);

        expect(video.currentSrc).toBe('');
    });
});
