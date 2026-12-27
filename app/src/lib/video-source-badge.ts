/**
 * The picture marking a video's camera on the map: the icon the video window
 * shows for the stream's source type, on the blue disc of the camera position
 */
import { h, render } from 'vue';
import VideoLeaseSourceType from '../components/CloudTAK/util/VideoLeaseSourceType.vue';

/** Across the disc, on the map */
const SIZE = 36;
/** Drawn at twice the size for sharpness */
export const BADGE_PIXEL_RATIO = 2;

/** The outlines which make up the header's icon, on its 24 unit grid */
export function iconPaths(sourceType: string): string[] {
    const host = document.createElement('div');
    render(h(VideoLeaseSourceType, { sourceType }), host);
    const paths = Array.from(host.querySelectorAll('path:not([stroke="none"])'), (path) => path.getAttribute('d') ?? '');
    render(null, host);
    return paths;
}

/** @returns undefined where there is no canvas to draw on */
export function sourceBadge(sourceType: string): ImageData | undefined {
    const size = SIZE * BADGE_PIXEL_RATIO;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;

    const middle = size / 2;
    context.beginPath();
    context.arc(middle, middle, middle - 3, 0, Math.PI * 2);
    context.fillStyle = '#2b8cff';
    context.fill();
    context.lineWidth = 4;
    context.strokeStyle = '#ffffff';
    context.stroke();

    const icon = size * 0.65;
    context.translate(middle - icon / 2, middle - icon / 2);
    context.scale(icon / 24, icon / 24);
    context.lineWidth = 1.8;
    context.lineCap = context.lineJoin = 'round';
    for (const path of iconPaths(sourceType)) context.stroke(new Path2D(path));

    return context.getImageData(0, 0, size, size);
}
