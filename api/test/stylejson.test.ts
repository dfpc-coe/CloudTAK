import test from 'node:test';
import assert from 'node:assert';
import Sharp from 'sharp';
import { importStyleJSON, isStyleJSON, resolveURL } from '../stateless/lib/stylejson.js';
import type { StyleDocument } from '../stateless/lib/stylejson.js';
import { BasemapProtocol } from '../stateless/lib/interface-basemap.js';

const url = new URL('https://example.com/styles/topo/style.json?key=abc');

async function loader(requested: string[] = []): Promise<(target: string) => Promise<Buffer>> {
    const png = await Sharp({
        create: { width: 24, height: 8, channels: 4, background: { r: 0, g: 255, b: 0, alpha: 1 } },
    }).png().toBuffer();

    return async (target: string) => {
        requested.push(target);

        if (new URL(target).pathname.endsWith('.json')) {
            return Buffer.from(JSON.stringify({
                hut: { x: 0, y: 0, width: 8, height: 8 },
                peak_11: { x: 8, y: 0, width: 8, height: 8 },
                '../escape': { x: 16, y: 0, width: 8, height: 8 },
                overflow: { x: 20, y: 0, width: 8, height: 8 },
            }));
        }

        return png;
    };
}

function doc(layers: Array<unknown>, extra: Record<string, unknown> = {}): StyleDocument {
    return {
        version: 8,
        sources: { topo: { type: 'vector', tiles: ['https://example.com/{z}/{x}/{y}.pbf'] } },
        layers,
        ...extra,
    };
}

test('isStyleJSON', () => {
    assert.equal(isStyleJSON(doc([])), true);
    assert.equal(isStyleJSON({ tilejson: '3.0.0', tiles: [] }), false);
    assert.equal(isStyleJSON([]), false);
});

test('resolveURL', () => {
    assert.equal(resolveURL('https://a.example.com/{z}/{x}/{y}.pbf', url), 'https://a.example.com/{z}/{x}/{y}.pbf');
    assert.equal(resolveURL('../tiles/{z}/{x}/{y}.pbf', url), 'https://example.com/styles/tiles/{z}/{x}/{y}.pbf');
    assert.throws(() => resolveURL('mapbox://mapbox.mapbox-streets-v8', url), /Unsupported URL/);
});

test('importStyleJSON - requires a vector source', async () => {
    await assert.rejects(importStyleJSON({
        version: 8,
        sources: { sat: { type: 'raster', tiles: [] } },
        layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
    }, { url, load: await loader() }), /vector source/);
});

test('importStyleJSON - style without a sprite keeps image references', async () => {
    const res = await importStyleJSON(doc([
        { id: 'poi', type: 'symbol', source: 'topo', 'source-layer': 'poi', layout: { 'icon-image': 'hut' } },
    ]), { url, load: await loader() });

    assert.equal(res.iconset, undefined);
    assert.deepEqual(res.warnings, []);
    assert.deepEqual((res.style.layers[0] as { layout: unknown }).layout, { 'icon-image': 'hut' });
});

test('importStyleJSON - picks the most used vector source', async () => {
    const res = await importStyleJSON({
        version: 8,
        name: ' Topo ',
        sources: {
            minor: { type: 'vector', url: 'https://example.com/minor.json' },
            major: { type: 'vector', url: 'https://example.com/major.json' },
        },
        layers: [
            { id: 'a', type: 'line', source: 'minor', 'source-layer': 'a' },
            { id: 'b', type: 'line', source: 'major', 'source-layer': 'b' },
            { id: 'c', type: 'line', source: 'major', 'source-layer': 'c' },
        ],
    }, { url, load: await loader() });

    assert.equal(res.name, 'Topo');
    assert.equal(res.source.url, 'https://example.com/major.json');
    assert.deepEqual(res.style.layers.map(l => (l as { id: string }).id), ['b', 'c']);
    assert.deepEqual(res.warnings, ['Layers drawn from minor were skipped - only the "major" source is imported']);
});

test('importStyleJSON - literal sprite references become Iconset icons', async () => {
    const requested: string[] = [];

    const res = await importStyleJSON(doc([
        { id: 'poi', type: 'symbol', source: 'topo', 'source-layer': 'poi', layout: { 'icon-image': 'hut' } },
        {
            id: 'peak',
            type: 'symbol',
            source: 'topo',
            'source-layer': 'peak',
            layout: { 'icon-image': ['match', ['get', 'class'], 'hut', 'hut', 'peak', 'peak_11', 'unknown'] },
        },
        { id: 'park', type: 'fill', source: 'topo', 'source-layer': 'park', paint: { 'fill-pattern': 'hut' } },
    ], { sprite: '../sprite?key=abc' }), { url, uid: 'uid', load: await loader(requested) });

    assert.deepEqual(requested.sort(), [
        'https://example.com/styles/sprite.json?key=abc',
        'https://example.com/styles/sprite.png?key=abc',
    ]);

    assert.deepEqual(res.iconset?.icons.map(icon => icon.name), ['hut', 'peak_11']);
    assert.equal(res.iconset?.icons[0].path, 'uid/hut');

    const meta = await Sharp(Buffer.from(res.iconset!.icons[0].data.split(',')[1], 'base64')).metadata();
    assert.equal(meta.width, 8);
    assert.equal(meta.height, 8);

    const layers = res.style.layers as Array<{ layout?: Record<string, unknown>; paint?: Record<string, unknown> }>;
    assert.equal(layers[0].layout?.['icon-image'], 'uid:hut');
    assert.deepEqual(layers[1].layout?.['icon-image'], ['match', ['get', 'class'], 'hut', 'uid:hut', 'peak', 'uid:peak_11', 'unknown']);
    assert.equal(layers[2].paint?.['fill-pattern'], 'uid:hut');

    BasemapProtocol.isValidStyle('vector', res.style.layers);
});

test('importStyleJSON - dynamic sprite references are guarded and import every icon', async () => {
    const res = await importStyleJSON(doc([
        { id: 'poi', type: 'symbol', source: 'topo', 'source-layer': 'poi', layout: { 'icon-image': '{class}_11' } },
    ], { sprite: [{ id: 'default', url: 'https://example.com/sprite' }] }), { url, uid: 'uid', load: await loader() });

    assert.deepEqual(res.iconset?.icons.map(icon => icon.name), ['hut', 'peak_11']);

    const expression = ['concat', ['get', 'class'], '_11'];
    assert.deepEqual((res.style.layers[0] as { layout: Record<string, unknown> }).layout['icon-image'], [
        'case',
        ['in', expression, ['literal', ['hut', 'peak_11']]],
        ['concat', 'uid:', expression],
        '',
    ]);

    BasemapProtocol.isValidStyle('vector', res.style.layers);
});

test('importStyleJSON - sprite failures are reported as warnings', async () => {
    const res = await importStyleJSON(doc([
        { id: 'poi', type: 'symbol', source: 'topo', 'source-layer': 'poi', layout: { 'icon-image': 'hut', 'text-field': ['get', 'name'] } },
    ], { sprite: 'https://example.com/sprite' }), {
        url,
        load: async () => { throw new Error('HTTP 404'); },
    });

    assert.equal(res.iconset, undefined);
    assert.deepEqual(res.warnings, ['Sprite could not be loaded: HTTP 404']);
    assert.deepEqual((res.style.layers[0] as { layout: Record<string, unknown> }).layout['text-font'], ['Open Sans Bold']);
});

test('importStyleJSON - layers the style spec rejects are skipped with a warning', async () => {
    const invalid = Array.from({ length: 7 }, (_, i) => {
        return { id: `bad-${i}`, type: 'line', source: 'topo', 'source-layer': 'road', paint: { 'line-colour': '#000' } };
    });

    const res = await importStyleJSON(doc([
        { id: 'water', type: 'fill', source: 'topo', 'source-layer': 'water', paint: { 'fill-color': '#00f' } },
        { id: 'water', type: 'line', source: 'topo', 'source-layer': 'water' },
        { id: 'sky', type: 'sky', source: 'topo' },
        ...invalid,
    ]), { url, load: await loader() });

    assert.deepEqual(res.style.layers.map(l => (l as { id: string }).id), ['water']);
    assert.equal(res.warnings.length, 6);
    assert.equal(res.warnings[0], 'Layer "water" was skipped: duplicate layer id');
    assert.match(res.warnings[1], /^Layer "sky" was skipped: /);
    assert.match(res.warnings[2], /^Layer "bad-0" was skipped: .*line-colour/);
    assert.equal(res.warnings[5], '4 more layers were skipped as invalid');

    BasemapProtocol.isValidStyle('vector', res.style.layers);
});
