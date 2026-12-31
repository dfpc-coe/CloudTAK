/**
 * Images embedded directly in a `usericon` iconsetpath by ATAK & TAKX:
 * `base64://<URL-safe, unpadded Base64 PNG>`
 */
const EMBEDDED_ICON_PREFIX = 'base64://';

/** Longest edge (px) an embedded image is drawn at, matching iconset icons */
const RENDER_SIZE = 32;

/** The payload is untrusted and arrives from any client on the network */
const MAX_PAYLOAD_LENGTH = 350_000;
const MAX_SOURCE_DIMENSION = 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export interface EmbeddedIcon {
    bytes: Uint8Array<ArrayBuffer>;
    /** Size to draw at - never larger than the source */
    width: number;
    height: number;
}

export function isEmbeddedIcon(icon: string | undefined): boolean {
    return !!icon && icon.startsWith(EMBEDDED_ICON_PREFIX);
}

/** Throws if the payload is not a PNG of an acceptable size */
export function parseEmbeddedIcon(icon: string): EmbeddedIcon {
    const payload = icon.slice(EMBEDDED_ICON_PREFIX.length);
    if (!payload || payload.length > MAX_PAYLOAD_LENGTH) {
        throw new Error('Embedded icon is empty or too large');
    }

    // atob only understands the standard alphabet but does not require padding
    const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));

    // Signature (8) + IHDR length & type (8) + width & height (8)
    if (bytes.length < 24 || !PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) {
        throw new Error('Embedded icon is not a PNG');
    }

    // Read the size from the header so an oversized image is never decoded
    const header = new DataView(bytes.buffer);
    const width = header.getUint32(16);
    const height = header.getUint32(20);

    if (!width || !height || width > MAX_SOURCE_DIMENSION || height > MAX_SOURCE_DIMENSION) {
        throw new Error('Embedded icon dimensions are not supported');
    }

    const scale = Math.min(1, RENDER_SIZE / Math.max(width, height));

    return {
        bytes,
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale))
    };
}
