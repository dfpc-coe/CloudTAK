/**
 * Video.js counts playback as started only when the element has a `src` or a
 * `currentSrc`, and both stay empty for a MediaStream attached through
 * `srcObject`. Its skin then keeps the large play button over a playing WebRTC
 * stream and never shows the control bar
 */
export function exposeStreamSource(video: HTMLVideoElement): void {
    const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentSrc')?.get;

    // Only what scripts read changes, the browser still plays from srcObject
    Object.defineProperty(video, 'currentSrc', {
        get: () => video.srcObject ? 'mediastream:' : native?.call(video) ?? '',
        configurable: true
    });
}
