/**
 * The team dot of a unit on the map, drawn with its role letters as one image
 *
 * A text layer over a circle layer would draw every unit's letters above every
 * dot, so the letters of a covered Team Lead would land on the dot on top of it
 */
import { textColorFor } from './team-colors.ts';

export const ROLE_DOT_PREFIX = 'role-dot|';

/** Size in CSS pixels at icon-size 1: a radius of 10 and a border of 2 */
const RADIUS = 10;
const BORDER = 2;
export const ROLE_DOT_SIZE = (RADIUS + BORDER) * 2;

/** Widest the letters may be before they are shrunk */
const TEXT_WIDTH = 17;

/** Device pixels per CSS pixel to draw at, which is also the pixelRatio to register the image with */
export function roleDotPixelRatio(): number {
    return Math.min(4, Math.max(2, Math.ceil(window.devicePixelRatio || 1)));
}

/** The parts of a `role-dot|<fill>|<border>|<label>` image id */
export function parseRoleDotId(id: string): { fill: string; border: string; label: string } {
    const [fill, border, ...label] = id.slice(ROLE_DOT_PREFIX.length).split('|');
    // The label is last as it is another client's text and may hold a separator
    return { fill, border, label: label.join('|') };
}

export function roleDot(id: string, ratio = roleDotPixelRatio()): ImageData {
    const { fill, border, label } = parseRoleDotId(id);

    const canvas = document.createElement('canvas');
    canvas.width = ROLE_DOT_SIZE * ratio;
    canvas.height = ROLE_DOT_SIZE * ratio;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(ratio, ratio);

    const centre = ROLE_DOT_SIZE / 2;

    for (const [radius, color] of [[RADIUS + BORDER, border], [RADIUS, fill]] as const) {
        ctx.beginPath();
        ctx.arc(centre, centre, radius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
    }

    ctx.fillStyle = textColorFor(fill);

    if (label === '+') {
        // A medical cross is heavier and clearer than the plus of a font
        ctx.fillRect(centre - 2, centre - 6.5, 4, 13);
        ctx.fillRect(centre - 6.5, centre - 2, 13, 4);
    } else if (label) {
        let px = Array.from(label).length === 1 ? 14 : 12;
        const font = () => `bold ${px}px Arial, Helvetica, sans-serif`;
        ctx.font = font();

        const width = ctx.measureText(label).width;
        if (width > TEXT_WIDTH) {
            px *= TEXT_WIDTH / width;
            ctx.font = font();
        }

        // Centre on the glyphs drawn, not on the font's line box
        const metrics = ctx.measureText(label);
        ctx.textAlign = 'center';
        ctx.fillText(label, centre, centre + (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2);
    }

    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
