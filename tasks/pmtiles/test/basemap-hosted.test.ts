import test from 'node:test';
import assert from 'node:assert/strict';
import Basemap from '../lib/basemap.js';
import type { BasemapConfig } from '../lib/basemap.js';

process.env.PMTILES_URL = 'https://tiles.map.example.test';

function basemap(url: string): Basemap {
    return new Basemap({
        id: 7,
        name: 'Terrain',
        url,
        protocol: 'zxy',
        type: 'raster-dem',
        encoding: 'mapbox',
        minzoom: 0,
        maxzoom: 2,
    } as BasemapConfig);
}

const proxied = 'https://tiles.map.example.test/tiles/basemap/7/tiles/{z}/{x}/{y}?token=SESSION';

for (const [name, url] of Object.entries({
    'in the path': 'https://attacker.test/tiles.map.example.test/{z}/{x}/{y}.png',
    'as a host label suffix': 'https://attacker-tiles.map.example.test/{z}/{x}/{y}.png',
    'as a host label prefix': 'https://tiles.map.example.test.attacker.test/{z}/{x}/{y}.png',
    'in the query': 'https://attacker.test/t?z={z}&x={x}&y={y}&src=tiles.map.example.test',
    'as userinfo': 'https://tiles.map.example.test@attacker.test/{z}/{x}/{y}.png',
    'in the fragment': 'https://attacker.test/{z}/{x}/{y}.png#tiles.map.example.test',
})) {
    test(`Basemap: PMTiles hostname ${name} of an external URL is not hosted`, async () => {
        const b = basemap(url);

        assert.equal(b.hosted, false);
        assert.equal(b.tileURL('SESSION'), proxied);
        assert.deepEqual((await b.tilejson({ token: 'SESSION', upstreamToken: 'SESSION' })).tiles, [proxied]);
    });
}

test('Basemap: unparseable URL is not hosted', () => {
    assert.equal(basemap('tiles.map.example.test/{z}/{x}/{y}').hosted, false);
});

test('Basemap: URL on the PMTiles host is hosted', () => {
    const b = basemap('https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}');

    assert.equal(b.hosted, true);
    assert.equal(b.tileURL('SESSION'), 'https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}?token=SESSION');
    assert.equal(b.tileURL(), 'https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}');
});

test('Basemap: hosted URL is moved onto the configured PMTiles origin', () => {
    assert.equal(
        basemap('http://user:pass@tiles.map.example.test:8443/tiles/public/a/tiles/{z}/{x}/{y}?v=1').tileURL('SESSION'),
        'https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}?v=1&token=SESSION',
    );
    assert.equal(
        basemap('https://tiles.map.example.test\\@attacker.test/{z}/{x}/{y}').tileURL('SESSION'),
        'https://tiles.map.example.test/{z}/{x}/{y}?token=SESSION',
    );
});
