import type { Page, TestInfo } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { test, expect } from '../lib/fixtures.ts';
import { cloudtakUsername, cloudtakUsername1 } from '../lib/env.ts';
import { openSecondUser } from '../lib/data-sync.ts';
import { bufferDistancesKm } from '../lib/geo.ts';
import { authHeaders } from '../lib/missions.ts';
import {
    apiGetClient,
    apiProfileCallsign,
    apiSendPointToUser,
    leaveDirectRooms,
} from '../lib/chat.ts';
import type { DrawTools } from '../pages/DrawTools.ts';
import type { MapPage } from '../pages/MapPage.ts';
import {
    type ProfileFeature,
    apiListProfileFeatures,
    cleanupProfileFeatures,
    newFeaturesAfterSettle,
    snapshotFeatureIds,
    waitForProfileFeature,
} from '../lib/features.ts';

const PREFIX = 'QA-TEST-FT';

// Everything a test creates starts with its own tag, so cleanup never touches another test's data
const tagOf = (info: TestInfo): string => `${PREFIX}-${/^DT-(\d+)/.exec(info.title)?.[1] ?? 'X'}`;

// 1x1 transparent PNG, the same fixture the Quick Pic tests upload
const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
);

// Empty high desert in Nevada, so a lasso never meets real data. Every lasso test gets its own spot.
const LASSO_VIEW = (n: number): [number, number] => [39.5 + n * 0.05, -117.0];
const LASSO_ZOOM = 14;

// Lasso rectangle in canvas fractions, clear of the right-hand menu, side panels and bottom toolbar
const LASSO_PATH: [number, number][] = [[0.34, 0.32], [0.52, 0.32], [0.52, 0.52], [0.34, 0.52]];
const INSIDE: [number, number][] = [[0.40, 0.38], [0.46, 0.46]];
const OUTSIDE: [number, number] = [0.58, 0.60];

// Create a QA point at a canvas fraction of the pinned view and wait until it is on the server,
// so the prefix cleanup always sees it. Creating flies the map, so the view is pinned again after.
async function makePoint(
    page: Page,
    map: MapPage,
    drawTools: DrawTools,
    view: [number, number],
    name: string,
    at: [number, number],
): Promise<ProfileFeature> {
    await map.jumpTo(view[0], view[1], LASSO_ZOOM);
    const { lngLat } = await drawTools.canvasPoint(map, at[0], at[1]);
    await drawTools.createNamedPoint(name, `${lngLat[1].toFixed(6)}, ${lngLat[0].toFixed(6)}`);
    const feat = await waitForProfileFeature(page, name);
    await map.jumpTo(view[0], view[1], LASSO_ZOOM);
    return feat;
}

test.describe('Lasso Select', () => {
    // Lasso selects by area, so these run in order in one worker, each at its own spot
    test.describe.configure({ mode: 'default' });

    test.beforeEach(async ({ page, readyMap }, testInfo) => {
        await cleanupProfileFeatures(page, tagOf(testInfo));
        await readyMap.jumpTo(LASSO_VIEW(0)[0], LASSO_VIEW(0)[1], LASSO_ZOOM);
    });

    test.afterEach(async ({ page }, testInfo) => {
        await cleanupProfileFeatures(page, tagOf(testInfo));
    });

    test('DT-90 Lasso Select toolbar shows Layer Selection on Map Features, Finish and Cancel', async ({ drawTools }) => {
        await drawTools.openTool('Lasso Select');

        await expect(drawTools.lassoToolbar).toBeVisible();
        await expect(drawTools.layerSelection).toHaveValue('Map Features');
        await expect(drawTools.finishDrawing).toBeVisible();
        await expect(drawTools.cancelEditing).toBeVisible();
    });

    test('DT-91 the lasso selects only the enclosed features', async ({ page, readyMap, drawTools, selected }) => {
        const view = LASSO_VIEW(1);
        const names = [`${PREFIX}-91-in1`, `${PREFIX}-91-in2`];
        await makePoint(page, readyMap, drawTools, view, names[0] ?? '', INSIDE[0] ?? [0.4, 0.4]);
        await makePoint(page, readyMap, drawTools, view, names[1] ?? '', INSIDE[1] ?? [0.4, 0.4]);
        await makePoint(page, readyMap, drawTools, view, `${PREFIX}-91-out`, OUTSIDE);

        await drawTools.openTool('Lasso Select');
        await drawTools.dragLasso(readyMap, LASSO_PATH);

        await expect(selected.panel).toBeVisible();
        await expect.poll(async () => (await selected.callsigns()).sort()).toEqual(names);
    });

    test('DT-92 a lasso over an empty area selects nothing and shows no error', async ({ readyMap, drawTools, selected, pageErrors }) => {
        await readyMap.jumpTo(LASSO_VIEW(2)[0], LASSO_VIEW(2)[1], LASSO_ZOOM);
        await drawTools.openTool('Lasso Select');
        await drawTools.dragLasso(readyMap, LASSO_PATH);

        // The toolbar closes after the shape; give the selection a moment before asserting there is none
        await expect(drawTools.lassoToolbar).toBeHidden();
        await expect(selected.panel).toBeHidden({ timeout: 3000 });
        await expect(readyMap.page.getByText('Website Error')).toHaveCount(0);
        expect(pageErrors).toHaveLength(0);
    });

    test('DT-93 the lasso selects only from the chosen layer', async ({ page, readyMap, drawTools, selected }) => {
        const view = LASSO_VIEW(3);
        const name = `${PREFIX}-93`;
        await makePoint(page, readyMap, drawTools, view, name, INSIDE[0] ?? [0.4, 0.4]);

        await drawTools.openTool('Lasso Select');
        const options = await drawTools.layerSelection.locator('option').allInnerTexts();
        const other = options.find((option) => option !== 'Map Features');
        test.skip(other === undefined, 'the account has no other queryable layer to compare against');

        // A Data Sync layer holds none of this point, so the lasso finds nothing in it
        await drawTools.layerSelection.selectOption(other ?? '');
        await drawTools.dragLasso(readyMap, LASSO_PATH);
        await expect(drawTools.lassoToolbar).toBeHidden();
        await expect(selected.panel).toBeHidden({ timeout: 3000 });

        // Map Features does hold it. A second lasso right after the first never completes, so pause before it
        await page.waitForTimeout(1000);
        await drawTools.openTool('Lasso Select');
        await drawTools.layerSelection.selectOption('Map Features');
        await expect(drawTools.layerSelection).toHaveValue('Map Features');
        await drawTools.dragLasso(readyMap, LASSO_PATH);
        await expect(selected.row(name)).toBeVisible();
    });

    test('DT-94 cancelling the lasso closes the toolbar and selects nothing', async ({ page, readyMap, drawTools, selected }) => {
        const view = LASSO_VIEW(4);
        await makePoint(page, readyMap, drawTools, view, `${PREFIX}-94`, INSIDE[0] ?? [0.4, 0.4]);

        await drawTools.openTool('Lasso Select');
        await drawTools.cancelEditing.click();

        await expect(drawTools.lassoToolbar).toBeHidden();
        await expect(selected.panel).toBeHidden();
    });

    test('DT-95 the Selected Features panel offers the row, Share and menu actions', async ({ page, readyMap, drawTools, selected }) => {
        const view = LASSO_VIEW(5);
        const name = `${PREFIX}-95`;
        await makePoint(page, readyMap, drawTools, view, name, INSIDE[0] ?? [0.4, 0.4]);

        await drawTools.openTool('Lasso Select');
        await drawTools.dragLasso(readyMap, LASSO_PATH);

        // Only look at the actions: Share and Delete Features are never clicked here
        await expect(selected.row(name)).toBeVisible();
        await expect(selected.row(name).getByTitle('Remove')).toBeVisible();
        await expect(selected.share).toBeVisible();
        await selected.moreOptions.click();
        await expect(selected.newDataPackage).toBeVisible();
        await expect(selected.moveToDataSync).toBeVisible();
        await expect(selected.deleteFeatures).toBeVisible();

        // Fold the menu back so it does not cover the panel's X
        await selected.moreOptions.click();
        await selected.close.click();
        await expect(selected.panel).toBeHidden();
    });

    test('DT-96 Delete Features removes the selection and keeps features outside the lasso', async ({ page, readyMap, drawTools, selected }) => {
        const view = LASSO_VIEW(6);
        const inside = [`${PREFIX}-96-in1`, `${PREFIX}-96-in2`];
        const outside = `${PREFIX}-96-out`;
        await makePoint(page, readyMap, drawTools, view, inside[0] ?? '', INSIDE[0] ?? [0.4, 0.4]);
        await makePoint(page, readyMap, drawTools, view, inside[1] ?? '', INSIDE[1] ?? [0.4, 0.4]);
        await makePoint(page, readyMap, drawTools, view, outside, OUTSIDE);

        await drawTools.openTool('Lasso Select');
        await drawTools.dragLasso(readyMap, LASSO_PATH);

        // Delete only when the selection is exactly the two points this test made
        await expect.poll(async () => (await selected.callsigns()).sort()).toEqual(inside);
        await selected.moreOptions.click();
        await selected.deleteFeatures.click();
        await expect(selected.panel).toBeHidden();

        await expect.poll(async () => {
            const names = (await apiListProfileFeatures(page)).map((feat) => feat.properties.callsign);
            return { inside: inside.filter((name) => names.includes(name)), outside: names.includes(outside) };
        }, { timeout: 45_000, message: 'the selected points should be deleted on the server and the outside point kept' })
            .toEqual({ inside: [], outside: true });
    });
});

test.describe('Point menu', () => {
    let name = '';
    let point: ProfileFeature;
    let lngLat: [number, number];

    // Each test gets a fresh QA point at its own spot, on the server and under the map centre
    test.beforeEach(async ({ page, readyMap, drawTools }, testInfo) => {
        name = tagOf(testInfo);
        await cleanupProfileFeatures(page, name);
        await readyMap.jumpTo(40 + (Number(/^DT-(\d+)/.exec(testInfo.title)?.[1]) % 100) * 0.01, -105, 12);
        await drawTools.createNamedPoint(name);
        point = await waitForProfileFeature(page, name);
        lngLat = point.geometry.coordinates as [number, number];
        // Creating flies the map to the point; click it only after the flight ends
        await expect.poll(() => readyMap.hash()?.zoom, { timeout: 15_000 }).toBe(14);
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, name);
    });

    test('DT-97 the radial menu opens with Edit, Delete, Lock, Share and Details slices', async ({ readyMap, radial }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);

        expect((await radial.sliceIds()).sort()).toEqual(['delete', 'edit', 'geometry-change', 'lock', 'view']);
    });

    test('DT-98 Edit shows the editing toolbar and Cancel leaves the point unchanged', async ({ page, readyMap, radial, drawTools }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('edit');

        await expect(page.getByText('Editing Existing Feature', { exact: true })).toBeVisible();
        await expect(drawTools.finishDrawing).toBeVisible();
        await drawTools.cancelEditing.click();
        await expect(page.getByText('Editing Existing Feature', { exact: true })).toBeHidden();

        const after = await waitForProfileFeature(page, name);
        expect(after.geometry.coordinates[0] ?? NaN).toBeCloseTo(lngLat[0], 6);
        expect(after.geometry.coordinates[1] ?? NaN).toBeCloseTo(lngLat[1], 6);
    });

    test('DT-99 Details opens the pane with the point name, tabs and sections', async ({ page, readyMap, radial, details }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('view');

        await expect(page).toHaveURL(new RegExp(`/cot/${point.id}`));
        await expect(details.panel.getByText(name, { exact: true }).first()).toBeVisible();
        for (const button of [details.zoomTo, details.navigate, details.lockOn, details.share, details.breadcrumb, details.moreActions]) {
            await expect(button).toBeVisible();
        }
        await expect(details.detailsTab).toBeVisible();
        await expect(details.debugTab).toBeVisible();
        for (const label of ['Location', 'Creator', 'Remarks', 'Attachments']) {
            await expect(details.label(label)).toBeVisible();
        }
        await expect(details.panel.getByText('Friendly · Civilian')).toBeVisible();
    });

    test('DT-100 Lock follows the marker with a lock indicator and a second click unlocks', async ({ readyMap, radial }) => {
        test.fail();
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('lock');

        await expect(readyMap.lockIndicator).toBeVisible();
        expect(await readyMap.lockedIds()).toEqual([point.id]);

        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('lock');
        await expect(readyMap.lockIndicator).toBeHidden({ timeout: 1000 });
        expect(await readyMap.lockedIds()).toEqual([]);
    });

    test('DT-101 Share opens a submenu with Copy position, Buffer Geometry and a back slice', async ({ readyMap, radial }) => {
        test.fail();
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('geometry-change');

        await expect.poll(async () => (await radial.sliceIds()).sort()).toEqual(['copy', 'geometry-buffer']);
        await expect(radial.back).toBeVisible({ timeout: 1000 });
    });

    test.describe('clipboard', () => {
        test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

        test('DT-102 Copy position as object puts the point on the clipboard as a GeoJSON Feature', async ({ page, readyMap, radial }) => {
            await radial.openAt(readyMap, lngLat[0], lngLat[1]);
            await radial.clickSlice('geometry-change');
            await expect(radial.slice('copy')).toBeVisible();
            await radial.clickSlice('copy');
            await expect(radial.popup).toBeHidden();

            // The write finishes just after the menu closes
            await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).not.toBe('');
            const text = await page.evaluate(() => navigator.clipboard.readText());
            const feature = JSON.parse(text) as { type: string; id: string; properties: { callsign: string }; geometry: { coordinates: number[] } };
            expect(feature.type).toBe('Feature');
            expect(feature.id).toBe(point.id);
            expect(feature.properties.callsign).toBe(name);
            expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(lngLat[0], 6);
            expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(lngLat[1], 6);
        });
    });

    test('DT-103 the Buffer Geometry dialog shows the default radius, units, Cancel and Apply', async ({ page, readyMap, radial, drawTools, buffer }) => {
        const before = await snapshotFeatureIds(page);
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('geometry-change');
        await expect(radial.slice('geometry-buffer')).toBeVisible();
        await radial.clickSlice('geometry-buffer');

        await expect(buffer.dialog).toBeVisible();
        await expect(buffer.radius.getByText('0.062', { exact: true })).toBeVisible();
        await expect(drawTools.activeUnit(buffer.radius)).toHaveText('mi');
        for (const unit of ['ft', 'yd', 'm', 'km', 'mi']) {
            await expect(drawTools.unitTab(buffer.radius, unit)).toBeVisible();
        }
        await expect(buffer.cancel).toBeVisible();
        await expect(buffer.apply).toBeVisible();

        // Cancel and the X both close it without creating a buffer
        await buffer.cancel.click();
        await expect(buffer.dialog).toBeHidden();
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('geometry-change');
        await expect(radial.slice('geometry-buffer')).toBeVisible();
        await radial.clickSlice('geometry-buffer');
        await buffer.close.click();
        await expect(buffer.dialog).toBeHidden();

        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-104 applying a buffer creates a shape with that radius around the point', async ({ page, readyMap, radial, drawTools, buffer }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('geometry-change');
        await expect(radial.slice('geometry-buffer')).toBeVisible();
        await radial.clickSlice('geometry-buffer');

        await buffer.applyRadius(drawTools, 'm', '500');

        const shape = await waitForProfileFeature(page, `${name} (Buffer)`);
        expect(shape.geometry.type).toBe('Polygon');
        const distances = bufferDistancesKm(point.geometry, shape.geometry);
        expect(distances.length).toBeGreaterThan(4);
        for (const km of distances) {
            expect(km).toBeCloseTo(0.5, 2);
        }
    });

    test('DT-105 Delete removes the point from the map and from Features', async ({ page, readyMap, radial, menuFeatures }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('delete');

        await expect.poll(async () => (await readyMap.renderedIds()).has(point.id), { message: 'the point should leave the map' }).toBe(false);
        await menuFeatures.open(readyMap);
        await expect(menuFeatures.rows.first().or(menuFeatures.empty)).toBeVisible();
        await expect(menuFeatures.row(point.id)).toHaveCount(0);

        await expect.poll(async () => (await apiListProfileFeatures(page)).some((feat) => feat.id === point.id), {
            timeout: 45_000,
            message: 'the point should be deleted on the server',
        }).toBe(false);
    });

    test('DT-106 a server error on delete shows an error and keeps the point', async ({ page, readyMap, radial, menuFeatures }) => {
        test.fail();
        // Kept for the whole test so an outbox retry cannot succeed part way through
        let hits = 0;
        await page.route(/\/api\/profile\/feature\/[^/?]+/, (route) => {
            if (route.request().method() !== 'DELETE') return route.fallback();
            hits += 1;
            return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 500, message: 'QA simulated failure' }) });
        });

        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('delete');
        await expect.poll(() => hits, { timeout: 15_000, message: 'the delete request should reach the failing route' }).toBeGreaterThan(0);

        const errorShown = page.getByRole('alert').or(page.getByText(/Website Error|failed to delete/i));
        await expect(errorShown.first()).toBeVisible({ timeout: 1000 });
        expect((await readyMap.renderedIds()).has(point.id)).toBe(true);
        await menuFeatures.open(readyMap);
        await expect(menuFeatures.row(point.id)).toBeVisible({ timeout: 1000 });
    });

    test('DT-107 Delete asks for confirmation and X keeps the point', async ({ page, readyMap, radial }) => {
        test.fail();
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('delete');

        const confirm = page.locator('.modal-content').filter({ hasText: 'Deletion Confirmation' });
        await expect(confirm).toBeVisible({ timeout: 1000 });
        await confirm.getByLabel('Close').click();
        await expect(confirm).toBeHidden();
        expect((await readyMap.renderedIds()).has(point.id)).toBe(true);
    });

    test('DT-108 the lock indicator releases the lock', async ({ readyMap, radial }) => {
        await radial.openAt(readyMap, lngLat[0], lngLat[1]);
        await radial.clickSlice('lock');
        await expect(readyMap.lockIndicator).toBeVisible();

        await readyMap.lockIndicator.click();
        await expect(readyMap.lockIndicator).toBeHidden();
        expect(await readyMap.lockedIds()).toEqual([]);
    });
});

test.describe('Point details', () => {
    let name = '';
    let point: ProfileFeature;

    // A fresh QA point at a known location, with its details pane open
    test.beforeEach(async ({ page, readyMap, drawTools, radial }, testInfo) => {
        name = tagOf(testInfo);
        await cleanupProfileFeatures(page, name);
        await readyMap.jumpTo(40.425, -111.975, 12);
        await drawTools.createNamedPoint(name);
        point = await waitForProfileFeature(page, name);
        await expect.poll(() => readyMap.hash()?.zoom, { timeout: 15_000 }).toBe(14);
        const [lng, lat] = point.geometry.coordinates as [number, number];
        await radial.openAt(readyMap, lng, lat);
        await radial.clickSlice('view');
        await expect(page).toHaveURL(new RegExp(`/cot/${point.id}`));
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, name);
    });

    test('DT-110 the location converts to each format', async ({ details }) => {
        test.fail();
        // Compare the numbers, ignoring the degree, minute and second symbols
        const plain = async (): Promise<string> =>
            (await details.panel.innerText()).replace(/[°'"]/g, '').replace(/[ \t]+/g, ' ');

        await expect(details.panel).toContainText('40.425, -111.975');
        await details.format('MGRS').click();
        await expect(details.panel).toContainText('12T VK 17291 75386');
        await details.format('UTM').click();
        await expect(details.panel).toContainText('12T 417291 4475386');

        await details.format('DM').click();
        await expect.poll(async () => (await plain()).includes('40 25.5000, -111 58.5000'), { timeout: 1000 }).toBe(true);
        await details.format('DMS').click();
        await expect.poll(async () => (await plain()).includes('40 25 30.00, -111 58 30.00'), { timeout: 1000 }).toBe(true);
    });

    test('DT-111 the Debug tab shows the raw feature JSON with a copy button', async ({ details }) => {
        await details.debugTab.click();

        await expect(details.panel).toContainText(`"id": "${point.id}"`);
        await expect(details.panel).toContainText(`"callsign": "${name}"`);
        await expect(details.panel.getByTitle('Copy').last()).toBeVisible();
    });

    test('DT-112 Zoom To zooms in and centres on the point', async ({ readyMap, details }) => {
        const [lng, lat] = point.geometry.coordinates as [number, number];
        await readyMap.jumpTo(41, -100, 6);
        await details.zoomTo.click();

        await expect.poll(async () => {
            const state = await readyMap.state();
            return state ? Math.abs(state.lng - lng) < 0.001 && Math.abs(state.lat - lat) < 0.001 && state.zoom > 6 : false;
        }, { timeout: 20_000, message: 'the map should centre on the point and zoom in' }).toBe(true);
    });

    test.describe('with a GPS fix', () => {
        test.use({ permissions: ['geolocation'], geolocation: { latitude: 40.4, longitude: -111.9, accuracy: 10 } });

        test('DT-113 Navigate shows the point name, speed and ETA with a GPS fix', async ({ details }) => {
            await details.navigate.click();

            await expect(details.navigationBar).toContainText(name);
            await expect(details.navigationBar).toContainText('to destination');
            await expect(details.navigationBar).toContainText(/mph|km\/h|m\/s/);
            await expect(details.navigationBar).toContainText('ETA');
        });
    });

    test('DT-113 Navigate shows Acquiring location without a GPS fix', async ({ details }) => {
        await details.navigate.click();

        await expect(details.navigationBar).toContainText(name);
        await expect(details.navigationBar).toContainText('Acquiring location');
    });

    test('DT-114 the Share dialog lists targets and offers Share and Broadcast To All Users', async ({ page, details }) => {
        // Look only: Share and Broadcast To All Users are never clicked
        await details.share.click();

        const dialog = page.locator('.cloudtak-panel, .modal-content').filter({ hasText: 'Share Features' }).last();
        await expect(dialog).toBeVisible();
        for (const tab of ['Users', 'Channels', 'Data Syncs']) {
            await expect(dialog.getByText(tab, { exact: true })).toBeVisible();
        }
        await expect(dialog.locator('input').first()).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Share', exact: true })).toBeDisabled();
        await expect(dialog.getByText('Broadcast To All Users')).toBeVisible();
    });

    test('DT-115 the Breadcrumb menu offers Live Trail and Load History', async ({ details }) => {
        await details.breadcrumb.click();

        await expect(details.page.getByText('Live Trail', { exact: true })).toBeVisible();
        await expect(details.page.getByText('Load History', { exact: true })).toBeVisible();
        for (const range of ['1 Hour', '4 Hours', '8 Hours', '24 Hours']) {
            await expect(details.page.getByText(range, { exact: true })).toBeAttached();
        }
        await expect(details.page.getByRole('button', { name: 'Load', exact: true })).toBeVisible();
    });

    test('DT-116 the More Actions menu lists the geometry, attachment, link, video and sensor actions', async ({ page, details }) => {
        await details.moreActions.click();

        for (const action of ['Edit Geometry', 'Buffer', 'Add Attachment', 'Add External Links', 'Add Video', 'Add Sensor']) {
            await expect(page.getByText(action, { exact: true })).toBeVisible();
        }
    });

    test('DT-118 an image attachment is listed and the count goes up by one', async ({ details }) => {
        await expect(details.panel.getByText('No Attachments')).toBeVisible();
        await details.attach({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG_1X1 });

        await expect(details.thumbnails).toHaveCount(1);
        await expect(details.thumbnails.locator('img')).toBeVisible();
        await expect.poll(async () => /ATTACHMENTS\s*1\b/i.test(await details.panel.innerText())).toBe(true);
    });

    test('DT-119 opening an attachment shows it in a floating window that X closes', async ({ page, details }) => {
        await details.attach({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG_1X1 });
        const fileName = (await details.thumbnails.first().getAttribute('title')) ?? '';
        expect(fileName).not.toBe('');

        await details.thumbnails.first().locator('img').click();
        const floating = page.locator('.floating-pane, .cloudtak-panel.resizable-content').filter({ hasText: fileName }).last();
        await expect(floating).toBeVisible();
        await expect(floating.locator('img')).toBeVisible();
        await expect(floating.getByTitle('Download')).toBeVisible();

        await floating.getByTitle('Close Pane').click();
        await expect(floating).toBeHidden();
        await expect(details.panel.getByText(name, { exact: true }).first()).toBeVisible();
    });

    test('DT-120 downloading an attachment saves the file under its name with the uploaded content', async ({ details }) => {
        await details.attach({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG_1X1 });
        const fileName = (await details.thumbnails.first().getAttribute('title')) ?? '';

        // The download button shows on hover; do it twice, each must start a download
        for (let attempt = 0; attempt < 2; attempt += 1) {
            await details.thumbnails.first().hover();
            const download = details.page.waitForEvent('download');
            await details.thumbnails.first().getByTitle('Download Attachment').click();
            const saved = await download;

            expect(saved.suggestedFilename()).toBe(fileName);
            const stream = await saved.createReadStream();
            const chunks: Buffer[] = [];
            for await (const chunk of stream) {
                chunks.push(chunk as Buffer);
            }
            expect(Buffer.concat(chunks).equals(PNG_1X1)).toBe(true);
        }
    });

    test('DT-109 cancelling the deletion keeps the attachment and its count', async ({ page, details }) => {
        await details.attach({ name: `${name}.png`, mimeType: 'image/png', buffer: PNG_1X1 });

        await details.thumbnails.first().hover();
        await details.thumbnails.first().getByTitle('Remove Attachment').click();
        const confirm = page.locator('.modal-content').filter({ hasText: 'Deletion Confirmation' });
        await expect(confirm).toBeVisible();
        // The dialog has Delete and an X; the X cancels
        await confirm.getByLabel('Close').click();
        await expect(confirm).toBeHidden();

        await expect(details.thumbnails).toHaveCount(1);
        await expect.poll(async () => /ATTACHMENTS\s*1\b/i.test(await details.panel.innerText())).toBe(true);
    });
});

test.describe('Point appearance', () => {
    let name = '';
    let point: ProfileFeature;

    // A fresh QA point with its Appearance pane open
    test.beforeEach(async ({ page, readyMap, drawTools, radial, details, appearance }, testInfo) => {
        name = tagOf(testInfo);
        await cleanupProfileFeatures(page, name);
        await readyMap.jumpTo(40.425, -111.975, 12);
        await drawTools.createNamedPoint(name);
        point = await waitForProfileFeature(page, name);
        await expect.poll(() => readyMap.hash()?.zoom, { timeout: 15_000 }).toBe(14);
        const [lng, lat] = point.geometry.coordinates as [number, number];
        await radial.openAt(readyMap, lng, lat);
        await radial.clickSlice('view');
        await details.editAppearance.click();
        await expect(appearance.header).toBeVisible();
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, name);
    });

    // 2525E symbols are drawn from '2525E:' plus the 20 digit symbol code
    const SIDC_ICON = /^2525E:\d{20}$/;

    // What the map draws for the point, read from the rendered icon layer
    const drawnIcon = (map: MapPage) => async (): Promise<unknown> => (await map.renderedIcon(point.id))?.['icon'];

    const AFFILIATIONS: [string, string, boolean][] = [
        ['Friendly', 'f', true], ['Hostile', 'h', true], ['Neutral', 'n', true], ['Unknown', 'u', true],
        ['Assumed friend', 'a', false], ['Suspect', 's', false], ['Joker', 'j', false],
        ['Faker', 'k', false], ['Pending', 'p', false], ['None', 'o', false],
    ];

    test('DT-121 each affiliation changes the drawn icon and the saved type', async ({ page, readyMap, appearance }) => {
        test.fail();
        test.setTimeout(240_000);

        const seen = new Set<unknown>();
        for (const [label, code, chip] of AFFILIATIONS) {
            if (chip) {
                await appearance.chip(label).click();
            } else {
                await appearance.chooseFromMenu(label);
            }
            await expect.poll(drawnIcon(readyMap), { timeout: 1000, message: `${label} should draw its own icon` }).toBe(`a-${code}-G-E-V-C`);
            seen.add(await drawnIcon(readyMap)());
        }
        expect(seen.size).toBe(AFFILIATIONS.length);

        // The last choice is what gets saved
        await expect.poll(async () => (await apiListProfileFeatures(page)).find((feat) => feat.id === point.id)?.properties.type, {
            timeout: 45_000,
            message: 'the new type should reach the server',
        }).toBe('a-o-G-E-V-C');
    });

    test('DT-121 each affiliation of a 2525E symbol changes the drawn icon and the saved type', async ({ page, readyMap, appearance }) => {
        test.fail();
        test.setTimeout(240_000);
        await appearance.chooseType('Infantry', 'Infantry');
        await expect.poll(async () => String(await drawnIcon(readyMap)())).toMatch(SIDC_ICON);

        const seen = new Set<string>();
        for (const [label, , chip] of AFFILIATIONS) {
            const before = String(await drawnIcon(readyMap)());
            if (chip) {
                await appearance.chip(label).click();
            } else {
                await appearance.chooseFromMenu(label);
            }
            // Friendly is already selected, so its icon is the one already drawn
            if (label !== 'Friendly') {
                await expect.poll(async () => String(await drawnIcon(readyMap)()), { timeout: 1000, message: `${label} should draw its own icon` }).not.toBe(before);
            }
            seen.add(String(await drawnIcon(readyMap)()));
        }
        expect(seen.size).toBe(AFFILIATIONS.length);

        // The last choice is what gets saved
        const last = String(await drawnIcon(readyMap)()).replace('2525E:', '');
        await expect.poll(async () => (await apiListProfileFeatures(page)).find((feat) => feat.id === point.id)?.properties.type, {
            timeout: 45_000,
            message: 'the new type should reach the server',
        }).toBe(last);
    });

    test('DT-122 indicators show on the drawn icon when on and go away when off', async ({ readyMap, appearance }) => {
        await appearance.chooseType('Infantry', 'Infantry');
        await expect.poll(async () => String(await drawnIcon(readyMap)()), { message: 'a 2525E symbol should be drawn' }).toMatch(SIDC_ICON);
        const base = String(await drawnIcon(readyMap)());

        // Headquarters, task force and dummy are bits 2, 4 and 1 of digit 8 of the symbol code
        const withBit = (bit: string): string => `${base.slice(0, 13)}${bit}${base.slice(14)}`;
        for (const [label, bit] of [['Headquarters', '2'], ['Task force', '4'], ['Feint / Dummy', '1']] as const) {
            await appearance.indicator(label).click();
            await expect.poll(drawnIcon(readyMap), { message: `${label} on` }).toBe(withBit(bit));
            await appearance.indicator(label).click();
            await expect.poll(drawnIcon(readyMap), { message: `${label} off` }).toBe(base);
        }
    });

    test('DT-123 the marker style drives the drawn icon and Spot is a plain dot in the chosen colour', async ({ readyMap, appearance }) => {
        test.fail();
        await appearance.chooseType('Infantry', 'Infantry');
        await expect.poll(async () => String(await drawnIcon(readyMap)())).toMatch(SIDC_ICON);
        const symbol = await drawnIcon(readyMap)();

        await appearance.marker('Spot').click();
        await appearance.swatch('Red').click();
        await expect.poll(async () => (await readyMap.renderedIcon(point.id))?.['marker-color'], { message: 'the spot should be red' }).toBe('#FF4D4D');
        await expect.poll(drawnIcon(readyMap), { timeout: 1000, message: 'the symbol should give way to a plain dot' }).not.toBe(symbol);

        await appearance.marker('Military symbol').click();
        await expect.poll(drawnIcon(readyMap), { message: 'the symbol should come back' }).toBe(symbol);
    });

    test('DT-124 the context shows in the header and on the drawn icon, with Joker and Faker under Exercise', async ({ readyMap, appearance }) => {
        test.fail();
        await appearance.chooseType('Infantry', 'Infantry');
        await expect.poll(async () => String(await drawnIcon(readyMap)())).toMatch(SIDC_ICON);
        const base = String(await drawnIcon(readyMap)());
        const withContext = (digit: string): string => `${base.slice(0, 8)}${digit}${base.slice(9)}`;

        await appearance.chooseFromMenu('Exercise');
        await expect(appearance.affiliationMenu).toContainText('Exercise');
        await expect.poll(drawnIcon(readyMap), { message: 'Exercise' }).toBe(withContext('1'));
        for (const label of ['Joker', 'Faker']) {
            await appearance.chooseFromMenu(label);
            await expect(appearance.affiliationMenu).toContainText(`${label} · Exercise`);
            await expect.poll(async () => String(await drawnIcon(readyMap)()).charAt(8), { message: `${label} keeps Exercise` }).toBe('1');
        }

        await appearance.chooseFromMenu('Simulation');
        await expect(appearance.affiliationMenu).toContainText('Simulation');
        await expect.poll(async () => String(await drawnIcon(readyMap)()).charAt(8), { message: 'Simulation' }).toBe('2');

        await appearance.chooseFromMenu('Reality');
        await expect.poll(async () => String(await drawnIcon(readyMap)()).charAt(8), { message: 'Reality' }).toBe('0');

        // The header is the last check: it should name the context too
        await appearance.chooseFromMenu('Exercise');
        await expect(appearance.header).toContainText('Exercise', { timeout: 1000 });
    });
});

test.describe('Point chat', () => {
    let otherHeaders: Record<string, string> | undefined;
    let otherUid = '';
    let mainUid = '';

    test.afterEach(async ({ page }) => {
        // Both users leave the direct room so it drops out of their lists (the record itself stays)
        if (otherHeaders && otherUid && mainUid) {
            await leaveDirectRooms(page.request, await authHeaders(page), otherUid);
            await leaveDirectRooms(page.request, otherHeaders, mainUid);
        }
    });

    test('DT-117 Chat opens a chat pane for the creator', async ({ page, browser, readyMap, radial, details }, testInfo) => {
        test.setTimeout(180_000);
        const name = tagOf(testInfo);
        // The Chat button only shows for a creator the main user's app knows as a contact, which
        // needs the second user to have a live session, so reuse the existing second-user login
        const other = await openSecondUser(browser);
        try {
            otherHeaders = await authHeaders(other.page);
            const callsign = await apiProfileCallsign(other.page.request, otherHeaders);
            mainUid = (await apiGetClient(page, cloudtakUsername())).uid;
            // The app builds a client uid as ANDROID-CloudTAK-<username> (atlas-profile.ts)
            otherUid = `ANDROID-CloudTAK-${cloudtakUsername1()}`;

            // The second user is the creator: they send the point to the main user only
            await readyMap.jumpTo(40.9, -105, 14);
            const id = randomUUID();
            await apiSendPointToUser(other.page.request, otherHeaders, { id, name, lng: -105, lat: 40.9, creator: { uid: otherUid, callsign }, destUid: mainUid });
            await expect.poll(async () => (await readyMap.renderedIds()).has(id), { timeout: 30_000, message: 'the sent point should reach the map' }).toBe(true);

            // The creator shows as a contact a moment after the second user connects, so reopen until Chat appears
            await expect(async () => {
                if (await readyMap.closeMenu.isVisible()) {
                    await readyMap.closeMenu.click();
                }
                await radial.openAt(readyMap, -105, 40.9);
                await radial.clickSlice('view');
                await expect(details.chat).toBeVisible({ timeout: 3000 });
            }).toPass({ timeout: 60_000 });
            await expect(details.panel).toContainText(callsign);

            const writes: string[] = [];
            page.on('request', (req) => {
                if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && req.url().includes('/api/')) {
                    writes.push(`${req.method()} ${new URL(req.url()).pathname}`);
                }
            });
            const opened = page.waitForResponse((res) => res.request().method() === 'POST' && /\/api\/chatroom$/.test(res.url()));
            await details.chat.click();
            const room = await opened;

            expect(room.status()).toBe(200);
            const body = await room.json() as { id: string; type: string; name: string; members: { uid: string }[] };
            expect(body.type).toBe('direct');
            expect(body.name).toBe(callsign);
            expect(body.members.map((member) => member.uid)).toContain(otherUid);
            // The pane opens on /new and then moves to the room's own address
            await expect(page).toHaveURL(new RegExp(`/menu/chats/(new|${body.id})`));
            await expect(details.panel).toContainText(callsign);
            await expect(details.panel.getByText('Generic Error')).toBeHidden();
            expect(writes).toEqual(['POST /api/chatroom']);
        } finally {
            await other.context.close();
        }
    });
});
