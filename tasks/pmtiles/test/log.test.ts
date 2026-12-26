import test from 'node:test';
import assert from 'node:assert';
import express from 'express';
import morgan from 'morgan';
import { logFormat, redactURL } from '../lib/log.js';

test('Log: redactURL', () => {
    assert.equal(redactURL('/tiles/public/a/tiles/1/2/3.mvt'), '/tiles/public/a/tiles/1/2/3.mvt');
    assert.equal(redactURL('/tiles/a?token=abc.def-ghi'), '/tiles/a?token=[REDACTED]');
    assert.equal(redactURL('/tiles/a?layer=1&token=abc&format=png'), '/tiles/a?layer=1&token=[REDACTED]&format=png');
    assert.equal(redactURL('/tiles/a?mytoken=abc'), '/tiles/a?mytoken=abc');
});

test('Log: logFormat matches combined with the token redacted', async () => {
    const lines: Record<string, string[]> = { combined: [], redacted: [] };
    const app = express();
    app.use(morgan('combined', { stream: { write: (line) => { lines.combined.push(line.trim()); } } }));
    app.use(morgan(logFormat, { stream: { write: (line) => { lines.redacted.push(line.trim()); } } }));
    app.get('/tiles/a', (req, res) => { res.json({}); });

    const srv = app.listen(0);
    try {
        const { port } = srv.address() as { port: number };
        await fetch(`http://127.0.0.1:${port}/tiles/a?layer=1`, { headers: { Referer: 'http://example.com/' } });
        await fetch(`http://127.0.0.1:${port}/tiles/a?token=SECRET&layer=1`, { headers: { Referer: 'http://example.com/?token=SECRET' } });
        await fetch(`http://127.0.0.1:${port}/missing?token=SECRET`);
    } finally {
        await new Promise((resolve) => srv.close(resolve));
    }

    assert.equal(lines.redacted.length, 3);
    assert.equal(lines.redacted[0], lines.combined[0]);
    assert.equal(lines.redacted[1], lines.combined[1].replaceAll('SECRET', '[REDACTED]'));
    assert.equal(lines.redacted[2], lines.combined[2].replaceAll('SECRET', '[REDACTED]'));
    assert.ok(lines.combined[1].includes('SECRET'));
    assert.ok(!lines.redacted.join('\n').includes('SECRET'));
});
