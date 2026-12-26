import test from 'node:test';
import assert from 'node:assert';
import Filter from '../common/filter.js';
import { CoTParser } from '@tak-ps/node-cot';

test('Filter: Basic Point', async () => {
    const filter = await Filter.test({
        queries: [{
            query: 'properties.callsign = "TEST"',
        }],
    }, await CoTParser.from_geojson({
        type: 'Feature',
        properties: {},
        geometry: {
            type: 'Point',
            coordinates: [0, 0],
        },
    }));

    assert.equal(filter, false);
});

test('Filter: Callsign Match', async () => {
    const filter = await Filter.test({
        queries: [{
            query: 'properties.callsign = "TEST"',
        }],
    }, await CoTParser.from_geojson({
        type: 'Feature',
        properties: {
            callsign: 'TEST',
        },
        geometry: {
            type: 'Point',
            coordinates: [0, 0],
        },
    }));

    assert.equal(filter, true);
});

test('Filter: Non-terminating query is suspended and withholds the feature', async () => {
    const query = '($f:=function($x){$f($x)};$f(1))';
    const cot = await CoTParser.from_geojson({
        type: 'Feature',
        properties: { callsign: 'TEST' },
        geometry: { type: 'Point', coordinates: [0, 0] },
    });

    let start = Date.now();
    assert.equal(await Filter.test({ queries: [{ query }] }, cot), true);
    assert.ok(Date.now() - start < 1000);
    assert.ok(Filter.suspended.has(query));

    start = Date.now();
    assert.equal(await Filter.test({ queries: [{ query }] }, cot), true);
    assert.ok(Date.now() - start < 50);

    Filter.suspended.clear();
});

test('Filter: Backtracking regular expression is matched in linear time', async () => {
    const cot = await CoTParser.from_geojson({
        type: 'Feature',
        properties: { callsign: 'TEST' },
        geometry: { type: 'Point', coordinates: [0, 0] },
    });

    const start = Date.now();
    assert.equal(await Filter.test({
        queries: [{ query: '$contains("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!", /^(a+)+$/)' }],
    }, cot), false);
    assert.ok(Date.now() - start < 1000);
    assert.equal(Filter.suspended.size, 0);

    assert.equal(await Filter.test({
        queries: [{ query: '$contains(properties.callsign, /^te(s)t$/i)' }],
    }, cot), true);
});

test('Filter: Validate rejects unsupported regular expressions', () => {
    assert.equal(Filter.validate({ queries: [{ query: '$contains(properties.callsign, /^TEST/)' }] }), true);
    assert.throws(() => Filter.validate({ queries: [{ query: '$contains(properties.callsign, /(a)\\1/)' }] }), /Unsupported regular expression/);
});
