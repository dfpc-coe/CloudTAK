/**
 * The arrow that shows a unit's direction of travel while 3D is on. It is drawn as a map-aligned
 * symbol (see `${id}-course-flat` in utils/styles.ts), so it lies on the map plane instead of
 * standing up facing the camera like the unit icons do. Pointing up = north before rotation.
 */
/** Image id the style asks for; IconManager draws it on demand when the map reports it missing */
export const FLAT_COURSE_IMAGE = 'course-flat';
/** Size of the arrow in CSS pixels */
export const FLAT_COURSE_WIDTH = 16;
export const FLAT_COURSE_HEIGHT = 15;
/** The image is drawn at this many device pixels per CSS pixel, which is also the pixelRatio it is registered with */
export const FLAT_COURSE_PIXEL_RATIO = 2;
const OUTLINE = 2.5;
/** White arrow with a black outline, the same look as the screen-aligned course arrow */
export function flatCourseArrow(): ImageData {
    const ratio = FLAT_COURSE_PIXEL_RATIO;
    const canvas = document.createElement('canvas');
    canvas.width = FLAT_COURSE_WIDTH * ratio;
    canvas.height = FLAT_COURSE_HEIGHT * ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(ratio, ratio);
    const pad = OUTLINE / 2 + 0.5;
    ctx.beginPath();
    ctx.moveTo(FLAT_COURSE_WIDTH / 2, pad);
    ctx.lineTo(FLAT_COURSE_WIDTH - pad, FLAT_COURSE_HEIGHT - pad);
    ctx.lineTo(pad, FLAT_COURSE_HEIGHT - pad);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = OUTLINE;
    ctx.strokeStyle = '#000000';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
