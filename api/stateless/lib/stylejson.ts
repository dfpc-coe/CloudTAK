import { randomUUID } from 'node:crypto';
import Sharp from 'sharp';
import Err from '@openaddresses/batch-error';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { Static } from '@sinclair/typebox';
import type { BasemapStyle, BasemapImportIcon, BasemapImportIconset } from '../../common/types.js';
import Sprites from './sprites.js';

const IMAGE_PROPERTIES: Array<['layout' | 'paint', string]> = [
    ['layout', 'icon-image'],
    ['paint', 'fill-pattern'],
    ['paint', 'line-pattern'],
    ['paint', 'fill-extrusion-pattern'],
    ['paint', 'background-pattern'],
];

const FONTSTACK = ['Open Sans Bold'];

const MAX_LAYER_WARNINGS = 5;

type Json = Record<string, unknown>;

export type StyleDocument = {
    version: 8;
    name?: unknown;
    sprite?: unknown;
    sources: Record<string, unknown>;
    layers: Array<unknown>;
};

export type StyleLoader = (url: string) => Promise<Buffer>;

type SpriteSheet = {
    data: Buffer;
    width: number;
    height: number;
    channels: 1 | 2 | 3 | 4;
    images: Map<string, { x: number; y: number; width: number; height: number }>;
};

type Scope = {
    uid: string;
    names: Set<string>;
    used: Set<string>;
    dynamic: boolean;
};

function isObject(value: unknown): value is Json {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isStyleJSON(body: unknown): body is StyleDocument {
    if (!isObject(body)) return false;

    return body.version === 8 && isObject(body.sources) && Array.isArray(body.layers);
}

/** Resolve a URL found in a style or TileJSON document against the document it was found in */
export function resolveURL(str: string, base: URL): string {
    if (/^https?:\/\//i.test(str)) return str;

    if (/^[a-z][a-z0-9+.-]*:/i.test(str)) {
        throw new Err(400, null, `Unsupported URL: ${str}`);
    }

    return String(new URL(str, base))
        .replace(/%7B/gi, '{')
        .replace(/%7D/gi, '}');
}

function spriteURL(sprite: string, base: URL, ext: string): string {
    const url = new URL(resolveURL(sprite, base));
    url.pathname = `${url.pathname}${ext}`;
    return String(url);
}

async function loadSprite(
    sprite: string,
    opts: { url: URL; load: StyleLoader },
): Promise<SpriteSheet> {
    const [json, png] = await Promise.all([
        opts.load(spriteURL(sprite, opts.url, '.json')),
        opts.load(spriteURL(sprite, opts.url, '.png')),
    ]);

    const index: unknown = JSON.parse(json.toString('utf8'));
    if (!isObject(index)) throw new Error('sprite index is not an object');

    const { data, info } = await Sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

    const images: SpriteSheet['images'] = new Map();
    for (const [name, entry] of Object.entries(index)) {
        if (!isObject(entry)) continue;

        const { x, y, width, height } = entry;
        if (
            !Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(width) || !Number.isInteger(height)
            || (x as number) < 0 || (y as number) < 0 || (width as number) < 1 || (height as number) < 1
            || (x as number) + (width as number) > info.width
            || (y as number) + (height as number) > info.height
        ) continue;

        try {
            Sprites.validateName(name);
        } catch {
            continue;
        }

        images.set(name, { x: x as number, y: y as number, width: width as number, height: height as number });
    }

    return { data, width: info.width, height: info.height, channels: info.channels, images };
}

/** Drop layers the MapLibre style spec rejects, or that reuse an earlier layer's id */
function validLayers(layers: Json[], sourceId: string, warnings: string[]): Json[] {
    const ids = new Set<unknown>();
    const invalid: string[] = [];

    const valid = layers.filter((layer) => {
        const errors = ids.has(layer.id)
            ? [{ message: 'duplicate layer id' }]
            : validateStyleMin({
                    version: 8,
                    glyphs: '/fonts/{fontstack}/{range}.pbf',
                    sources: { [sourceId]: { type: 'vector' } } as StyleSpecification['sources'],
                    layers: [layer] as StyleSpecification['layers'],
                });

        if (!errors.length) {
            ids.add(layer.id);
            return true;
        }

        invalid.push(`Layer "${String(layer.id)}" was skipped: ${errors[0].message.replace(/^layers\[0\]\.?:?\s*/, '')}`);
        return false;
    });

    warnings.push(...invalid.slice(0, MAX_LAYER_WARNINGS));
    if (invalid.length > MAX_LAYER_WARNINGS) {
        warnings.push(`${invalid.length - MAX_LAYER_WARNINGS} more layers were skipped as invalid`);
    }

    return valid;
}

/** Only resolve to an Iconset image when the evaluated name is one the sprite provides */
function guarded(expression: unknown, scope: Scope): unknown {
    scope.dynamic = true;

    return [
        'case',
        ['in', expression, ['literal', [...scope.names]]],
        ['concat', `${scope.uid}:`, expression],
        '',
    ];
}

/** Point a sprite image reference at its `<iconset uid>:<icon name>` equivalent */
function scoped(value: unknown, scope: Scope): unknown {
    if (typeof value === 'string') {
        if (!value.includes('{')) {
            if (!scope.names.has(value)) return value;

            scope.used.add(value);
            return `${scope.uid}:${value}`;
        }

        const parts = value
            .split(/(\{[^}]+\})/)
            .filter(part => part.length)
            .map(part => part.startsWith('{') ? ['get', part.slice(1, -1)] : part);

        return guarded(['concat', ...parts], scope);
    }

    if (Array.isArray(value)) {
        const [op, ...args] = value;

        if (op === 'image') {
            return [op, scoped(args[0], scope)];
        } else if (op === 'coalesce') {
            return [op, ...args.map(arg => scoped(arg, scope))];
        } else if (op === 'match') {
            return [op, args[0], ...args.slice(1).map((arg, i, rest) => {
                return i % 2 === 1 || i === rest.length - 1 ? scoped(arg, scope) : arg;
            })];
        } else if (op === 'case') {
            return [op, ...args.map((arg, i) => {
                return i % 2 === 1 || i === args.length - 1 ? scoped(arg, scope) : arg;
            })];
        } else if (op === 'step') {
            return [op, ...args.map((arg, i) => i % 2 === 1 ? scoped(arg, scope) : arg)];
        }

        return guarded(value, scope);
    }

    if (isObject(value) && Array.isArray(value.stops)) {
        return {
            ...value,
            stops: value.stops.map(stop => Array.isArray(stop) ? [stop[0], scoped(stop[1], scope)] : stop),
        };
    }

    return value;
}

/**
 * Reduce a MapLibre Style document to the single vector source a Basemap can serve:
 * the layers drawn from it, and an Iconset of the sprite images those layers reference
 * as `<iconset uid>:<icon name>`
 */
export async function importStyleJSON(
    doc: StyleDocument,
    opts: {
        url: URL;
        load: StyleLoader;
        uid?: string;
    },
): Promise<{
    name?: string;
    source: Json;
    style: Static<typeof BasemapStyle>;
    iconset?: Static<typeof BasemapImportIconset>;
    warnings: string[];
}> {
    const warnings: string[] = [];
    const name = typeof doc.name === 'string' && doc.name.trim().length ? doc.name.trim() : undefined;

    const counts = new Map<string, number>();
    for (const layer of doc.layers) {
        if (!isObject(layer) || typeof layer.source !== 'string') continue;
        counts.set(layer.source, (counts.get(layer.source) ?? 0) + 1);
    }

    const vector = Object.entries(doc.sources)
        .filter((entry): entry is [string, Json] => isObject(entry[1]) && entry[1].type === 'vector')
        .sort((a, b) => (counts.get(b[0]) ?? 0) - (counts.get(a[0]) ?? 0));

    if (!vector.length) throw new Err(400, null, 'StyleJSON does not contain a vector source');

    const [sourceId, source] = vector[0];

    const skipped = new Set<string>();
    let layers = doc.layers.filter(isObject).filter((layer) => {
        if (layer.type === 'background' || layer.source === sourceId) return true;
        if (typeof layer.source === 'string') skipped.add(layer.source);
        return false;
    });

    if (skipped.size) {
        warnings.push(`Layers drawn from ${[...skipped].join(', ')} were skipped - only the "${sourceId}" source is imported`);
    }

    layers = layers.map((layer) => {
        if (!isObject(layer.layout) || !('text-field' in layer.layout)) return layer;

        return { ...layer, layout: { ...layer.layout, 'text-font': FONTSTACK } };
    });

    let sprite: string | undefined;
    if (typeof doc.sprite === 'string') {
        sprite = doc.sprite;
    } else if (Array.isArray(doc.sprite)) {
        const entries = doc.sprite.filter(isObject);
        const entry = entries.find(e => e.id === 'default') ?? entries[0];
        if (entry && typeof entry.url === 'string') sprite = entry.url;
        if (entries.length > 1) warnings.push('Only a single sprite is imported - images from additional sprites will be missing');
    }

    let sheet: SpriteSheet | undefined;
    if (sprite) {
        try {
            sheet = await loadSprite(sprite, opts);
        } catch (err) {
            warnings.push(`Sprite could not be loaded: ${err instanceof Error ? err.message : String(err)}`);
        }
    }

    layers = validLayers(layers, sourceId, warnings);

    let iconset: Static<typeof BasemapImportIconset> | undefined;

    if (sheet && sheet.images.size) {
        const scope: Scope = {
            uid: opts.uid ?? randomUUID(),
            names: new Set(sheet.images.keys()),
            used: new Set(),
            dynamic: false,
        };

        layers = layers.map((layer) => {
            const renamed: Json = { ...layer };

            for (const [group, property] of IMAGE_PROPERTIES) {
                const props = renamed[group];
                if (!isObject(props) || !(property in props)) continue;

                renamed[group] = { ...props, [property]: scoped(props[property], scope) };
            }

            return renamed;
        });

        const icons: Array<Static<typeof BasemapImportIcon>> = [];
        for (const icon of [...(scope.dynamic ? scope.names : scope.used)].sort((a, b) => a.localeCompare(b))) {
            const { x, y, width, height } = sheet.images.get(icon)!;

            const png = await Sharp(sheet.data, {
                raw: { width: sheet.width, height: sheet.height, channels: sheet.channels },
            })
                .extract({ left: x, top: y, width, height })
                .png()
                .toBuffer();

            icons.push({
                name: icon,
                format: '.png',
                iconset: scope.uid,
                path: `${scope.uid}/${icon}`,
                data: `data:image/png;base64,${png.toString('base64')}`,
                type2525b: null,
            });
        }

        if (icons.length) {
            iconset = {
                uid: scope.uid,
                version: 1,
                name: name ?? sourceId,
                skip_resize: true,
                icons,
            };
        }
    }

    return {
        name,
        source,
        style: {
            version: 8,
            name,
            sources: { [sourceId]: { type: 'vector' } },
            layers,
        },
        iconset,
        warnings,
    };
}
