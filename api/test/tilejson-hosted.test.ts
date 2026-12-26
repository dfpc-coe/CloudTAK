import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedTileURL } from '../stateless/lib/tilejson.js';

const pmtiles = 'https://tiles.map.example.test';

test('hostedTileURL: PMTiles hostname elsewhere in an external URL is not hosted', () => {
    for (const url of [
        'https://attacker.test/tiles.map.example.test/{z}/{x}/{y}.png',
        'https://attacker-tiles.map.example.test/{z}/{x}/{y}.png',
        'https://tiles.map.example.test.attacker.test/{z}/{x}/{y}.png',
        'https://attacker.test/t?z={z}&x={x}&y={y}&src=tiles.map.example.test',
        'https://tiles.map.example.test@attacker.test/{z}/{x}/{y}.png',
        'https://attacker.test/{z}/{x}/{y}.png#tiles.map.example.test',
        'tiles.map.example.test/{z}/{x}/{y}',
    ]) {
        assert.equal(hostedTileURL(url, pmtiles), null, url);
    }
});

test('hostedTileURL: URL on the PMTiles host is moved onto the configured origin', () => {
    assert.equal(
        hostedTileURL('https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}', pmtiles),
        'https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}',
    );
    assert.equal(
        hostedTileURL('http://user:pass@tiles.map.example.test:8443/tiles/public/a/tiles/{z}/{x}/{y}?v=1', pmtiles),
        'https://tiles.map.example.test/tiles/public/a/tiles/{z}/{x}/{y}?v=1',
    );
});
