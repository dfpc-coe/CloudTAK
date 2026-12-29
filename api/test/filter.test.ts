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

test('Filter: Query that errors on a feature withholds the feature', async () => {
    const query = '$number(properties.remarks) > 100 or properties.callsign = "SECRET-1"';
    const cot = async (callsign: string, remarks: string) => CoTParser.from_geojson({
        type: 'Feature',
        properties: { callsign, remarks },
        geometry: { type: 'Point', coordinates: [0, 0] },
    });

    assert.equal(await Filter.test({ queries: [{ query }] }, await cot('SECRET-1', '50')), true);
    assert.equal(await Filter.test({ queries: [{ query }] }, await cot('SECRET-1', 'fast')), true);
    assert.equal(await Filter.test({ queries: [{ query }] }, await cot('ALPHA-1', '50')), false);
    assert.ok(!Filter.suspended.has(query));
    assert.ok(Filter.errored.has(query));

    Filter.errored.clear();
});

test('Filter: Query that errors withholds the feature when an earlier query did not match', async () => {
    const cot = await CoTParser.from_geojson({
        type: 'Feature',
        properties: { callsign: 'ALPHA-1', remarks: 'fast' },
        geometry: { type: 'Point', coordinates: [0, 0] },
    });

    assert.equal(await Filter.test({
        queries: [
            { query: 'properties.callsign = "OTHER"' },
            { query: '$number(properties.remarks) > 100' },
        ],
    }, cot), true);

    Filter.errored.clear();
});
