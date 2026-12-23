import test from 'node:test';
import assert from 'node:assert';
import { clientVersion, clientSatisfies } from '../stateless/lib/client.js';

test('clientVersion', () => {
    assert.equal(clientVersion({ headers: {} }), null);
    assert.equal(clientVersion({ headers: { 'x-requested-with': 'XMLHttpRequest' } }), null);
    assert.equal(clientVersion({ headers: { 'x-requested-with': 'CloudTAK/nope' } }), null);
    assert.equal(clientVersion({ headers: { 'x-requested-with': 'CloudTAK/14.21.0' } }), '14.21.0');
});

test('clientSatisfies', () => {
    assert.equal(clientSatisfies({ headers: {} }, '>=14.21.0'), false);
    assert.equal(clientSatisfies({ headers: { 'x-requested-with': 'CloudTAK/14.20.0' } }, '>=14.21.0'), false);
    assert.equal(clientSatisfies({ headers: { 'x-requested-with': 'CloudTAK/15.0.0' } }, '>=14.21.0'), true);
});
