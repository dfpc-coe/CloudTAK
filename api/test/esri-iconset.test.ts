import test from 'node:test';
import assert from 'node:assert';
import Sharp from 'sharp';
import StyleJSON from 'esri-dump/dist/lib/stylejson.js';
import { esriIconset } from '../stateless/lib/esri/iconset.js';
import { BasemapProtocol } from '../stateless/lib/interface-basemap.js';
import Sprites from '../stateless/lib/sprites.js';

async function png(width: number, height: number): Promise<Buffer> {
    return await Sharp({
        create: { width, height, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 1 } },
    }).png().toBuffer();
}

test('esriIconset - style without images keeps its layers', async () => {
    const style = StyleJSON({
        name: 'Roads',
        geometryType: 'esriGeometryPolyline',
        drawingInfo: {
            renderer: { type: 'simple', symbol: { type: 'esriSLS', style: 'esriSLSSolid', color: [255, 0, 0, 255], width: 1 } },
        },
    });

    const res = await esriIconset(style, { name: 'Roads' });

    assert.equal(res.iconset, undefined);
    assert.deepEqual(res.warnings, []);
    assert.deepEqual(res.style.layers, style.layers);
});

test('esriIconset - picture & generated markers become icons', async () => {
    const style = StyleJSON({
        name: 'Stations',
        geometryType: 'esriGeometryPoint',
        drawingInfo: {
            renderer: {
                type: 'uniqueValue',
                field1: 'kind',
                defaultSymbol: { type: 'esriSMS', style: 'esriSMSDiamond', color: [0, 0, 255, 255], size: 9 },
                uniqueValueInfos: [{
                    value: 'fire',
                    symbol: {
                        type: 'esriPMS',
                        url: 'fire',
                        contentType: 'image/png',
                        imageData: (await png(64, 64)).toString('base64'),
                        width: 12,
                        height: 12,
                    },
                }, {
                    value: 'police',
                    symbol: { type: 'esriPMS', url: 'police', contentType: 'image/png', width: 15, height: 15 },
                }],
            },
        },
    }, { url: 'https://example.com/arcgis/rest/services/Stations/FeatureServer/0' });

    const sprites = style.metadata!['esri:sprites'] as Array<{ id: string }>;
    assert.equal(sprites.length, 3);

    const requested: string[] = [];
    const res = await esriIconset(style, {
        name: 'Stations',
        uid: 'test-uid',
        load: async (url) => {
            requested.push(url);
            return await png(40, 40);
        },
    });

    assert.deepEqual(requested, ['https://example.com/arcgis/rest/services/Stations/FeatureServer/0/images/police']);

    assert.ok(res.iconset);
    assert.equal(res.iconset.uid, 'test-uid');
    assert.equal(res.iconset.name, 'Stations');
    assert.equal(res.iconset.version, 1);
    assert.deepEqual(res.iconset.icons.map(icon => icon.name), sprites.map(sprite => sprite.id).sort());

    for (const icon of res.iconset.icons) {
        assert.equal(icon.iconset, 'test-uid');
        assert.equal(icon.path, `test-uid/${icon.name}`);
        assert.equal(icon.type2525b, null);

        await Sprites.validate({ name: `${icon.name}${icon.format}`, data: icon.data });
    }

    const fire = res.iconset.icons.find(icon => icon.name.startsWith('esri-fire-'));
    assert.ok(fire);
    assert.equal(fire.format, '.png');
    const meta = await Sharp(Buffer.from(fire.data.split(',')[1], 'base64')).metadata();
    assert.deepEqual([meta.width, meta.height], [16, 16]);

    const marker = res.iconset.icons.find(icon => icon.name.startsWith('esri-marker-'));
    assert.ok(marker);
    assert.equal(marker.format, '.svg');
    assert.ok(marker.data.startsWith('data:image/svg+xml;base64,'));

    assert.equal(res.style.metadata?.['esri:sprites'], undefined);

    const images = JSON.stringify(res.style.layers.map(layer => (layer as { layout?: Record<string, unknown> }).layout?.['icon-image']));
    for (const sprite of sprites) {
        assert.ok(images.includes(`"test-uid:${sprite.id}"`), `style references test-uid:${sprite.id}`);
        assert.ok(!images.includes(`"${sprite.id}"`), `style no longer references ${sprite.id}`);
    }

    BasemapProtocol.isValidStyle('vector', res.style.layers);
});

test('esriIconset - images that fail to load are dropped with a warning', async () => {
    const style = StyleJSON({
        name: 'Stations',
        geometryType: 'esriGeometryPoint',
        drawingInfo: {
            renderer: {
                type: 'simple',
                symbol: { type: 'esriPMS', url: 'police', contentType: 'image/png', width: 15, height: 15 },
            },
        },
    }, { url: 'https://example.com/arcgis/rest/services/Stations/FeatureServer/0' });

    const res = await esriIconset(style, {
        name: 'Stations',
        load: async () => {
            throw new Error('HTTP 404');
        },
    });

    assert.equal(res.iconset, undefined);
    assert.equal(res.style.metadata?.['esri:sprites'], undefined);
    assert.equal(res.style.metadata?.['esri:warnings'], undefined);
    assert.deepEqual(res.warnings, [
        `Image ${(style.metadata!['esri:sprites'] as Array<{ id: string }>)[0].id} could not be loaded: HTTP 404`,
    ]);
});
