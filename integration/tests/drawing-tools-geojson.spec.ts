import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import type { TestInfo } from '@playwright/test';
import { test, expect } from '../lib/fixtures.ts';
import { emptySpot, type LngLat } from '../lib/geo.ts';
import {
    apiListProfileFeatures,
    cleanupProfileFeatures,
    newFeaturesAfterSettle,
    snapshotFeatureIds,
    waitForProfileFeature,
} from '../lib/features.ts';

type Geometry = { type: string; coordinates: unknown } | null;

const ZOOM = 14;
const tagOf = (info: TestInfo): string => `QA-TEST-DT-${/^DT-(\d+)/.exec(info.title)?.[1] ?? 'X'}`;

// GeoJSON built in the test and handed to the file input, like Quick Pic does with its image
const feature = (name: string, geometry: Geometry, props: Record<string, unknown> = {}, id?: string): Record<string, unknown> => ({
    type: 'Feature',
    ...(id ? { id } : {}),
    properties: { name, ...props },
    geometry,
});
const collection = (features: unknown[]): Record<string, unknown> => ({ type: 'FeatureCollection', features });
const upload = (name: string, body: unknown, ext = 'geojson'): { name: string; mimeType: string; buffer: Buffer } => ({
    name: `${name}.${ext}`,
    mimeType: ext === 'txt' ? 'text/plain' : 'application/geo+json',
    buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
});

const point = (spot: LngLat, dLng = 0, dLat = 0): Geometry => ({ type: 'Point', coordinates: [spot[0] + dLng, spot[1] + dLat] });

test.describe('GeoJSON Import', () => {
    // "Nothing was created" checks compare against an id snapshot, so keep these in order in one worker
    test.describe.configure({ mode: 'default' });

    let before = new Set<string>();
    let spot: LngLat = [0, 0];

    test.beforeEach(async ({ page, readyMap }, testInfo) => {
        await cleanupProfileFeatures(page, tagOf(testInfo));
        before = await snapshotFeatureIds(page);
        spot = emptySpot(testInfo.title);
        await readyMap.jumpTo(spot[1], spot[0], ZOOM);
    });

    // Let anything still in the outbox reach the server first, so a failed test leaves nothing behind
    test.afterEach(async ({ page }, testInfo) => {
        await newFeaturesAfterSettle(page, before);
        await cleanupProfileFeatures(page, tagOf(testInfo));
    });

    test('DT-147 the pane shows the file chooser, the large file note and a disabled Create Features', async ({ drawTools }) => {
        await drawTools.openTool('GeoJSON Import');

        await expect(drawTools.geojsonPane).toBeVisible();
        await expect(drawTools.geojsonPane.getByText('File', { exact: true })).toBeVisible();
        await expect(drawTools.geojsonFile).toHaveCount(1);
        await expect(drawTools.geojsonFyi).toBeVisible();
        await expect(drawTools.createFeatures).toBeDisabled();
    });

    test('DT-148 a valid file is listed by name and type and Create Features puts it on the map', async ({ page, readyMap, drawTools }, testInfo) => {
        const tag = tagOf(testInfo);
        const ids = { point: randomUUID(), line: randomUUID(), polygon: randomUUID() };
        const square: LngLat[] = [[0, 0], [0.004, 0], [0.004, 0.004], [0, 0.004], [0, 0]].map(([dx, dy]) => [spot[0] + (dx ?? 0), spot[1] + (dy ?? 0)]);
        const file = collection([
            feature(`${tag} point`, point(spot), {}, ids.point),
            feature(`${tag} line`, { type: 'LineString', coordinates: [[spot[0], spot[1]], [spot[0] + 0.004, spot[1] + 0.004]] }, {}, ids.line),
            feature(`${tag} polygon`, { type: 'Polygon', coordinates: [square] }, {}, ids.polygon),
        ]);

        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tag, file));

        await expect(drawTools.geojsonPane.getByText('Features To Import')).toBeVisible();
        await expect(drawTools.geojsonRows).toHaveCount(3);
        for (const [i, kind] of [[0, 'point'], [1, 'line'], [2, 'polygon']] as const) {
            await expect(drawTools.geojsonRows.nth(i)).toHaveText(new RegExp(`^${tag} ${kind}\\s*Drawn \\w+`));
        }
        await expect(drawTools.createFeatures).toBeEnabled();

        await drawTools.createFeatures.click();
        await expect(drawTools.geojsonPane).toBeHidden();

        // Saved at the coordinates in the file, and drawn on the map
        const pointFeat = await waitForProfileFeature(page, `${tag} point`);
        const lineFeat = await waitForProfileFeature(page, `${tag} line`);
        const polygonFeat = await waitForProfileFeature(page, `${tag} polygon`);
        expect(pointFeat.geometry.coordinates[0] ?? NaN).toBeCloseTo(spot[0], 6);
        expect(pointFeat.geometry.coordinates[1] ?? NaN).toBeCloseTo(spot[1], 6);
        const first = (feat: typeof lineFeat, polygon = false): number[] =>
            (polygon ? (feat.geometry.coordinates as unknown as number[][][])[0]?.[0] : (feat.geometry.coordinates as unknown as number[][])[0]) ?? [];
        expect(first(lineFeat)[0] ?? NaN).toBeCloseTo(spot[0], 6);
        expect(first(lineFeat)[1] ?? NaN).toBeCloseTo(spot[1], 6);
        expect(first(polygonFeat, true)[0] ?? NaN).toBeCloseTo(spot[0], 6);
        expect(first(polygonFeat, true)[1] ?? NaN).toBeCloseTo(spot[1], 6);

        await expect.poll(async () => {
            const rendered = await readyMap.renderedIds();
            return Object.values(ids).filter((id) => rendered.has(id)).length;
        }, { message: 'all three imported features should be drawn on the map' }).toBe(3);
    });

    test('DT-149 invalid JSON shows an error and creates nothing', async ({ page, drawTools }, testInfo) => {
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), '{ "type": "FeatureCollection", "features": [', 'geojson'));

        await expect(drawTools.geojsonError).toBeVisible();
        await expect(drawTools.geojsonRows).toHaveCount(0);
        await expect(drawTools.createFeatures).toBeDisabled();
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-150 a file that is not GeoJSON shows an error and creates nothing', async ({ page, drawTools }, testInfo) => {
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), 'These are field notes, not GeoJSON.', 'txt'));

        await expect(drawTools.geojsonError).toBeVisible();
        await expect(drawTools.geojsonRows).toHaveCount(0);
        await expect(drawTools.createFeatures).toBeDisabled();
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-151 an empty FeatureCollection creates nothing', async ({ page, drawTools }, testInfo) => {
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([])));

        await expect(drawTools.geojsonRows).toHaveCount(0);
        await expect(drawTools.createFeatures).toBeDisabled();
        await expect(page.getByText('Website Error')).toHaveCount(0);
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-152 a bare Feature is rejected, and the same object in a FeatureCollection imports', async ({ page, drawTools }, testInfo) => {
        const tag = tagOf(testInfo);
        // What Copy position as object puts on the clipboard: one Feature with its id, callsign and coordinates
        const copied = feature(tag, point(spot), { callsign: tag, type: 'u-d-p' }, randomUUID());

        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(`${tag}-feature`, copied));
        await expect(drawTools.geojsonError).toBeVisible();
        await expect(drawTools.geojsonPane).toContainText('Invalid GeoJSON format');
        await expect(drawTools.createFeatures).toBeDisabled();

        await drawTools.chooseGeoJSON(upload(`${tag}-collection`, collection([copied])));
        await expect(drawTools.geojsonRows).toHaveCount(1);
        await expect(drawTools.createFeatures).toBeEnabled();
        await drawTools.createFeatures.click();
        await expect(drawTools.geojsonPane).toBeHidden();

        const saved = await waitForProfileFeature(page, tag);
        expect(saved.geometry.coordinates[0] ?? NaN).toBeCloseTo(spot[0], 6);
        expect(saved.geometry.coordinates[1] ?? NaN).toBeCloseTo(spot[1], 6);
    });

    test('DT-153 importing a feature with an existing id updates it in place', async ({ page, readyMap, drawTools }, testInfo) => {
        const tag = tagOf(testInfo);

        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tag, collection([feature(tag, point(spot), { description: 'first import' })])));
        await drawTools.createFeatures.click();
        await expect(drawTools.geojsonPane).toBeHidden();
        const created = await waitForProfileFeature(page, tag);
        expect(created.properties.remarks).toBe('first import');

        // Same id, one property changed
        await readyMap.jumpTo(spot[1], spot[0], ZOOM);
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tag, collection([feature(tag, point(spot), { description: 'second import' }, created.id)])));
        await drawTools.createFeatures.click();
        await expect(drawTools.geojsonPane).toBeHidden();

        await expect.poll(async () => (await apiListProfileFeatures(page)).find((feat) => feat.id === created.id)?.properties.remarks, {
            timeout: 45_000,
            message: 'the feature should be updated on the server',
        }).toBe('second import');
        const named = (await apiListProfileFeatures(page)).filter((feat) => feat.properties.callsign === tag);
        expect(named.map((feat) => feat.id)).toEqual([created.id]);

        await expect.poll(async () => (await readyMap.renderedIds()).has(created.id), { message: 'the updated feature should be on the map' }).toBe(true);
    });

    test('DT-154 an out-of-range point is rejected at the preview and Create Features stays disabled', async ({ drawTools }, testInfo) => {
        test.fail();
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([feature(tagOf(testInfo), { type: 'Point', coordinates: [spot[0], 95] })])));

        await expect(drawTools.geojsonRows).toHaveCount(0);
        await expect(drawTools.createFeatures).toBeDisabled();
    });

    test('DT-154 a feature with null geometry is rejected at the preview and Create Features stays disabled', async ({ drawTools }, testInfo) => {
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([feature(tagOf(testInfo), null)])));

        await expect(drawTools.geojsonRows).toHaveCount(0);
        await expect(drawTools.createFeatures).toBeDisabled();
    });

    test('DT-155 out-of-range coordinates give an inline error in the pane, no Website Error and no stuck Loading', async ({ page, drawTools }, testInfo) => {
        test.fail();
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([feature(tagOf(testInfo), { type: 'Point', coordinates: [spot[0], 95] })])));
        await drawTools.createFeatures.click();

        await expect(drawTools.geojsonError).toBeVisible();
        await expect(page.getByText('Website Error')).toHaveCount(0);
        await expect(drawTools.geojsonLoading).toBeHidden();
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-156 a feature with null geometry gives an error or a skipped message', async ({ drawTools }, testInfo) => {
        test.fail();
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([feature(tagOf(testInfo), null)])));

        await expect(drawTools.geojsonError.or(drawTools.geojsonPane.getByText(/skipped/i))).toBeVisible();
    });

    test('DT-157 a single Feature file is listed for import or a message says only a FeatureCollection works', async ({ drawTools }, testInfo) => {
        test.fail();
        const square = [[0, 0], [0.004, 0], [0.004, 0.004], [0, 0.004], [0, 0]].map(([dx, dy]) => [spot[0] + (dx ?? 0), spot[1] + (dy ?? 0)]);
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), feature(tagOf(testInfo), { type: 'Polygon', coordinates: [square] })));

        await expect(drawTools.geojsonRows.first().or(drawTools.geojsonPane.getByText(/FeatureCollection/))).toBeVisible();
    });

    test('DT-158 an out-of-range file is rejected with a range message and Create Features stays disabled', async ({ drawTools }, testInfo) => {
        test.fail();
        await drawTools.openTool('GeoJSON Import');
        await drawTools.chooseGeoJSON(upload(tagOf(testInfo), collection([feature(tagOf(testInfo), { type: 'Point', coordinates: [200, 95] })])));

        await expect(drawTools.geojsonError).toBeVisible();
        await expect(drawTools.geojsonPane).toContainText(/range|latitude|longitude|between/i);
        await expect(drawTools.createFeatures).toBeDisabled();
    });
});
