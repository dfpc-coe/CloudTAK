import { randomUUID } from 'node:crypto';
import Sharp from 'sharp';
import type { Static } from '@sinclair/typebox';
import type { BasemapStyle, BasemapImportIcon, BasemapImportIconset } from '../../../common/types.js';

const IMAGE_PROPERTIES: Array<['layout' | 'paint', string]> = [
    ['layout', 'icon-image'],
    ['paint', 'fill-pattern'],
];

export type SpriteLoader = (url: string) => Promise<Buffer>;

type SpriteImage = {
    id: string;
    contentType?: string;
    width: number;
    height: number;
    imageData?: string;
    url?: string;
};

function isSprite(sprite: unknown): sprite is SpriteImage {
    if (!sprite || typeof sprite !== 'object') return false;

    const { id, width, height } = sprite as Record<string, unknown>;

    return typeof id === 'string' && typeof width === 'number' && typeof height === 'number';
}

function rename(value: unknown, names: Map<string, string>): unknown {
    if (typeof value === 'string') return names.get(value) ?? value;
    if (Array.isArray(value)) return value.map(entry => rename(entry, names));

    return value;
}

async function spriteData(sprite: SpriteImage, load?: SpriteLoader): Promise<{ format: string; data: string }> {
    let image: Buffer;
    if (sprite.imageData) {
        image = Buffer.from(sprite.imageData, 'base64');
    } else if (sprite.url && load) {
        image = await load(sprite.url);
    } else {
        throw new Error('no image data');
    }

    if (sprite.contentType === 'image/svg+xml') {
        return {
            format: '.svg',
            data: `data:image/svg+xml;base64,${image.toString('base64')}`,
        };
    }

    const png = await Sharp(image)
        .resize({
            width: Math.max(1, Math.round(sprite.width)),
            height: Math.max(1, Math.round(sprite.height)),
            fit: 'fill',
        })
        .png()
        .toBuffer();

    return {
        format: '.png',
        data: `data:image/png;base64,${png.toString('base64')}`,
    };
}

/**
 * Move the images an esri-dump style lists in `metadata["esri:sprites"]` into an Iconset,
 * pointing the style's `icon-image` & `fill-pattern` at the resulting `<iconset uid>:<icon name>` ids,
 * and lift `metadata["esri:warnings"]` out of the style
 */
export async function esriIconset(
    style: Static<typeof BasemapStyle>,
    opts: {
        name: string;
        uid?: string;
        load?: SpriteLoader;
    },
): Promise<{
    style: Static<typeof BasemapStyle>;
    iconset?: Static<typeof BasemapImportIconset>;
    warnings: string[];
}> {
    const { 'esri:sprites': listed, 'esri:warnings': warned, ...metadata } = style.metadata ?? {};
    const sprites = Array.isArray(listed) ? listed.filter(isSprite) : [];
    const warnings: string[] = Array.isArray(warned) ? warned.filter(warning => typeof warning === 'string') : [];

    const uid = opts.uid ?? randomUUID();
    const icons: Array<Static<typeof BasemapImportIcon>> = [];
    const names = new Map<string, string>();

    await Promise.all(sprites.map(async (sprite) => {
        try {
            const { format, data } = await spriteData(sprite, opts.load);

            icons.push({
                name: sprite.id,
                format,
                iconset: uid,
                path: `${uid}/${sprite.id}`,
                data,
                type2525b: null,
            });

            names.set(sprite.id, `${uid}:${sprite.id}`);
        } catch (err) {
            warnings.push(`Image ${sprite.id} could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
        }
    }));

    icons.sort((a, b) => a.name.localeCompare(b.name));

    const layers = style.layers.map((layer) => {
        if (!layer || typeof layer !== 'object') return layer;

        const renamed: Record<string, unknown> = { ...layer };
        for (const [group, property] of IMAGE_PROPERTIES) {
            const props = renamed[group];
            if (!props || typeof props !== 'object' || !(property in props)) continue;

            renamed[group] = {
                ...props,
                [property]: rename((props as Record<string, unknown>)[property], names),
            };
        }

        return renamed;
    });

    return {
        style: { ...style, metadata, layers },
        iconset: icons.length
            ? {
                    uid,
                    version: 1,
                    name: opts.name,
                    skip_resize: true,
                    icons,
                }
            : undefined,
        warnings: [...new Set(warnings)],
    };
}
