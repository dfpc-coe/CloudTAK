import type { Page, TestInfo } from '@playwright/test';
import { test, expect } from '../lib/fixtures.ts';
import { bufferDistancesKm, haversineKm, outerRing, type LngLat } from '../lib/geo.ts';
import {
    type ProfileFeature,
    apiListProfileFeatures,
    cleanupNewFeatures,
    cleanupProfileFeatures,
    newFeaturesAfterSettle,
    snapshotFeatureIds,
    waitForProfileFeature,
    waitForProfileFeatureById,
} from '../lib/features.ts';
import { DrawTools } from '../pages/DrawTools.ts';
import type { FeatureDetails } from '../pages/FeatureDetails.ts';
import type { MapPage } from '../pages/MapPage.ts';

const PREFIX = 'QA-TEST-SH';
const ZOOM = 14;

// Every test draws in its own empty spot of the Nevada desert, so a click never meets real data
const viewOf = (info: TestInfo): LngLat => {
    const n = Number(/^DT-(\d+)/.exec(info.title)?.[1]) % 25;
    return [-117.0, 39.4 + n * 0.02];
};

const tagOf = (info: TestInfo): string => `${PREFIX}-${/^DT-(\d+)/.exec(info.title)?.[1] ?? 'X'}`;

const pinView = async (map: MapPage, info: TestInfo): Promise<void> => {
    const [lng, lat] = viewOf(info);
    await map.jumpTo(lat, lng, ZOOM);
};

// Drawn shapes are all saved as "New Feature", so cleanup works from an id snapshot of the account.
// Split and Buffer add "New Feature (1)", "(2)" and "(Buffer)", and R&B and Rings use the QA tag.
function setupShapes(): { before: () => Set<string> } {
    let before = new Set<string>();

    test.beforeEach(async ({ page, readyMap }, testInfo) => {
        await cleanupProfileFeatures(page, tagOf(testInfo));
        before = await snapshotFeatureIds(page);
        await pinView(readyMap, testInfo);
    });

    // Let anything still in the outbox reach the server first, so a failed test leaves nothing behind
    test.afterEach(async ({ page }, testInfo) => {
        await newFeaturesAfterSettle(page, before);
        await cleanupNewFeatures(page, before, { prefix: tagOf(testInfo) });
        await cleanupProfileFeatures(page, tagOf(testInfo));
    });

    return { before: () => before };
}

// Point on a saved feature to click for its menu: along the line, or inside the polygon
function clickPoint(feat: ProfileFeature): LngLat {
    const geometry = feat.geometry as { type: string; coordinates: unknown };
    if (geometry.type === 'Point') return geometry.coordinates as LngLat;
    if (geometry.type === 'LineString') {
        const [a, b] = geometry.coordinates as LngLat[];
        return [((a?.[0] ?? 0) + (b?.[0] ?? 0)) / 2, ((a?.[1] ?? 0) + (b?.[1] ?? 0)) / 2];
    }
    const ring = outerRing(geometry).slice(0, -1);
    return [
        ring.reduce((sum, c) => sum + c[0], 0) / ring.length,
        ring.reduce((sum, c) => sum + c[1], 0) / ring.length,
    ];
}

// One Range Rings set with a 1 km ring at the map centre: the origin point and "<name> Ring #1"
async function createRings(page: Page, drawTools: DrawTools, name: string): Promise<{ origin: ProfileFeature; rim: ProfileFeature }> {
    await drawTools.openTool('Range Rings');
    await drawTools.ringsName.fill(name);
    const ring = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
    await drawTools.unitTab(ring, 'km').click();
    await drawTools.setMeasure(ring, '1');
    await drawTools.createRangeRings.click();
    await expect(drawTools.ringsPane).toBeHidden();
    return {
        origin: await waitForProfileFeature(page, `${name} Origin`),
        rim: await waitForProfileFeature(page, `${name} Ring #1`),
    };
}

const SHAPE_SLICES = ['delete', 'edit', 'geometry-change', 'view'];
const POLYGON_GEOMETRY = ['copy', 'geometry-buffer'];
const LINE_GEOMETRY = ['copy', 'geometry-buffer', 'geometry-split'];

async function expectMenu(
    radial: { sliceIds(): Promise<(string | null)[]>; clickSlice(id: string): Promise<void> },
    slices: string[],
    geometry: string[],
): Promise<void> {
    expect((await radial.sliceIds()).sort()).toEqual(slices);
    await radial.clickSlice('geometry-change');
    await expect.poll(async () => (await radial.sliceIds()).sort()).toEqual(geometry);
}

test.describe('Shape menu', () => {
    test.describe.configure({ mode: 'default' });
    setupShapes();

    const shapeMenu = (
        id: string,
        title: string,
        kind: 'line' | 'polygon' | 'rectangle' | 'circle' | 'sector',
        geometry: string[],
    ): void => {
        test(`${id} ${title}`, async ({ page, readyMap, drawTools, radial }) => {
            const { id: featId, clicked } = await drawTools.drawShape(readyMap, kind);
            const feat = await waitForProfileFeatureById(page, featId);
            const [lng, lat] = kind === 'circle' ? (clicked[0] as LngLat) : clickPoint(feat);

            await radial.openAt(readyMap, lng, lat);
            expect(await radial.targetId()).toBe(featId);
            await expectMenu(radial, SHAPE_SLICES, geometry);
        });
    };

    shapeMenu('DT-125', 'a drawn line has Edit, Delete, Geometry and Details, with Split, Buffer and Copy under Geometry', 'line', LINE_GEOMETRY);
    shapeMenu('DT-126', 'a drawn polygon has the four slices and Buffer and Copy under Geometry, no Split', 'polygon', POLYGON_GEOMETRY);
    shapeMenu('DT-127', 'a drawn rectangle has the same slices and Geometry options as a polygon', 'rectangle', POLYGON_GEOMETRY);
    shapeMenu('DT-128', 'a drawn circle has the same slices and Geometry options as a polygon', 'circle', POLYGON_GEOMETRY);
    shapeMenu('DT-129', 'a drawn sector has the same slices and Geometry options as a polygon', 'sector', POLYGON_GEOMETRY);

    test('DT-130 a drawn point has Edit, Delete, Lock, Geometry and Details, with Buffer and Copy under Geometry', async ({ page, readyMap, drawTools, radial }) => {
        const { id, clicked } = await drawTools.drawShape(readyMap, 'point');
        await waitForProfileFeatureById(page, id);

        await radial.openAt(readyMap, clicked[0]?.[0] ?? NaN, clicked[0]?.[1] ?? NaN);
        expect(await radial.targetId()).toBe(id);
        await expectMenu(radial, [...SHAPE_SLICES, 'lock'].sort(), POLYGON_GEOMETRY);
    });

    test('DT-131 a Range & Bearing line has the same menu as a drawn line', async ({ page, readyMap, drawTools, radial }, testInfo) => {
        const name = tagOf(testInfo);
        await drawTools.openTool('Range & Bearing');
        await drawTools.rbName.fill(name);
        await drawTools.setMeasure(drawTools.measureRow(drawTools.rbPane, 'Bearing'), '90');
        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(distance, 'km').click();
        await drawTools.setMeasure(distance, '1');
        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();

        const line = await waitForProfileFeature(page, name);
        const [lng, lat] = clickPoint(line);
        await radial.openAt(readyMap, lng, lat);
        expect(await radial.targetId()).toBe(line.id);
        await expectMenu(radial, SHAPE_SLICES, LINE_GEOMETRY);
    });

    test('DT-132 Range Rings give the ring the polygon menu and the origin the point menu', async ({ page, readyMap, drawTools, radial }, testInfo) => {
        const { origin, rim } = await createRings(page, drawTools, tagOf(testInfo));

        // A ring has no fill, so click its outline
        const [rimLng, rimLat] = outerRing(rim.geometry)[0] ?? [NaN, NaN];
        await radial.openAt(readyMap, rimLng, rimLat);
        expect(await radial.targetId()).toBe(rim.id);
        await expectMenu(radial, SHAPE_SLICES, POLYGON_GEOMETRY);

        await readyMap.page.keyboard.press('Escape');
        await expect(radial.popup).toBeHidden();
        const [originLng, originLat] = origin.geometry.coordinates as unknown as LngLat;
        await radial.openAt(readyMap, originLng, originLat);
        expect(await radial.targetId()).toBe(origin.id);
        await expectMenu(radial, [...SHAPE_SLICES, 'lock'].sort(), POLYGON_GEOMETRY);
    });

    test('DT-133 clicking overlapping shapes shows a picker of exactly those shapes and picking one opens its menu', async ({ page, readyMap, drawTools, radial }) => {
        const circle = await drawTools.drawShape(readyMap, 'circle', [[0.36, 0.36], [0.46, 0.36]]);
        const polygon = await drawTools.drawShape(readyMap, 'polygon', [[0.38, 0.30], [0.52, 0.30], [0.52, 0.44], [0.38, 0.44]]);
        await waitForProfileFeatureById(page, circle.id);
        await waitForProfileFeatureById(page, polygon.id);

        // Inside both: right of the circle's centre and inside the polygon's left edge
        const { lngLat: [lng, lat] } = await drawTools.canvasPoint(readyMap, 0.42, 0.36);
        await radial.openPickerAt(readyMap, lng, lat);

        // Nothing but this test's two shapes may be in the list
        expect((await radial.pickerIds()).sort()).toEqual([circle.id, polygon.id].sort());
        await expect(radial.pickerRows).toHaveCount(2);

        // Each entry shows the shape's name and its type
        const ids = await radial.pickerIds();
        for (const row of await radial.pickerRows.all()) {
            await expect(row).toHaveText(/^New Feature\s*Drawn \w+/);
        }
        await expect(radial.pickerRows.nth(ids.indexOf(circle.id))).toContainText('Drawn Circle');
        await radial.pickerRows.nth(ids.indexOf(circle.id)).click();
        await expect(radial.slices.first()).toBeVisible();
        expect(await radial.targetId()).toBe(circle.id);
        expect((await radial.sliceIds()).sort()).toEqual(SHAPE_SLICES);
    });
});

const FORMAT_TITLES = ['Decimal Degrees', 'Degrees Minutes', 'Degrees Minutes Seconds', 'Military Grid Reference System', 'Universal Transverse Mercator'];
const ADD_ITEMS = ['Add Attachment', 'Add External Links', 'Add Video', 'Add Sensor'];

test.describe('Shape details', () => {
    test.describe.configure({ mode: 'default' });
    setupShapes();

    // The pane every shape's draw lands on: sections shared by all of them
    async function expectCommonSections(details: FeatureDetails, name: string): Promise<void> {
        await expect(details.panel.getByText(name, { exact: true }).first()).toBeVisible();
        for (const button of [details.zoomTo, details.share, details.deleteButton, details.moreActions]) {
            await expect(button).toBeVisible();
        }
        await expect(details.detailsTab).toBeVisible();
        await expect(details.debugTab).toBeVisible();
        for (const label of ['Center', 'Creator', 'Remarks', 'Attachments']) {
            await expect(details.label(label)).toBeVisible();
        }
        for (const title of FORMAT_TITLES) {
            await expect(details.panel.getByTitle(title, { exact: true })).toBeVisible();
        }
    }

    test('DT-134 the details pane for a line shows Center, Length and the line More Actions without Navigate, Lock On or Breadcrumb', async ({ readyMap, drawTools, details }) => {
        await drawTools.drawShape(readyMap, 'line');
        await expectCommonSections(details, 'New Feature');

        await expect(details.panel.getByText('Line', { exact: true })).toBeVisible();
        await expect(details.panel).toContainText(/Stroke\s*#[0-9A-F]{6}/i);
        await expect(details.label('Length')).toBeVisible();
        for (const title of ['Feet', 'Yards', 'Meters', 'Kilometers', 'Miles']) {
            await expect(details.panel.getByTitle(title, { exact: true })).toBeVisible();
        }
        for (const absent of [details.navigate, details.lockOn, details.breadcrumb]) {
            await expect(absent).toHaveCount(0);
        }

        await details.moreActions.click();
        for (const action of ['Edit Geometry', 'Buffer', 'Convert to Route', ...ADD_ITEMS]) {
            await expect(details.action(action)).toBeVisible();
        }
    });

    test('DT-135 the details pane for a polygon, rectangle and sector shows Area and the polygon More Actions', async ({ page, readyMap, drawTools, details }) => {
        for (const kind of ['polygon', 'rectangle', 'sector'] as const) {
            await drawTools.drawShape(readyMap, kind);
            await expectCommonSections(details, 'New Feature');

            await expect(details.panel.getByText('Polygon', { exact: true })).toBeVisible();
            await expect(details.panel).toContainText(/Stroke\s*#[0-9A-F]{6}/i);
            await expect(details.panel).toContainText(/Fill\s*#[0-9A-F]{6}/i);
            await expect(details.label('Area')).toBeVisible();
            for (const title of ['Square Feet', 'Square Meters', 'Acres', 'Hectares']) {
                await expect(details.panel.getByTitle(title, { exact: true })).toBeVisible();
            }

            await details.moreActions.click();
            for (const action of ['Edit Geometry', 'Buffer', 'Add Geofence', ...ADD_ITEMS]) {
                await expect(details.action(action), `${kind}: ${action}`).toBeVisible();
            }
            await expect(details.action('Convert to Route')).toHaveCount(0);
            await page.keyboard.press('Escape');
        }
    });

    test('DT-136 the details pane for a circle shows Area and an editable Radius, a range ring has a stroke and no fill', async ({ page, readyMap, drawTools, radial, details }, testInfo) => {
        await drawTools.drawShape(readyMap, 'circle');
        await expectCommonSections(details, 'New Feature');
        await expect(details.panel.getByText('Circle', { exact: true })).toBeVisible();
        await expect(details.panel).toContainText(/Fill\s*#[0-9A-F]{6}/i);
        await expect(details.label('Area')).toBeVisible();
        await expect(details.label('Radius')).toBeVisible();
        for (const title of ['Feet', 'Yards', 'Meters', 'Kilometers', 'Miles']) {
            await expect(details.panel.getByTitle(title, { exact: true })).toBeVisible();
        }
        // The pencil shows on hover
        await details.radiusRow.hover();
        await expect(details.radiusRow.getByTitle('Edit')).toBeVisible();

        // The ring has its own pane, opened from its menu (rings are created at the map centre)
        const { rim } = await createRings(page, drawTools, tagOf(testInfo));
        const [rimLng, rimLat] = outerRing(rim.geometry)[0] ?? [NaN, NaN];
        await radial.openAt(readyMap, rimLng, rimLat);
        expect(await radial.targetId()).toBe(rim.id);
        await radial.clickSlice('view');

        await expect(page).toHaveURL(new RegExp(`/cot/${rim.id}`));
        await expect(details.panel.getByText('Circle', { exact: true })).toBeVisible();
        await expect(details.panel).toContainText(/Stroke\s*#[0-9A-F]{6}/i);
        await expect(details.panel).not.toContainText(/Fill/);
    });

    test('DT-137 the details pane for a drawn point and a ring origin shows Location and the point actions', async ({ page, readyMap, drawTools, radial, details }, testInfo) => {
        const pointActions = [details.zoomTo, details.navigate, details.lockOn, details.share, details.breadcrumb, details.deleteButton, details.moreActions];
        const expectPointPane = async (): Promise<void> => {
            await expect(details.label('Location')).toBeVisible();
            for (const title of FORMAT_TITLES) {
                await expect(details.panel.getByTitle(title, { exact: true })).toBeVisible();
            }
            for (const button of pointActions) {
                await expect(button).toBeVisible();
            }
        };

        const { id } = await drawTools.drawShape(readyMap, 'point');
        await expectPointPane();
        await expect(details.panel).toContainText('Friendly · Civilian');
        await expect(details.panel).toContainText(/Gnd › Equip › Vehic/);
        expect((await waitForProfileFeatureById(page, id)).properties.type).toBe('a-f-G-E-V-C');

        const { origin } = await createRings(page, drawTools, tagOf(testInfo));
        const [lng, lat] = origin.geometry.coordinates as unknown as LngLat;
        await radial.openAt(readyMap, lng, lat);
        expect(await radial.targetId()).toBe(origin.id);
        await radial.clickSlice('view');
        await expect(page).toHaveURL(new RegExp(`/cot/${origin.id}`));
        await expectPointPane();
        await expect(details.panel).toContainText('Unknown point');
        await expect(details.panel).toContainText(/Spot\s*·\s*#[0-9A-F]{6}/);
    });

    test('DT-138 Delete in the details pane asks for confirmation, X keeps the shape and Delete removes it', async ({ page, readyMap, drawTools, details }) => {
        const { id } = await drawTools.drawShape(readyMap, 'line');
        await waitForProfileFeatureById(page, id);
        const confirm = page.locator('.modal-content').filter({ hasText: 'Deletion Confirmation' });

        await details.deleteButton.click();
        await expect(confirm).toBeVisible();
        await confirm.getByLabel('Close').click();
        await expect(confirm).toBeHidden();
        await expect.poll(async () => (await readyMap.renderedIds()).has(id), { message: 'the line should stay on the map' }).toBe(true);
        expect((await apiListProfileFeatures(page)).some((feat) => feat.id === id)).toBe(true);

        await details.deleteButton.click();
        await expect(confirm).toBeVisible();
        await confirm.locator('.btn-danger').filter({ hasText: 'Delete' }).click();

        await expect.poll(async () => (await readyMap.renderedIds()).has(id), { message: 'the line should leave the map' }).toBe(false);
        await expect.poll(async () => (await apiListProfileFeatures(page)).some((feat) => feat.id === id), {
            timeout: 45_000,
            message: 'the line should be deleted on the server',
        }).toBe(false);
    });
});

// Corner points of a saved shape: the line's points, or the polygon ring without its closing repeat
const cornersOf = (feat: ProfileFeature): LngLat[] => {
    const geometry = feat.geometry as { type: string; coordinates: unknown };
    if (geometry.type === 'Point') return [geometry.coordinates as LngLat];
    if (geometry.type === 'LineString') return geometry.coordinates as LngLat[];
    return outerRing(geometry).slice(0, -1);
};

const near = (a: LngLat, b: LngLat): boolean => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

// The moved corner is gone, the drop is there, and every other corner is unchanged
function expectOnlyMoved(before: LngLat[], after: LngLat[], from: LngLat, to: LngLat): void {
    expect(after).toHaveLength(before.length);
    expect(after.some((c) => near(c, to)), `a corner should be at ${to.join(', ')}`).toBe(true);
    expect(after.some((c) => near(c, from)), 'the dragged corner should have left its old place').toBe(false);
    for (const corner of before.filter((c) => !near(c, from))) {
        expect(after.some((c) => near(c, corner)), `corner ${corner.join(', ')} should be unchanged`).toBe(true);
    }
}

test.describe('Shape edit', () => {
    test.describe.configure({ mode: 'default' });
    setupShapes();

    type Kind = 'point' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'sector';

    // Draw a shape, open Edit from its menu and wait until the editor has drawn its handles
    async function startEdit(
        page: Page,
        map: MapPage,
        drawTools: DrawTools,
        radial: { openAt(map: MapPage, lng: number, lat: number): Promise<void>; clickSlice(id: string): Promise<void> },
        kind: Kind,
    ): Promise<{ id: string; saved: ProfileFeature; clicked: LngLat[] }> {
        const { id, clicked } = await drawTools.drawShape(map, kind);
        const saved = await waitForProfileFeatureById(page, id);
        const [lng, lat] = kind === 'circle' || kind === 'point' ? clicked[0] as LngLat : clickPoint(saved);
        await radial.openAt(map, lng, lat);
        await radial.clickSlice('edit');

        await expect(page.getByText('Editing Existing Feature', { exact: true })).toBeVisible();
        const corners = cornersOf(saved).length;
        const expected = kind === 'point'
            ? { vertices: 0, midpoints: 0, selectedPoints: 1 }
            : { vertices: corners, midpoints: kind === 'line' ? corners - 1 : corners, selectedPoints: 0 };
        await expect.poll(() => map.editHandles(), { message: 'the editor should draw its handles' }).toEqual(expected);
        return { id, saved, clicked };
    }

    // Finish and wait for the saved shape to differ from what it was
    async function finishEdit(page: Page, drawTools: DrawTools, id: string, was: ProfileFeature): Promise<ProfileFeature> {
        await drawTools.finishDrawing.click();
        await expect(page.getByText('Editing Existing Feature', { exact: true })).toBeHidden();
        let now = was;
        await expect.poll(async () => {
            now = await waitForProfileFeatureById(page, id);
            return JSON.stringify(now.geometry);
        }, { timeout: 30_000, message: 'the edited shape should be saved' }).not.toBe(JSON.stringify(was.geometry));
        return now;
    }

    // Drag one corner of the saved shape and check it landed there with the rest untouched
    async function dragCorner(
        kind: Kind,
        corner: (saved: ProfileFeature, clicked: LngLat[]) => LngLat,
        delta: [number, number],
        { page, readyMap, drawTools, radial }: { page: Page; readyMap: MapPage; drawTools: DrawTools; radial: Parameters<typeof startEdit>[3] },
    ): Promise<void> {
        const { id, saved, clicked } = await startEdit(page, readyMap, drawTools, radial, kind);
        const from = corner(saved, clicked);
        const to = await drawTools.dragVertex(readyMap, from, delta[0], delta[1]);

        const after = await finishEdit(page, drawTools, id, saved);
        expectOnlyMoved(cornersOf(saved), cornersOf(after), from, to);
    }

    test('DT-139 editing a line shows vertex and midpoint handles and saves the dragged vertex', async ({ page, readyMap, drawTools, radial }) => {
        await dragCorner('line', (_saved, clicked) => clicked[2] as LngLat, [60, 50], { page, readyMap, drawTools, radial });
    });

    test('DT-140 a dragged polygon corner is saved at its new position', async ({ page, readyMap, drawTools, radial }) => {
        await dragCorner('polygon', (_saved, clicked) => clicked[2] as LngLat, [50, 40], { page, readyMap, drawTools, radial });
    });

    test('DT-141 a dragged rectangle corner is saved at its new position', async ({ page, readyMap, drawTools, radial }) => {
        await dragCorner('rectangle', (saved) => cornersOf(saved)[2] as LngLat, [40, 30], { page, readyMap, drawTools, radial });
    });

    test('DT-142 editing a circle resizes it and keeps it round', async ({ page, readyMap, drawTools, radial }) => {
        test.fail();
        const { id, saved } = await startEdit(page, readyMap, drawTools, radial, 'circle');
        const ring = cornersOf(saved);
        const east = ring.reduce((best, c) => (c[0] > best[0] ? c : best), ring[0] as LngLat);
        await drawTools.dragVertex(readyMap, east, 40, 0);

        const after = cornersOf(await finishEdit(page, drawTools, id, saved));
        const centre: LngLat = [
            after.reduce((sum, c) => sum + c[0], 0) / after.length,
            after.reduce((sum, c) => sum + c[1], 0) / after.length,
        ];
        const radii = after.map((c) => haversineKm(centre, c));
        const mean = radii.reduce((sum, r) => sum + r, 0) / radii.length;
        const wasMean = ring.reduce((sum, c) => sum + haversineKm(centre, c), 0) / ring.length;
        expect(mean, 'the circle should grow').toBeGreaterThan(wasMean);
        expect((Math.max(...radii) - Math.min(...radii)) / mean, 'the circle should stay round').toBeLessThan(0.02);
    });

    test('DT-143 a dragged sector tip is saved at its new position', async ({ page, readyMap, drawTools, radial }) => {
        await dragCorner('sector', (_saved, clicked) => clicked[0] as LngLat, [30, 25], { page, readyMap, drawTools, radial });
    });

    test('DT-144 a point moved with Edit is saved at the new location', async ({ page, readyMap, drawTools, radial }) => {
        const { id, saved, clicked } = await startEdit(page, readyMap, drawTools, radial, 'point');
        const to = await drawTools.dragVertex(readyMap, clicked[0] as LngLat, 60, 40);

        const after = await finishEdit(page, drawTools, id, saved);
        const [lng, lat] = after.geometry.coordinates as unknown as LngLat;
        expect(lng).toBeCloseTo(to[0], 6);
        expect(lat).toBeCloseTo(to[1], 6);
    });

    test('DT-145 Split cuts a line at the clicked spot into two lines and removes the original', async ({ page, readyMap, drawTools, radial }) => {
        const { id, clicked } = await drawTools.drawShape(readyMap, 'line');
        const original = await waitForProfileFeatureById(page, id);
        const [a, b] = original.geometry.coordinates as unknown as LngLat[];

        // A quarter of the way along the first segment, away from both ends
        const cut: LngLat = [
            (a?.[0] ?? 0) + ((b?.[0] ?? 0) - (a?.[0] ?? 0)) / 4,
            (a?.[1] ?? 0) + ((b?.[1] ?? 0) - (a?.[1] ?? 0)) / 4,
        ];
        await radial.openAt(readyMap, cut[0], cut[1]);
        expect(await radial.targetId()).toBe(id);
        await radial.clickSlice('geometry-change');
        await expect(radial.slice('geometry-split')).toBeVisible();
        await radial.clickSlice('geometry-split');

        const parts = async (): Promise<ProfileFeature[]> => (await apiListProfileFeatures(page))
            .filter((feat) => feat.properties.callsign === 'New Feature (1)' || feat.properties.callsign === 'New Feature (2)');
        await expect.poll(async () => (await parts()).length, { timeout: 45_000, message: 'both halves should reach the server' }).toBe(2);
        await expect.poll(async () => (await apiListProfileFeatures(page)).some((feat) => feat.id === id), {
            timeout: 45_000,
            message: 'the original line should be removed',
        }).toBe(false);

        const first = (await parts()).find((feat) => feat.properties.callsign === 'New Feature (1)');
        const second = (await parts()).find((feat) => feat.properties.callsign === 'New Feature (2)');
        const one = first?.geometry.coordinates as unknown as LngLat[];
        const two = second?.geometry.coordinates as unknown as LngLat[];

        // The halves meet at the clicked spot and together keep the original ends
        expect(haversineKm(one.at(-1) as LngLat, two[0] as LngLat)).toBeLessThan(0.001);
        expect(haversineKm(one.at(-1) as LngLat, cut)).toBeLessThan(0.005);
        expect(near(one[0] as LngLat, clicked[0] as LngLat)).toBe(true);
        expect(near(two.at(-1) as LngLat, clicked[2] as LngLat)).toBe(true);
    });

    for (const kind of ['point', 'line', 'polygon', 'rectangle', 'circle', 'sector'] as const) {
        test(`DT-146 Buffer around a ${kind} creates a (Buffer) polygon at the chosen radius and keeps the ${kind}`, async ({ page, readyMap, drawTools, radial, buffer, details }) => {
            const { id, clicked } = await drawTools.drawShape(readyMap, kind);
            const source = await waitForProfileFeatureById(page, id);
            const [lng, lat] = kind === 'circle' || kind === 'point' ? clicked[0] as LngLat : clickPoint(source);

            // Leave the details pane the draw opened, so a pane opening after Apply would show
            await readyMap.closeMenu.click();
            await expect(details.debugTab).toBeHidden();

            await radial.openAt(readyMap, lng, lat);
            expect(await radial.targetId()).toBe(id);
            await radial.clickSlice('geometry-change');
            await expect(radial.slice('geometry-buffer')).toBeVisible();
            await radial.clickSlice('geometry-buffer');
            await buffer.applyRadius(drawTools, 'm', '300');

            const shape = await waitForProfileFeature(page, 'New Feature (Buffer)');
            expect(shape.geometry.type).toBe('Polygon');
            const distances = bufferDistancesKm(source.geometry, shape.geometry);
            expect(distances.length).toBeGreaterThan(4);
            for (const km of distances) {
                expect(km).toBeCloseTo(0.3, 2);
            }

            // The original is kept and no pane opened for either shape
            expect((await apiListProfileFeatures(page)).some((feat) => feat.id === id)).toBe(true);
            await expect(details.debugTab).toBeHidden();
            expect(new URL(page.url()).pathname).not.toContain('/cot/');
        });
    }
});

