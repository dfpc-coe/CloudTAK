import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import IconManager from './icons.ts';
import Icon from '../../base/icon.ts';
import { parseEmbeddedIcon } from '../../utils/embedded-icon.ts';

/** A real 1x1 PNG, URL-safe and unpadded as TAK sends it */
const PNG = 'base64://iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk-M9QDwADhgGAWjR9awAAAABJRU5ErkJggg';

function sized(width: number, height: number): string {
    const bytes = Uint8Array.from(atob(PNG.slice(9).replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return `base64://${btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`;
}

function setup() {
    const images = new Map<string, unknown>();
    const map = {
        setMissingStyleImageResolver: vi.fn(),
        hasImage: (id: string) => images.has(id),
        addImage: (id: string, image: unknown) => images.set(id, image)
    };

    return { images, icons: new IconManager(map as unknown as MapLibreMap) };
}

describe('embedded base64 icons', () => {
    const bitmap = { width: 1, height: 1 } as ImageBitmap;
    const decode = vi.fn();

    beforeEach(() => {
        decode.mockReset().mockResolvedValue(bitmap);
        vi.stubGlobal('createImageBitmap', decode);
        vi.stubGlobal('ImageData', class {
            constructor(public data: Uint8ClampedArray, public width: number, public height: number) {}
        });
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
        vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('decodes a valid PNG once, without touching the iconset cache', async () => {
        const lookup = vi.spyOn(Icon, 'get');
        const { images, icons } = setup();

        await Promise.all([icons.resolve(PNG), icons.resolve(PNG)]);
        await icons.resolve(PNG);

        expect(images.get(PNG)).toBe(bitmap);
        expect(decode).toHaveBeenCalledTimes(1);
        expect(lookup).not.toHaveBeenCalled();
    });

    it('does not treat "-colored-" inside the payload as a recolor request', async () => {
        const id = `${PNG}-colored-AAAA`;
        const { images, icons } = setup();

        await icons.resolve(id);

        expect([...images.keys()]).toEqual([id]);
    });

    it.each([
        ['empty', 'base64://'],
        ['not Base64', 'base64://!!!not-base64!!!'],
        ['not a PNG', `base64://${btoa('GIF89a, definitely not a portable network graphic')}`],
        ['oversized', sized(5000, 5000)],
    ])('draws the placeholder for a payload that is %s', async (_, id) => {
        const { images, icons } = setup();

        await icons.resolve(id);

        expect(images.get(id)).toMatchObject({ width: 24, height: 24 });
        expect(decode).not.toHaveBeenCalled();
    });

    it('draws the placeholder when the browser cannot decode the PNG', async () => {
        decode.mockRejectedValue(new Error('corrupt'));
        const { images, icons } = setup();

        await icons.resolve(PNG);

        expect(images.get(PNG)).toMatchObject({ width: 24, height: 24 });
    });

    it('scales large images down, keeping the aspect ratio, and never up', () => {
        expect(parseEmbeddedIcon(sized(128, 64))).toMatchObject({ width: 32, height: 16 });
        expect(parseEmbeddedIcon(PNG)).toMatchObject({ width: 1, height: 1 });
    });
});
