import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPMTiles } from '../src/sniff.js';
import { childIdentity, openRegular, readFile, readStream, run, shareWorkDir, useSlot } from '../src/utils.js';

test('Tool output is only read from regular files', async (t) => {
    const tmpdir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-test-'));
    t.after(() => fs.rmSync(tmpdir, { recursive: true, force: true }));

    const target = path.join(tmpdir, 'target.pmtiles');
    const link = path.join(tmpdir, 'link.pmtiles');
    fs.writeFileSync(target, 'PMTiles\x03 content');
    fs.symlinkSync(target, link);

    await t.test('a regular file is read', async () => {
        assert.equal(readFile(target).toString(), 'PMTiles\x03 content');
        assert.equal(await isPMTiles(target), true);

        const chunks: Buffer[] = [];
        for await (const chunk of readStream(target)) chunks.push(chunk as Buffer);
        assert.equal(Buffer.concat(chunks).toString(), 'PMTiles\x03 content');
    });

    await t.test('a symbolic link is refused', async () => {
        assert.throws(() => openRegular(link), /ELOOP/);
        assert.throws(() => readFile(link), /ELOOP/);
        assert.throws(() => readStream(link), /ELOOP/);
        assert.equal(await isPMTiles(link), false);
    });

    await t.test('a directory is refused', () => {
        assert.throws(() => openRegular(tmpdir), /Not a regular file/);
    });
});

test('run() kills a tool that exceeds its timeout', () => {
    assert.throws(
        () => run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeout: 500 }),
        /timed out/,
    );
});

test('Tools of one import cannot reach another', { skip: !process.env.CHILD_RUN_AS }, async (t) => {
    t.after(() => useSlot(0));

    const dirs = [0, 1].map((slot) => {
        useSlot(slot);
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sandbox-test-'));
        shareWorkDir(dir);
        fs.writeFileSync(path.join(dir, 'input.txt'), `slot-${slot}`);
        return dir;
    });
    t.after(() => dirs.forEach(dir => fs.rmSync(dir, { recursive: true, force: true })));

    await t.test('each slot runs as its own user', () => {
        useSlot(0);
        assert.equal(run('id', ['-u']).trim(), String(childIdentity()!.uid));
        useSlot(1);
        assert.equal(run('id', ['-u']).trim(), String(childIdentity()!.uid));
        assert.notEqual(childIdentity(0)!.uid, childIdentity(1)!.uid);
    });

    await t.test('a tool reads & writes its own working directory', () => {
        useSlot(0);
        assert.equal(run('cat', [path.join(dirs[0], 'input.txt')]), 'slot-0');
        run('touch', [path.join(dirs[0], 'output.txt')]);
        assert.ok(fs.existsSync(path.join(dirs[0], 'output.txt')));
    });

    await t.test('a tool cannot replace a file the worker placed', () => {
        useSlot(0);
        assert.throws(() => run('rm', [path.join(dirs[0], 'input.txt')]));
        assert.throws(() => run('sh', ['-c', `echo changed > ${path.join(dirs[0], 'input.txt')}`]));
        assert.equal(fs.readFileSync(path.join(dirs[0], 'input.txt'), 'utf8'), 'slot-0');
    });

    await t.test('a tool cannot enter the working directory of another slot', () => {
        useSlot(0);
        assert.throws(() => run('cat', [path.join(dirs[1], 'input.txt')]), /Permission denied/);
        assert.throws(() => run('ls', [dirs[1]]), /Permission denied/);
        assert.throws(() => run('touch', [path.join(dirs[1], 'planted.txt')]), /Permission denied/);
    });

    await t.test('a link left by a tool is not followed', () => {
        useSlot(0);
        const link = path.join(dirs[0], 'out.parquet');
        run('ln', ['-s', '/proc/1/environ', link]);
        assert.throws(() => readStream(link), /ELOOP/);
    });
});
