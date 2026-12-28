import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import Shapefile from '../src/transforms/shapefile.js';
import Geodatabase from '../src/transforms/geodatabase.js';
import GDALTranslate from '../src/transforms/translate.js';
import { run, shareWorkDir } from '../src/utils.js';
import type { Message, LocalMessage } from '../src/types.js';

const RASTER = path.resolve(import.meta.dirname, 'fixtures/transform-raster');

function ogrVRT(target: string): string {
    return `<OGRVRTDataSource><OGRVRTLayer name="x">
  <SrcDataSource>CSV:${target}</SrcDataSource>
  <OpenOptions><OOI key="HEADERS">NO</OOI></OpenOptions>
  <SrcLayer>${path.parse(target).name}</SrcLayer>
</OGRVRTLayer></OGRVRTDataSource>`;
}

function rasterVRT(source: string): string {
    return `<VRTDataset rasterXSize="1" rasterYSize="1"><VRTRasterBand dataType="Byte" band="1"><SimpleSource>`
        + `<SourceFilename>${source}</SourceFilename><SourceBand>1</SourceBand>`
        + `</SimpleSource></VRTRasterBand></VRTDataset>`;
}

test('GDAL input hardening', async (t) => {
    const tmpdir = await fs.promises.mkdtemp('/tmp/gdal-hardening-test-');
    shareWorkDir(tmpdir);
    const secret = path.join(tmpdir, 'secret.txt');
    await fs.promises.writeFile(secret, 'canary-value,1\n');

    const requests: string[] = [];
    const listener = new Worker(`
        const http = require('node:http');
        const { parentPort } = require('node:worker_threads');
        const server = http.createServer((req, res) => {
            parentPort.postMessage({ url: req.url });
            res.statusCode = 404;
            res.end();
        });
        server.listen(0, '127.0.0.1', () => parentPort.postMessage({ port: server.address().port }));
    `, { eval: true });
    const port = await new Promise<number>((resolve) => {
        listener.on('message', (msg: { port?: number; url?: string }) => {
            if (msg.port) resolve(msg.port);
            if (msg.url) requests.push(msg.url);
        });
    });
    const remote = `/vsicurl/http://127.0.0.1:${port}/x.tif`;
    const settle = () => new Promise(resolve => setTimeout(resolve, 100));

    t.after(async () => {
        await listener.terminate();
        await fs.promises.rm(tmpdir, { recursive: true, force: true });
    });

    await t.test('OGR VRT named .shp is not followed', async () => {
        const dir = path.join(tmpdir, 'shp');
        await fs.promises.mkdir(dir);
        await fs.promises.writeFile(path.join(dir, 'a.shp'), ogrVRT(secret));
        for (const ext of ['.dbf', '.shx', '.prj']) await fs.promises.writeFile(path.join(dir, `a${ext}`), 'x');

        const transform = new Shapefile({} as Message, {
            tmpdir: dir, name: 'a.shp', ext: '.shp', id: 'a', raw: path.join(dir, 'a.shp'),
        } as LocalMessage);

        await assert.rejects(() => transform.convert());
        assert.ok(!fs.existsSync(path.join(dir, 'a.geojsonld')), 'no output should be produced');
    });

    await t.test('OGR VRT named .shp inside a .gdb is not followed', async () => {
        const dir = path.join(tmpdir, 'a.gdb');
        await fs.promises.mkdir(dir);
        await fs.promises.writeFile(path.join(dir, 'a.shp'), ogrVRT(secret));
        for (const ext of ['.dbf', '.shx', '.prj']) await fs.promises.writeFile(path.join(dir, `a${ext}`), 'x');

        const transform = new Geodatabase({} as Message, {
            tmpdir, name: 'a.gdb', ext: '.gdb', id: 'gdb', raw: dir,
        } as LocalMessage);

        await assert.rejects(() => transform.convert());
        assert.ok(!fs.existsSync(path.join(tmpdir, 'gdb.geojsonld')), 'no output should be produced');
    });

    await t.test('raster VRT named .tif is not followed', async () => {
        const dir = path.join(tmpdir, 'tif');
        await fs.promises.mkdir(dir);
        await fs.promises.writeFile(path.join(dir, 'a.tif'), rasterVRT(remote));

        const transform = new GDALTranslate({} as Message, {
            tmpdir: dir, name: 'a.tif', ext: '.tif', id: 'a', raw: path.join(dir, 'a.tif'),
        } as LocalMessage);

        await assert.rejects(() => transform.convert());
        await settle();
        assert.deepEqual(requests, [], 'no outbound request should be made');
    });

    await t.test('VRT sidecars of a real GeoTIFF are not followed', async () => {
        const dir = path.join(tmpdir, 'sidecar');
        await fs.promises.mkdir(dir);
        const fixture = fs.readdirSync(RASTER, { recursive: true, withFileTypes: true })
            .find(entry => entry.isFile() && /\.tiff?$/i.test(entry.name));
        assert.ok(fixture, 'a GeoTIFF fixture is required');
        const input = path.join(dir, 'a.tif');
        await fs.promises.copyFile(path.join(fixture.parentPath, fixture.name), input);
        for (const ext of ['.ovr', '.msk']) await fs.promises.writeFile(`${input}${ext}`, rasterVRT(remote));

        const transform = new GDALTranslate({} as Message, {
            tmpdir: dir, name: 'a.tif', ext: '.tif', id: 'a', raw: input,
        } as LocalMessage);

        await transform.convert().catch(() => undefined);
        await settle();
        assert.deepEqual(requests, [], 'no outbound request should be made');
    });

    await t.test('run() cannot have its GDAL restrictions overridden', () => {
        const out = run('gdal', ['raster', 'info', '--formats'], { env: { GDAL_SKIP: '' } });
        assert.ok(!/^\s*VRT /m.test(out), 'VRT driver should be skipped');
    });

    await t.test('run() does not pass the worker environment to child processes', () => {
        process.env.SigningSecret = 'env-test-secret';
        process.env.AWS_SECRET_ACCESS_KEY = 'env-test-key';
        try {
            const out = run(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))']);
            const env = JSON.parse(out) as Record<string, string>;
            assert.equal(env.SigningSecret, undefined);
            assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
            assert.ok(!out.includes('env-test-'));
            assert.equal(env.PATH, process.env.PATH);
        } finally {
            delete process.env.SigningSecret;
            delete process.env.AWS_SECRET_ACCESS_KEY;
        }
    });
});
