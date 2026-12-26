import test from 'node:test';
import assert from 'node:assert';
import Config from '../common/config.js';

test('Config.env - refuses to start without a SigningSecret', async () => {
    delete process.env.SigningSecret;

    await assert.rejects(Config.env({
        silent: true,
        postgres: 'postgres://localhost:1/unused',
        noevents: true,
        noetlevents: true,
        nocache: true,
    }), /SigningSecret env must be set/);
});
