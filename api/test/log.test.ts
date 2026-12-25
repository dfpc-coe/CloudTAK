import test from 'node:test';
import assert from 'node:assert';
import { redactURL } from '../common/log.js';

test('redactURL', () => {
    assert.equal(redactURL('/api/profile'), '/api/profile');
    assert.equal(redactURL('/api/profile?limit=1'), '/api/profile?limit=1');
    assert.equal(redactURL('/api/profile?token=abc.def-ghi'), '/api/profile?token=[REDACTED]');
    assert.equal(redactURL('/api?connection=1&token=abc&format=raw'), '/api?connection=1&token=[REDACTED]&format=raw');
    assert.equal(redactURL('/api?token=abc&TOKEN=def'), '/api?token=[REDACTED]&TOKEN=[REDACTED]');
    assert.equal(redactURL('/api?mytoken=abc'), '/api?mytoken=abc');
});
