import { Buffer } from 'node:buffer';
import type { Locator } from '@playwright/test';
import { test, expect } from '../lib/fixtures.ts';
import { DrawTools } from '../pages/DrawTools.ts';
import {
    type ProfileFeature,
    apiListProfileFeatures,
    apiDeleteProfileFeature,
    cleanupProfileFeatures,
    cleanupNewFeatures,
    newFeaturesAfterSettle,
    snapshotFeatureIds,
    waitForProfileFeature,
    waitForNewFeatures,
    apiGetCoreEvent,
    apiListCoreEvents,
    cleanupCoreEvents,
} from '../lib/features.ts';

const PREFIX = 'QA-TEST-DT';
const CHANNEL = 'DEMO - Demonstrations';

// 1x1 transparent PNG
const PNG_1X1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
);

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

const DRAW_TOOL_LABELS = ['Draw Point', 'Draw Line', 'Draw Polygon', 'Draw Rectangle', 'Draw Circle', 'Draw Sector'];

test.describe('Drawing Tools menu', () => {

    test('DT-01 Drawing Tools menu lists the 13 tools', async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openMenu();
        await expect(drawTools.toolRows).toHaveText(DrawTools.TOOLS);
    });

    test('DT-02 tool search filters the list and the clear button restores it', async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openMenu();
        await drawTools.searchToggle.click();

        await drawTools.searchInput.fill('draw');
        await expect(drawTools.toolRows).toHaveText(DRAW_TOOL_LABELS);

        await drawTools.searchClear.click();
        await expect(drawTools.toolRows).toHaveText(DrawTools.TOOLS);

        await drawTools.searchInput.fill('quick');
        await expect(drawTools.toolRows).toHaveText(['Quick Pic']);
    });

    test('DT-03 closing the menu without picking a tool opens nothing', async ({ readyMap, drawTools }) => {
        await drawTools.openMenu();
        await readyMap.canvas.first().click({ position: { x: 150, y: 150 } });

        await expect(drawTools.menu).toBeHidden();
        await expect(drawTools.panes()).toHaveCount(0);
        await expect(drawTools.cancelEditing).toHaveCount(0);
    });

    test('DT-04 switching draw modes swaps the bottom toolbar', async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openTool('Draw Line');
        await expect(drawTools.modeToolbar('Line')).toBeVisible();

        await drawTools.openTool('Draw Polygon');
        await expect(drawTools.modeToolbar('Polygon')).toBeVisible();
        await expect(drawTools.modeToolbar('Line')).toBeHidden();

        await drawTools.cancelEditing.click();
        await expect(drawTools.modeToolbar('Polygon')).toBeHidden();
    });

    test('DT-05 Escape with the menu open causes no error', async ({ readyMap: _readyMap, drawTools, pageErrors }) => {
        await drawTools.openMenu();
        await drawTools.page.keyboard.press('Escape');

        await expect(drawTools.page.getByText('Website Error')).toHaveCount(0);
        await expect(drawTools.menu).toBeHidden();
        expect(pageErrors).toHaveLength(0);
    });

    test('DT-06 search with no match shows No Tools and clears back', async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openMenu();
        await drawTools.searchToggle.click();

        await drawTools.searchInput.fill('zzzz');
        await expect(drawTools.noTools).toBeVisible();
        await expect(drawTools.toolRows).toHaveCount(0);

        await drawTools.searchClear.click();
        await expect(drawTools.toolRows).toHaveText(DrawTools.TOOLS);
    });

    test('DT-07 a second tool pane leaves one active tool or does not cover the first', async ({ readyMap: _readyMap, drawTools }) => {
        test.fail();
        await drawTools.openCoordinateEntry();

        const rangePane = drawTools.pane('Range & Bearing');
        await drawTools.openTool('Range & Bearing');
        await expect(rangePane).toBeVisible();

        const first = await drawTools.coordPane.boundingBox();
        const second = await rangePane.boundingBox();
        const firstStillOpen = await drawTools.coordPane.isVisible();
        const overlap = first !== null && second !== null
            && first.x < second.x + second.width && second.x < first.x + first.width
            && first.y < second.y + second.height && second.y < first.y + first.height;

        expect(!firstStillOpen || !overlap).toBe(true);
    });
});

test.describe('Coordinate Input', () => {

    test.beforeEach(async ({ page, readyMap: _readyMap, drawTools }) => {
        await cleanupProfileFeatures(page, PREFIX);
        await drawTools.openCoordinateEntry();
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, PREFIX);
    });

    test('DT-08 Coordinate Entry pane shows all controls', async ({ drawTools }) => {
        await expect(drawTools.coordPane.getByText('Name', { exact: true })).toBeVisible();
        await expect(drawTools.coordPane.getByText('Coordinates', { exact: true })).toBeVisible();

        for (const format of DrawTools.FORMATS) {
            await expect(drawTools.formatTab(format)).toBeVisible();
        }

        for (const label of Object.keys(DrawTools.POINT_TYPES)) {
            await expect(drawTools.pointType(label)).toBeVisible();
        }

        await expect(drawTools.createPoint).toBeVisible();
    });

    test('DT-09 Create Point at map center with the default DD format', async ({ readyMap, drawTools }) => {
        const state = await readyMap.state();
        expect(state, 'map state should be readable').not.toBeNull();
        const lat = round6(state?.lat ?? NaN);
        const lng = round6(state?.lng ?? NaN);

        await expect(drawTools.activeFormat()).toHaveText('DD');
        await expect(drawTools.coordDisplay).toHaveText(`${lat}, ${lng}`);

        const name = `${PREFIX}-09`;
        await drawTools.nameInput.fill(name);
        await drawTools.createPoint.click();
        await expect(drawTools.coordPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.geometry.type).toBe('Point');
        expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(lng, 5);
        expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(lat, 5);

        // Creation flies the map to the point at zoom 14
        await expect.poll(() => readyMap.hash()?.zoom, { timeout: 15_000 }).toBe(14);
    });

    test('DT-10 format switch converts the value and DD restores the original', async ({ drawTools }) => {
        const original = await drawTools.coordinatesText();

        const seen: string[] = [original];
        for (const format of ['DM', 'DMS', 'MGRS', 'UTM']) {
            await drawTools.formatTab(format).click();
            const text = await drawTools.coordinatesText();
            expect(text.length, `${format} should render a value`).toBeGreaterThan(0);
            expect(seen, `${format} should differ from the other formats`).not.toContain(text);
            seen.push(text);
        }

        await drawTools.formatTab('DD').click();
        await expect(drawTools.coordDisplay).toHaveText(original);
    });

    test('DT-11 a point typed in each format lands on the same coordinates', async ({ readyMap, drawTools }) => {
        test.setTimeout(240_000);
        const state = await readyMap.state();
        const lat = round6(state?.lat ?? NaN);
        const lng = round6(state?.lng ?? NaN);

        for (const format of DrawTools.FORMATS) {
            // The pane closed after the previous creation
            if (!await drawTools.coordPane.isVisible()) {
                await drawTools.openCoordinateEntry();
            }
            await drawTools.nameInput.fill(`${PREFIX}-11-${format}`);
            await drawTools.formatTab(format).click();

            // Round-trip: retype the converted value and submit it with Enter
            const shown = await drawTools.coordinatesText();
            await drawTools.setCoordinates(shown);
            await drawTools.coordInput.press('Enter');
            await expect(drawTools.coordPane).toBeHidden();

            const feature = await waitForProfileFeature(drawTools.page, `${PREFIX}-11-${format}`);
            const tolerance = format === 'MGRS' || format === 'UTM' ? 2 : 4;
            expect(feature.geometry.coordinates[0] ?? NaN, `${format} longitude`).toBeCloseTo(lng, tolerance);
            expect(feature.geometry.coordinates[1] ?? NaN, `${format} latitude`).toBeCloseTo(lat, tolerance);
        }
    });

    test('DT-12 each point type is saved with the matching CoT type', async ({ drawTools }) => {
        test.setTimeout(240_000);
        let index = 0;
        for (const [label, cotType] of Object.entries(DrawTools.POINT_TYPES)) {
            if (!await drawTools.coordPane.isVisible()) {
                await drawTools.openCoordinateEntry();
            }
            const name = `${PREFIX}-12-${index}`;
            await drawTools.nameInput.fill(name);
            await drawTools.pointType(label).click();
            await drawTools.createPoint.click();
            await expect(drawTools.coordPane).toBeHidden();

            const feature = await waitForProfileFeature(drawTools.page, name);
            expect(feature.properties.type, `${label} should store type ${cotType}`).toBe(cotType);
            index += 1;
        }
    });

    test('DT-13 invalid coordinates show a validation error', async ({ drawTools }) => {
        await drawTools.setCoordinates('999, 999');
        await expect(drawTools.coordError).toHaveText('Latitude must be between -90° and 90°');
        // The confirm button is withheld while the value is invalid
        await expect(drawTools.doneEditing).toBeHidden();
    });

    test.describe('clipboard', () => {
        test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

        test('DT-14 copy puts the displayed value on the clipboard', async ({ drawTools }) => {
            const shown = await drawTools.coordinatesText();

            await drawTools.coordDisplay.hover();
            await drawTools.copyCoordinates.click();
            await expect(drawTools.coordSection.getByTitle('Copied')).toBeVisible();

            const clipboard = await drawTools.page.evaluate(() => navigator.clipboard.readText());
            expect(clipboard).toBe(shown);
        });
    });

    test('DT-15 empty name creates a point called New Feature', async ({ drawTools }) => {
        const before = (await apiListProfileFeatures(drawTools.page)).map((feat) => feat.id);

        await drawTools.createPoint.click();
        await expect(drawTools.coordPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, 'New Feature');
        expect(before).not.toContain(feature.id);

        // Default-named point carries no QA-TEST prefix, so delete it by id here
        await apiDeleteProfileFeature(drawTools.page, feature.id);
    });

    test('DT-16 closing the pane creates nothing', async ({ drawTools }) => {
        await drawTools.nameInput.fill(`${PREFIX}-16`);
        await drawTools.paneClose(drawTools.coordPane).click();
        await expect(drawTools.coordPane).toBeHidden();

        await drawTools.page.waitForTimeout(3000);
        const leftovers = (await apiListProfileFeatures(drawTools.page))
            .filter((feat) => feat.properties.callsign.startsWith(PREFIX));
        expect(leftovers).toHaveLength(0);
    });

    test('DT-17 series of points by type and format', async ({ readyMap, drawTools }) => {
        test.setTimeout(240_000);
        const state = await readyMap.state();
        const lat = round6(state?.lat ?? NaN);
        const lng = round6(state?.lng ?? NaN);

        const combos: Array<{ label: string; format: string }> = [
            { label: 'Friendly Point', format: 'DM' },
            { label: 'Hostile Point', format: 'MGRS' },
            { label: 'Neutral Point', format: 'DMS' },
        ];

        for (const [index, combo] of combos.entries()) {
            if (!await drawTools.coordPane.isVisible()) {
                await drawTools.openCoordinateEntry();
            }
            const name = `${PREFIX}-17-${index}`;
            await drawTools.nameInput.fill(name);
            await drawTools.pointType(combo.label).click();

            // Switching format converts the prefilled value without moving the point
            await drawTools.formatTab(combo.format).click();
            await drawTools.createPoint.click();
            await expect(drawTools.coordPane).toBeHidden();

            const feature = await waitForProfileFeature(drawTools.page, name);
            expect(feature.properties.type).toBe(DrawTools.POINT_TYPES[combo.label]);
            expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(lng, 4);
            expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(lat, 4);
        }
    });

    test('DT-18 the exact latitude and longitude limits create; one step past is rejected', async ({ drawTools }) => {
        const name = `${PREFIX}-18`;
        await drawTools.nameInput.fill(name);
        await drawTools.setCoordinates('90, 180');
        await drawTools.coordInput.press('Enter');
        await expect(drawTools.coordPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(180, 5);
        expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(90, 5);

        await drawTools.openCoordinateEntry();
        await drawTools.setCoordinates('90.000001, 0');
        await expect(drawTools.coordError).toHaveText('Latitude must be between -90° and 90°');

        await drawTools.coordInput.fill('0, 180.000001');
        await expect(drawTools.coordError).toHaveText('Longitude must be between -180° and 180°');
    });

    test('DT-19 swapped latitude and longitude is rejected', async ({ drawTools }) => {
        // Typing the center as lng,lat puts 100+ in the latitude slot
        await drawTools.setCoordinates('100, 40');
        await expect(drawTools.coordError).toHaveText('Latitude must be between -90° and 90°');
        await expect(drawTools.doneEditing).toBeHidden();
    });

    test('DT-20 a value that does not match the selected format is rejected', async ({ drawTools }) => {
        await drawTools.formatTab('MGRS').click();
        await drawTools.setCoordinates('40.4, -111.9');
        await expect(drawTools.coordError).not.toBeEmpty();
        await expect(drawTools.doneEditing).toBeHidden();
    });

    test('DT-21 special characters and a long name are stored as plain text', async ({ drawTools, pageErrors }) => {
        const name = `${PREFIX}-21-<img src=x onerror=alert(1)>-${'x'.repeat(40)}`;
        const dialogs: string[] = [];
        drawTools.page.on('dialog', (dialog) => {
            dialogs.push(dialog.type());
            dialog.dismiss().catch(() => undefined);
        });

        await drawTools.nameInput.fill(name);
        await drawTools.createPoint.click();
        await expect(drawTools.coordPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.properties.callsign).toBe(name);
        expect(dialogs, 'markup in the name must not execute').toHaveLength(0);
        expect(pageErrors).toHaveLength(0);
    });

    test('DT-22 double-click on Create Point creates exactly one point', async ({ drawTools }) => {
        test.fail();
        const name = `${PREFIX}-22`;
        const before = await snapshotFeatureIds(drawTools.page);
        await drawTools.nameInput.fill(name);
        await drawTools.createPoint.dblclick();
        await expect(drawTools.coordPane).toBeHidden();

        // Anchor on the first copy, then give a second one time to sync
        await waitForProfileFeature(drawTools.page, name);
        const created = await newFeaturesAfterSettle(drawTools.page, before);
        expect(created.filter((feat) => feat.properties.callsign === name)).toHaveLength(1);
    });

    test('DT-23 Create Point is blocked while a coordinate error is showing', async ({ drawTools }) => {
        test.fail();
        const name = `${PREFIX}-23`;
        const before = await snapshotFeatureIds(drawTools.page);
        await drawTools.nameInput.fill(name);
        await drawTools.setCoordinates('999, 999');
        await expect(drawTools.coordError).toBeVisible();

        await drawTools.createPoint.click();

        // Let a created point close the pane and sync before checking for it
        const created = await newFeaturesAfterSettle(drawTools.page, before);
        await expect(drawTools.coordPane).toBeVisible({ timeout: 1000 });
        expect(created.filter((feat) => feat.properties.callsign === name)).toHaveLength(0);
    });

    test('DT-24 the check button in the Coordinates field creates the point', async ({ drawTools }) => {
        const name = `${PREFIX}-24`;
        await drawTools.nameInput.fill(name);
        await drawTools.setCoordinates('39.5, -104.9');

        // Unlike Range & Bearing, confirming the value here submits the whole pane
        await drawTools.doneEditing.click();
        await expect(drawTools.coordPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(-104.9, 5);
        expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(39.5, 5);
    });

    test('DT-25 a 300 character name is capped or truncated', async ({ drawTools }) => {
        test.fail();
        const before = await snapshotFeatureIds(drawTools.page);
        await drawTools.nameInput.fill(`${PREFIX}-25-`.padEnd(300, 'x'));
        await drawTools.createPoint.click();
        await expect(drawTools.coordPane).toBeHidden();

        const [feature] = await waitForNewFeatures(drawTools.page, before);
        expect(feature?.properties.callsign.length ?? NaN).toBeLessThan(300);
    });

    test('DT-26 space separated and DMS pairs are accepted in the DD field', async ({ drawTools }) => {
        const nameA = `${PREFIX}-26-a`;
        await drawTools.nameInput.fill(nameA);
        await drawTools.setCoordinates('40.425 -111.975');
        await expect(drawTools.coordError).toHaveCount(0);
        await drawTools.coordInput.press('Enter');
        await expect(drawTools.coordPane).toBeHidden();
        const featureA = await waitForProfileFeature(drawTools.page, nameA);
        expect(featureA.geometry.coordinates[0] ?? NaN).toBeCloseTo(-111.975, 4);
        expect(featureA.geometry.coordinates[1] ?? NaN).toBeCloseTo(40.425, 4);

        await drawTools.openCoordinateEntry();
        const nameB = `${PREFIX}-26-b`;
        await drawTools.nameInput.fill(nameB);
        await drawTools.setCoordinates(`40° 25' 30", -111° 58' 30"`);
        await expect(drawTools.coordError).toHaveCount(0);
        await drawTools.coordInput.press('Enter');
        await expect(drawTools.coordPane).toBeHidden();
        const featureB = await waitForProfileFeature(drawTools.page, nameB);
        expect(featureB.geometry.coordinates[0] ?? NaN).toBeCloseTo(-111.975, 4);
        expect(featureB.geometry.coordinates[1] ?? NaN).toBeCloseTo(40.425, 4);
    });

    test('DT-27 DM and DMS values are 25.5000 and 30.00 after a format switch', async ({ readyMap, drawTools }) => {
        test.fail();
        // Reopen the pane over a known location so the converted values are exact
        await drawTools.paneClose(drawTools.coordPane).click();
        await readyMap.jumpTo(40.425, -111.975);
        await drawTools.openCoordinateEntry();
        await expect(drawTools.coordDisplay).toHaveText('40.425, -111.975');

        // Compare the numbers, ignoring the degree, minute and second symbols
        const plain = async (): Promise<string> =>
            (await drawTools.coordDisplay.innerText()).replace(/[°'"]/g, '').replace(/\s+/g, ' ').trim();

        await drawTools.formatTab('DM').click();
        await expect.poll(plain, { timeout: 1000 }).toBe('40 25.5000, -111 58.5000');

        await drawTools.formatTab('DMS').click();
        await expect.poll(plain, { timeout: 1000 }).toBe('40 25 30.00, -111 58 30.00');
    });

    test('DT-28 the edit button focuses the coordinates field', async ({ drawTools }) => {
        const original = await drawTools.coordinatesText();

        await drawTools.coordDisplay.hover();
        await drawTools.editCoordinates.click();
        await expect(drawTools.coordInput).toBeFocused();

        await drawTools.coordInput.fill('39.1, -105.2');
        await expect(drawTools.coordInput).toHaveValue('39.1, -105.2');
        expect(await drawTools.coordInput.inputValue()).not.toBe(original);
    });
});

test.describe('Create Event', () => {

    test.beforeEach(async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openTool('Create Event');
        await expect(drawTools.eventPane).toBeVisible();
        // The type picker loads presets then the symbol browser
        await expect(drawTools.typeFilter).toBeVisible({ timeout: 15_000 });
    });

    test.afterEach(async ({ page }) => {
        await cleanupCoreEvents(page, PREFIX);
    });

    // Fill the required fields and submit; returns the new event id from the URL
    async function submitEvent(drawTools: DrawTools, name: string): Promise<string> {
        await drawTools.eventName.fill(name);
        await drawTools.channelRow(CHANNEL).click();
        await expect(drawTools.createEvent).toBeEnabled();
        // Take the id from the POST, not the URL, which may still show an earlier event
        const [res] = await Promise.all([
            drawTools.page.waitForResponse((r) => r.url().includes('/api/core/event') && r.request().method() === 'POST'),
            drawTools.createEvent.click(),
        ]);
        expect(res.ok(), `event create should succeed, got HTTP ${res.status()}`).toBe(true);
        const { id } = await res.json() as { id: string };
        await drawTools.page.waitForURL(new RegExp(`/event/${id}`));
        return id;
    }

    test('DT-29 Create Event pane shows all controls', async ({ drawTools }) => {
        await expect(drawTools.eventName).toBeVisible();
        await expect(drawTools.eventPriority).toBeVisible();
        await expect(drawTools.typeFilter).toBeVisible();
        await expect(drawTools.affiliationSelect).toBeVisible();
        await expect(drawTools.statusSelect).toBeVisible();
        await expect(drawTools.coordSectionIn(drawTools.eventPane)).toBeVisible();
        await expect(drawTools.eventLocation).toBeVisible();
        await expect(drawTools.eventPane.getByText('Remarks', { exact: true })).toBeVisible();
        await expect(drawTools.channelFilter).toBeVisible();
        await expect(drawTools.channelWarning).toBeVisible();
        await expect(drawTools.createEvent).toBeDisabled();
    });

    test('DT-30 Create Event stays disabled until Name and a channel are set', async ({ drawTools }) => {
        await expect(drawTools.createEvent).toBeDisabled();

        await drawTools.eventName.fill(`${PREFIX}-30`);
        await expect(drawTools.createEvent).toBeDisabled();
        await expect(drawTools.channelWarning).toBeVisible();

        await drawTools.channelRow(CHANNEL).click();
        await expect(drawTools.createEvent).toBeEnabled();
        await expect(drawTools.channelWarning).toBeHidden();

        await drawTools.eventName.fill('');
        await expect(drawTools.createEvent).toBeDisabled();
    });

    test('DT-31 create event happy path', async ({ readyMap, drawTools }) => {
        const state = await readyMap.state();
        const lat = round6(state?.lat ?? NaN);
        const lng = round6(state?.lng ?? NaN);

        const id = await submitEvent(drawTools, `${PREFIX}-31`);
        await expect(drawTools.eventActions).toBeVisible();

        const event = await apiGetCoreEvent(drawTools.page, id);
        expect(event.name).toBe(`${PREFIX}-31`);
        expect(event.geometry.coordinates[0] ?? NaN).toBeCloseTo(lng, 5);
        expect(event.geometry.coordinates[1] ?? NaN).toBeCloseTo(lat, 5);
    });

    test('DT-32 each priority is saved on the event', async ({ drawTools }) => {
        test.setTimeout(300_000);
        for (const priority of ['low', 'medium', 'high', 'critical']) {
            if (!await drawTools.eventPane.isVisible()) {
                await drawTools.openTool('Create Event');
                await expect(drawTools.typeFilter).toBeVisible({ timeout: 15_000 });
            }
            await drawTools.eventPriority.selectOption(priority);
            const id = await submitEvent(drawTools, `${PREFIX}-32-${priority}`);
            const event = await apiGetCoreEvent(drawTools.page, id);
            expect(event.priority).toBe(priority);
        }
    });

    test('DT-33 the type filter narrows the list and clearing restores it', async ({ drawTools }) => {
        // Symbol sets load after the pane opens
        await expect.poll(() => drawTools.typeRows.count()).toBeGreaterThan(0);
        const before = await drawTools.typeRows.count();

        await drawTools.typeFilter.fill('hospital');
        await expect(drawTools.typeRows.first()).toContainText(/hospital/i);

        await drawTools.typeFilter.fill('');
        await expect.poll(() => drawTools.typeRows.count()).toBe(before);
    });

    test('DT-34 affiliation changes the saved event type', async ({ drawTools }) => {
        await drawTools.affiliationSelect.selectOption('Hostile');
        const id = await submitEvent(drawTools, `${PREFIX}-34`);

        // SIDC standard identity digit: 3 = Friendly (default), 6 = Hostile
        const event = await apiGetCoreEvent(drawTools.page, id);
        expect(event.type.charAt(3)).toBe('6');
    });

    test('DT-35 status changes the saved event type', async ({ drawTools }) => {
        await drawTools.statusSelect.selectOption('Damaged');
        const id = await submitEvent(drawTools, `${PREFIX}-35`);

        // SIDC status digit: 0 = Present (default); Damaged stores a non-default digit
        const event = await apiGetCoreEvent(drawTools.page, id);
        expect(event.type.charAt(6)).not.toBe('0');
    });

    test('DT-36 location free text is saved as typed', async ({ readyMap, drawTools }) => {
        const state = await readyMap.state();
        const lat = round6(state?.lat ?? NaN);
        const lng = round6(state?.lng ?? NaN);

        await drawTools.eventLocation.fill('QA Test Site 42');
        const id = await submitEvent(drawTools, `${PREFIX}-36`);

        const event = await apiGetCoreEvent(drawTools.page, id);
        expect(event.location).toBe('QA Test Site 42');
        expect(event.geometry.coordinates[0] ?? NaN).toBeCloseTo(lng, 5);
        expect(event.geometry.coordinates[1] ?? NaN).toBeCloseTo(lat, 5);
    });

    test('DT-37 remarks survive to the saved event', async ({ drawTools }) => {
        await drawTools.remarksEditor.click();
        await drawTools.page.keyboard.type('QA-TEST-DT-37 bold remark');
        const id = await submitEvent(drawTools, `${PREFIX}-37`);

        const event = await apiGetCoreEvent(drawTools.page, id);
        expect(event.remarks ?? '').toContain('QA-TEST-DT-37 bold remark');
    });

    test('DT-38 the channel filter narrows the list', async ({ drawTools }) => {
        await drawTools.channelFilter.fill('demon');
        await expect(drawTools.channelRows.first()).toContainText(/demon/i);

        await drawTools.channelFilter.fill('zzzz');
        await expect(drawTools.noChannels).toBeVisible();

        await drawTools.channelClear.click();
        await expect(drawTools.channelRow(CHANNEL).first()).toBeVisible();
    });

    test('DT-39 the coordinate field converts formats like Coordinate Entry', async ({ drawTools }) => {
        const section = drawTools.coordSectionIn(drawTools.eventPane);
        const display = section.locator('.cursor-pointer').first();
        const original = (await display.innerText()).trim();

        await section.getByRole('menuitem', { name: 'DM', exact: true }).click();
        await expect(display).not.toHaveText(original);

        await section.getByRole('menuitem', { name: 'DD', exact: true }).click();
        await expect(display).toHaveText(original);
    });

    test('DT-40 the Event pane shows the saved fields', async ({ drawTools }) => {
        await submitEvent(drawTools, `${PREFIX}-40`);
        await expect(drawTools.eventActions).toBeVisible();

        await expect(drawTools.page.getByText(/Active ·/)).toBeVisible();
        await expect(drawTools.page.getByText('Location', { exact: true })).toBeVisible();
        await expect(drawTools.page.getByText('Creator', { exact: true })).toBeVisible();
        await expect(drawTools.page.getByText('Remarks', { exact: true })).toBeVisible();
        await expect(drawTools.eventDelete).toBeVisible();
    });

    test('DT-41 deleting an event removes it everywhere', async ({ drawTools }) => {
        const id = await submitEvent(drawTools, `${PREFIX}-41`);

        await drawTools.eventDelete.click();
        await expect(drawTools.deleteConfirmModal).toBeVisible();
        await drawTools.deleteConfirmModal.locator('.btn-danger').click();
        await expect(drawTools.deleteConfirmModal).toBeHidden();

        await expect.poll(async () => {
            const items = await apiListCoreEvents(drawTools.page);
            return items.some((event) => event.id === id);
        }, { timeout: 15_000 }).toBe(false);
    });
});

test.describe('Quick Pic', () => {

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, PREFIX);
    });

    test('DT-42 Quick Pic pane shows the hint and Take Photo button', async ({ readyMap: _readyMap, drawTools }) => {
        await drawTools.openTool('Quick Pic');
        await expect(drawTools.quickPane).toBeVisible();
        await expect(drawTools.quickHint).toBeVisible();
        await expect(drawTools.takePhoto).toBeEnabled();
    });

    test('DT-43 a photo creates an attached marker at the current location', async ({ readyMap, drawTools }) => {
        await drawTools.openTool('Quick Pic');
        await drawTools.quickFileInput.setInputFiles({
            name: `${PREFIX}-43.png`,
            mimeType: 'image/png',
            buffer: PNG_1X1,
        });

        await drawTools.page.waitForURL(/\/cot\//, { timeout: 30_000 });
        const feature = await waitForProfileFeature(drawTools.page, `${PREFIX}-43`);
        expect(feature.properties.type).toBe('b-i-x-i');
        expect(feature.properties.attachments).toHaveLength(1);
        // The GPS store reports 0,0 while showing No Fix and Quick Pic trusts it,
        // so without a fix the marker lands at 0,0 - matches the sheet's observation
        expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(0, 6);
        expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(0, 6);

        await expect(drawTools.page.getByText('Attachments')).toBeVisible();
        await expect.poll(() => readyMap.hash()?.zoom ?? 0, { timeout: 15_000 }).toBeGreaterThanOrEqual(14);
    });

    test('DT-44 a photo without a GPS fix creates the marker without a warning', async ({ readyMap: _readyMap, drawTools }) => {
        // Sheet asks whether an error or location prompt is expected; none appears
        // and the marker is created at 0,0 - open question with Nicholas
        await expect(drawTools.page.getByText('No Fix')).toBeVisible();

        await drawTools.openTool('Quick Pic');
        await drawTools.quickFileInput.setInputFiles({
            name: `${PREFIX}-44.png`,
            mimeType: 'image/png',
            buffer: PNG_1X1,
        });

        await drawTools.page.waitForURL(/\/cot\//, { timeout: 30_000 });
        await expect(drawTools.quickError).toHaveCount(0);
        const feature = await waitForProfileFeature(drawTools.page, `${PREFIX}-44`);
        expect(feature.geometry.coordinates[0] ?? NaN).toBeCloseTo(0, 6);
        expect(feature.geometry.coordinates[1] ?? NaN).toBeCloseTo(0, 6);
    });

    test('DT-45 non-image and empty files are rejected', async ({ page, readyMap: _readyMap, drawTools }) => {
        test.fail();
        const before = await snapshotFeatureIds(page);
        await drawTools.openTool('Quick Pic');
        await drawTools.quickFileInput.setInputFiles({
            name: `${PREFIX}-45.txt`,
            mimeType: 'text/plain',
            buffer: Buffer.from('not an image'),
        });

        // Let a created marker redirect to its details and sync before checking for it
        let created = await newFeaturesAfterSettle(page, before);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(created.filter((feat) => feat.properties.callsign.startsWith(`${PREFIX}-45`))).toHaveLength(0);

        await drawTools.openTool('Quick Pic');
        await drawTools.quickFileInput.setInputFiles({
            name: `${PREFIX}-45-empty.png`,
            mimeType: 'image/png',
            buffer: Buffer.alloc(0),
        });
        created = await newFeaturesAfterSettle(page, before);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(created.filter((feat) => feat.properties.callsign.startsWith(`${PREFIX}-45`))).toHaveLength(0);
    });
});

const toRad = (deg: number): number => deg * Math.PI / 180;

// Great-circle distance in km between [lng, lat] pairs
function haversineKm(a: [number, number], b: [number, number]): number {
    const h = Math.sin(toRad(b[1] - a[1]) / 2) ** 2
        + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(toRad(b[0] - a[0]) / 2) ** 2;
    return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
}

const lineCoords = (feat: ProfileFeature): [number, number][] =>
    feat.geometry.coordinates as unknown as [number, number][];

const ringCoords = (feat: ProfileFeature): [number, number][] =>
    (feat.geometry.coordinates as unknown as [number, number][][])[0] ?? [];

const EARTH_KM = 6371.0088;

function bearingDeg(a: [number, number], b: [number, number]): number {
    const p1 = a[1] * Math.PI / 180;
    const p2 = b[1] * Math.PI / 180;
    const dl = (b[0] - a[0]) * Math.PI / 180;
    const y = Math.sin(dl) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function destination(origin: [number, number], bearing: number, km: number): [number, number] {
    const d = km / EARTH_KM;
    const brg = bearing * Math.PI / 180;
    const p1 = origin[1] * Math.PI / 180;
    const l1 = origin[0] * Math.PI / 180;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(brg));
    const l2 = l1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [l2 * 180 / Math.PI, p2 * 180 / Math.PI];
}

const hasVertex = (ring: number[][], point: [number, number], tol: number): boolean =>
    ring.some((c) => Math.abs((c[0] ?? NaN) - point[0]) < tol && Math.abs((c[1] ?? NaN) - point[1]) < tol);

function ringCenter(coords: [number, number][]): [number, number] {
    const lngs = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    return [
        (Math.min(...lngs) + Math.max(...lngs)) / 2,
        (Math.min(...lats) + Math.max(...lats)) / 2,
    ];
}

test.describe('Range & Bearing', () => {

    test.beforeEach(async ({ page, readyMap, drawTools }) => {
        await cleanupProfileFeatures(page, PREFIX);
        await readyMap.jumpTo(40, -105);
        await drawTools.openTool('Range & Bearing');
        await expect(drawTools.rbPane).toBeVisible();
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, PREFIX);
    });

    test('DT-46 Range & Bearing pane shows all controls', async ({ drawTools }) => {
        await expect(drawTools.rbPane.getByText('Name', { exact: true })).toBeVisible();
        await expect(drawTools.measureRow(drawTools.rbPane, 'Coordinates')).toBeVisible();

        const bearing = drawTools.measureRow(drawTools.rbPane, 'Bearing');
        for (const unit of ['deg', 'rad', 'mil']) {
            await expect(drawTools.unitTab(bearing, unit)).toBeVisible();
        }
        await expect(drawTools.activeUnit(bearing)).toHaveText('deg');
        await expect(drawTools.measureDisplay(bearing)).toHaveText('0');

        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        for (const unit of ['ft', 'yd', 'm', 'km', 'mi']) {
            await expect(drawTools.unitTab(distance, unit)).toBeVisible();
        }
        // Profile display_distance is mile on staging, so the 1 km default shows in miles
        await expect(drawTools.activeUnit(distance)).toHaveText('mi');
        await expect(drawTools.measureDisplay(distance)).toHaveText('0.621');

        await expect(drawTools.createRangeBearing).toBeVisible();
    });

    test('DT-47 a 1 km line due east is created from the origin', async ({ drawTools }) => {
        const name = `${PREFIX}-47`;
        await drawTools.rbName.fill(name);
        await drawTools.setMeasure(drawTools.measureRow(drawTools.rbPane, 'Bearing'), '90');

        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(distance, 'km').click();
        await drawTools.setMeasure(distance, '1');

        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.geometry.type).toBe('LineString');
        expect(feature.properties.type).toBe('u-rb-a');
        expect(feature.properties.bearing ?? NaN).toBe(90);
        expect(feature.properties.range ?? NaN).toBeCloseTo(1, 6);

        const start = lineCoords(feature)[0] ?? [NaN, NaN];
        const end = lineCoords(feature)[1] ?? [NaN, NaN];
        expect(start[0]).toBeCloseTo(-105, 5);
        expect(start[1]).toBeCloseTo(40, 5);
        expect(haversineKm(start, end)).toBeCloseTo(1, 2);
        expect(end[0]).toBeGreaterThan(start[0]);
        expect(end[1]).toBeCloseTo(40, 3);
    });

    test('DT-48 bearing unit tabs convert between deg, rad and mil', async ({ drawTools }) => {
        const bearing = drawTools.measureRow(drawTools.rbPane, 'Bearing');
        await drawTools.setMeasure(bearing, '180');

        await drawTools.unitTab(bearing, 'rad').click();
        await expect(drawTools.measureDisplay(bearing)).toHaveText('3.142');

        // Each switch rounds to 3 decimals, so the round trip drifts to 180.023
        await drawTools.unitTab(bearing, 'deg').click();
        await expect(drawTools.measureDisplay(bearing)).toHaveText('180.023');

        await drawTools.setMeasure(bearing, '180');
        await drawTools.unitTab(bearing, 'mil').click();
        await expect(drawTools.measureDisplay(bearing)).toHaveText('3200');

        // A line created in mil stores the equivalent degrees
        const name = `${PREFIX}-48`;
        await drawTools.rbName.fill(name);
        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();

        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.properties.bearing ?? NaN).toBeCloseTo(180, 3);
    });

    test('DT-49 distance unit tabs convert a 1 km value', async ({ drawTools }) => {
        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        const conversions: Array<[string, string]> = [
            ['mi', '0.621'],
            ['m', '1000'],
            ['yd', '1093.613'],
            ['ft', '3280.84'],
        ];

        for (const [unit, expected] of conversions) {
            // Re-enter the exact value: switching units alone re-rounds the stored figure
            await drawTools.unitTab(distance, 'km').click();
            await drawTools.setMeasure(distance, '1');
            await drawTools.unitTab(distance, unit).click();
            await expect(drawTools.measureDisplay(distance)).toHaveText(expected);
        }
    });

    test('DT-50 a non-numeric distance is rejected with a validation error', async ({ drawTools }) => {
        const name = `${PREFIX}-50`;
        await drawTools.rbName.fill(name);

        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.measureDisplay(distance).click();
        await distance.locator('input').fill('abc');

        // The field rejects the text and withholds the confirm
        await expect(distance.getByText('Must be a number!')).toBeVisible();
        await expect(distance.getByTitle('Done Editing')).toBeHidden();

        // Creating now uses the last valid value, not the rejected text
        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();
        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.properties.range ?? NaN).toBeCloseTo(1, 6);
    });

    test.describe('clipboard', () => {
        test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

        test('DT-51 copy buttons put the bearing and distance on the clipboard', async ({ drawTools }) => {
            const bearing = drawTools.measureRow(drawTools.rbPane, 'Bearing');
            await drawTools.measureDisplay(bearing).hover();
            await bearing.getByTitle('Copy').click();
            await expect(bearing.getByTitle('Copied')).toBeVisible();
            expect(await drawTools.page.evaluate(() => navigator.clipboard.readText())).toBe('0');

            const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
            await drawTools.measureDisplay(distance).hover();
            await distance.getByTitle('Copy').click();
            await expect(distance.getByTitle('Copied')).toBeVisible();
            expect(await drawTools.page.evaluate(() => navigator.clipboard.readText())).toBe('0.621');
        });
    });

    test('DT-52 bearings 0 and 360 draw the same line', async ({ readyMap, drawTools }) => {
        const first = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(first, 'km').click();
        await drawTools.setMeasure(first, '1');
        await drawTools.rbName.fill(`${PREFIX}-52-0`);
        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();

        await readyMap.jumpTo(40, -105);
        await drawTools.openTool('Range & Bearing');
        await drawTools.setMeasure(drawTools.measureRow(drawTools.rbPane, 'Bearing'), '360');
        const second = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(second, 'km').click();
        await drawTools.setMeasure(second, '1');
        await drawTools.rbName.fill(`${PREFIX}-52-360`);
        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();

        const lineA = await waitForProfileFeature(drawTools.page, `${PREFIX}-52-0`);
        const lineB = await waitForProfileFeature(drawTools.page, `${PREFIX}-52-360`);
        const endA = lineCoords(lineA)[1] ?? [NaN, NaN];
        const endB = lineCoords(lineB)[1] ?? [NaN, NaN];
        expect(endB[0]).toBeCloseTo(endA[0], 6);
        expect(endB[1]).toBeCloseTo(endA[1], 6);
    });

    test('DT-53 a km to mi and back round trip returns 1 km', async ({ drawTools }) => {
        test.fail();
        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(distance, 'km').click();
        await drawTools.setMeasure(distance, '1');
        await drawTools.unitTab(distance, 'mi').click();
        await expect(drawTools.measureDisplay(distance)).toHaveText('0.621');

        await drawTools.unitTab(distance, 'km').click();
        await expect(drawTools.measureDisplay(distance)).toHaveText('1', { timeout: 1000 });
    });

    test('DT-54 a distance past half the globe is rejected or wrapped', async ({ page, drawTools }) => {
        test.fail();
        const name = `${PREFIX}-54`;
        await drawTools.rbName.fill(name);
        await drawTools.setMeasure(drawTools.measureRow(drawTools.rbPane, 'Bearing'), '90');

        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(distance, 'km').click();
        await drawTools.setMeasure(distance, '25000');

        const before = await snapshotFeatureIds(page);
        await drawTools.createRangeBearing.click();

        // Rejected (nothing created) or the end point wrapped into the valid longitude range
        const created = (await newFeaturesAfterSettle(page, before))
            .filter((feat) => feat.properties.callsign === name);
        for (const feature of created) {
            const end = lineCoords(feature)[1] ?? [NaN, NaN];
            expect(end[0]).toBeGreaterThanOrEqual(-180);
            expect(end[0]).toBeLessThanOrEqual(180);
        }
    });

    test('DT-55 Enter applies the edited distance like the check button', async ({ drawTools }) => {
        test.fail();
        const name = `${PREFIX}-55`;
        await drawTools.rbName.fill(name);

        const distance = drawTools.measureRow(drawTools.rbPane, 'Distance');
        await drawTools.unitTab(distance, 'km').click();
        await drawTools.measureDisplay(distance).click();
        await distance.locator('input').fill('2');
        await distance.locator('input').press('Enter');

        // The check button closes the editor; Enter must do the same
        await expect(distance.locator('input')).toBeHidden({ timeout: 1000 });

        await drawTools.createRangeBearing.click();
        await expect(drawTools.rbPane).toBeHidden();
        const feature = await waitForProfileFeature(drawTools.page, name);
        expect(feature.properties.range ?? NaN).toBeCloseTo(2, 6);
    });
});

test.describe('Range Rings', () => {

    test.beforeEach(async ({ page, readyMap, drawTools }) => {
        await cleanupProfileFeatures(page, PREFIX);
        await readyMap.jumpTo(40, -105);
        await drawTools.openTool('Range Rings');
        await expect(drawTools.ringsPane).toBeVisible();
    });

    test.afterEach(async ({ page }) => {
        await cleanupProfileFeatures(page, PREFIX);
    });

    async function setRingKm(drawTools: DrawTools, row: Locator, km: string): Promise<void> {
        await drawTools.unitTab(row, 'km').click();
        await drawTools.setMeasure(row, km);
    }

    test('DT-56 Range Rings pane shows all controls', async ({ drawTools }) => {
        await expect(drawTools.ringsPane.getByText('Name', { exact: true })).toBeVisible();
        await expect(drawTools.measureRow(drawTools.ringsPane, 'Origin')).toBeVisible();

        const ring = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
        for (const unit of ['ft', 'yd', 'm', 'km', 'mi']) {
            await expect(drawTools.unitTab(ring, unit)).toBeVisible();
        }
        await expect(drawTools.activeUnit(ring)).toHaveText('mi');

        await expect(drawTools.addRing).toBeVisible();
        await expect(drawTools.styleOptions).toBeVisible();
        await expect(drawTools.createRangeRings).toBeVisible();
    });

    test('DT-57 a single 1 km ring is drawn around the origin', async ({ drawTools }) => {
        const name = `${PREFIX}-57`;
        await drawTools.ringsName.fill(name);
        await setRingKm(drawTools, drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter'), '1');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const origin = await waitForProfileFeature(drawTools.page, `${name} Origin`);
        expect(origin.geometry.type).toBe('Point');
        expect(origin.properties.type).toBe('u-d-p');

        const ringFeat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        expect(ringFeat.geometry.type).toBe('Polygon');
        expect(ringFeat.properties.type).toBe('u-d-c-c');
        expect(ringFeat.properties.shape?.ellipse?.major ?? NaN).toBe(1000);
        expect(ringFeat.properties.shape?.ellipse?.minor ?? NaN).toBe(1000);

        const center = ringCenter(ringCoords(ringFeat));
        expect(center[0]).toBeCloseTo(-105, 3);
        expect(center[1]).toBeCloseTo(40, 3);
    });

    test('DT-58 three concentric rings share the same origin', async ({ drawTools }) => {
        const name = `${PREFIX}-58`;
        await drawTools.ringsName.fill(name);

        await drawTools.addRing.click();
        await drawTools.addRing.click();
        const rows = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
        await expect(rows).toHaveCount(3);
        for (let i = 0; i < 3; i++) {
            await setRingKm(drawTools, rows.nth(i), String(i + 1));
        }

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        for (let i = 0; i < 3; i++) {
            const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #${i + 1}`);
            expect(feat.properties.shape?.ellipse?.major ?? NaN).toBe((i + 1) * 1000);
            const center = ringCenter(ringCoords(feat));
            expect(center[0]).toBeCloseTo(-105, 3);
            expect(center[1]).toBeCloseTo(40, 3);
        }
    });

    test('DT-59 removing a ring row creates only the remaining ring', async ({ drawTools }) => {
        const name = `${PREFIX}-59`;
        await drawTools.ringsName.fill(name);

        // The remove control only appears once a second ring exists
        await expect(drawTools.ringRemove(0)).toHaveCount(0);
        await drawTools.addRing.click();
        const rows = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
        await expect(rows).toHaveCount(2);
        await expect(drawTools.ringRemove(0)).toBeVisible();

        await setRingKm(drawTools, rows.nth(0), '2');
        await setRingKm(drawTools, rows.nth(1), '1');
        // The value box paints over the trash icon and intercepts real clicks (UI nit)
        await drawTools.ringRemove(0).dispatchEvent('click');
        await expect(rows).toHaveCount(1);

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        expect(feat.properties.shape?.ellipse?.major ?? NaN).toBe(1000);
        const rings = (await apiListProfileFeatures(drawTools.page))
            .filter((item) => item.properties.callsign.startsWith(`${name} Ring`));
        expect(rings).toHaveLength(1);
    });

    test('DT-60 the ring size survives a unit switch', async ({ drawTools }) => {
        const name = `${PREFIX}-60`;
        await drawTools.ringsName.fill(name);

        const ring = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
        await setRingKm(drawTools, ring, '1');
        await drawTools.unitTab(ring, 'mi').click();
        await expect(drawTools.measureDisplay(ring)).toHaveText('0.621');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        // Display rounding shifts the stored size by about half a metre (0.621 mi = 0.9994 km)
        expect(Math.abs((feat.properties.shape?.ellipse?.major ?? NaN) - 1000)).toBeLessThan(1);
    });

    test('DT-61 the selected line style is stored on the ring', async ({ drawTools }) => {
        const name = `${PREFIX}-61`;
        await drawTools.ringsName.fill(name);

        await drawTools.styleOptions.click();
        await drawTools.ringStyle.selectOption('dashed');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        expect(feat.properties['stroke-style']).toBe('dashed');
    });

    test('DT-62 color, width and opacity are stored on the ring', async ({ drawTools }) => {
        const name = `${PREFIX}-62`;
        await drawTools.ringsName.fill(name);

        await drawTools.styleOptions.click();
        await drawTools.styleSwatch('blue').click();
        await drawTools.styleRange('Width').fill('7');
        await drawTools.styleRange('Opacity').fill('0.5');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        expect(feat.properties.stroke).toBe('#206bc4');
        expect(feat.properties['stroke-width']).toBe(7);
        expect(feat.properties['stroke-opacity']).toBe(0.5);

        const origin = await waitForProfileFeature(drawTools.page, `${name} Origin`);
        expect(origin.properties['marker-color']).toBe('#206bc4');
    });

    test('DT-63 a non-numeric diameter is rejected with a validation error', async ({ drawTools }) => {
        const name = `${PREFIX}-63`;
        await drawTools.ringsName.fill(name);

        const size = drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter');
        await drawTools.measureDisplay(size).click();
        await size.locator('input').fill('abc');

        // The field rejects the text and withholds the confirm
        await expect(size.getByText('Must be a number!')).toBeVisible();
        await expect(size.getByTitle('Done Editing')).toBeHidden();

        // Creating now uses the last valid value (the 1 default), not the rejected text
        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();
        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        expect(feat.properties.shape?.ellipse?.major ?? NaN).toBeCloseTo(1000, 6);
    });

    test('DT-65a a zero size is rejected', async ({ page, drawTools }) => {
        test.fail();
        const name = `${PREFIX}-65a`;
        await drawTools.ringsName.fill(name);
        await setRingKm(drawTools, drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter'), '0');

        const before = await snapshotFeatureIds(page);
        await drawTools.createRangeRings.click();

        // Rejected: nothing is created, neither the ring nor the origin
        const created = await newFeaturesAfterSettle(page, before);
        expect(created.filter((feat) => feat.properties.callsign.startsWith(name))).toHaveLength(0);
    });

    test('DT-65b a very large size is saved without freezing the map', async ({ page, readyMap, drawTools, pageErrors }) => {
        const name = `${PREFIX}-65b`;
        await drawTools.ringsName.fill(name);
        await setRingKm(drawTools, drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter'), '20000');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(page, `${name} Ring #1`);
        expect(feat.properties.shape?.ellipse?.major ?? NaN).toBeCloseTo(20_000_000, 6);

        // The map must still render and move after the ring is drawn
        await readyMap.jumpTo(10, 10, 3);
        await readyMap.waitUntilLoaded();
        await readyMap.expectMapIdle();
        expect(pageErrors).toHaveLength(0);
    });

    test('DT-64 a 1 km Ring Diameter draws a ring 1 km across', async ({ drawTools }) => {
        test.fail();
        const name = `${PREFIX}-64`;
        await drawTools.ringsName.fill(name);
        await setRingKm(drawTools, drawTools.measureRow(drawTools.ringsPane, 'Ring Diameter'), '1');

        await drawTools.createRangeRings.click();
        await expect(drawTools.ringsPane).toBeHidden();

        const feat = await waitForProfileFeature(drawTools.page, `${name} Ring #1`);
        const lngs = ringCoords(feat).map((c) => c[0]);
        const width = haversineKm([Math.min(...lngs), 40], [Math.max(...lngs), 40]);
        expect(width).toBeCloseTo(1, 1);
    });
});

test.describe('Draw Point', () => {
    // Cleanup works from an id snapshot of the shared account, so keep these tests in order in one worker
    test.describe.configure({ mode: 'default' });

    let before: Set<string>;

    test.beforeEach(async ({ page, readyMap }) => {
        before = await snapshotFeatureIds(page);
        await readyMap.jumpTo(40, -105, 12);
    });

    test.afterEach(async ({ page }) => {
        await cleanupNewFeatures(page, before);
    });

    test('DT-66 Draw Point toolbar shows the point types, Finish and Cancel', async ({ drawTools }) => {
        await drawTools.openTool('Draw Point');

        await expect(drawTools.pointToolbar).toBeVisible();
        for (const label of Object.keys(DrawTools.POINT_TYPES)) {
            await expect(drawTools.drawPointType(label)).toBeVisible();
        }
        // Nothing is drawn yet, so Finish is disabled (a div with the disabled class, not a button)
        await expect(drawTools.finishDrawing).toHaveClass(/\bdisabled\b/);
        await expect(drawTools.cancelEditing).toBeVisible();
    });

    test('DT-67 a click places a point at the clicked coordinates', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Point');
        const [spot] = await drawTools.clickSpots(readyMap, [DrawTools.SPOTS[0] ?? [0.3, 0.3]]);

        const id = await drawTools.drawnId();
        await expect(drawTools.pointToolbar).toBeHidden();

        // The Features menu list is covered later with the Point/Shape menu sections
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.geometry.type).toBe('Point');
        expect(feat?.geometry.coordinates[0] ?? NaN).toBeCloseTo(spot?.[0] ?? NaN, 5);
        expect(feat?.geometry.coordinates[1] ?? NaN).toBeCloseTo(spot?.[1] ?? NaN, 5);
    });

    test('DT-68 each point type is saved with the matching type', async ({ page, readyMap, drawTools }) => {
        const labels = Object.keys(DrawTools.POINT_TYPES);
        const ids: string[] = [];

        for (const [index, label] of labels.entries()) {
            await drawTools.openTool('Draw Point');
            await drawTools.drawPointType(label).click();
            await drawTools.clickSpots(readyMap, [DrawTools.SPOTS[index] ?? [0.3, 0.3]]);
            ids.push(await drawTools.drawnId(ids));
        }

        const feats = await waitForNewFeatures(page, before, labels.length);
        for (const [index, label] of labels.entries()) {
            const feat = feats.find((item) => item.id === ids[index]);
            expect(feat?.properties.type, `${label} should save its type`).toBe(DrawTools.POINT_TYPES[label]);
        }
    });

    test('DT-69 cancelling Draw Point closes the toolbar and saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Point');
        await drawTools.cancelEditing.click();
        await expect(drawTools.pointToolbar).toBeHidden();

        // A click on the map afterwards must not drop a point
        await drawTools.clickSpots(readyMap, [DrawTools.SPOTS[0] ?? [0.3, 0.3]]);
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
    });
});

test.describe('Draw Line', () => {
    // Cleanup works from an id snapshot of the shared account, so keep these tests in order in one worker
    test.describe.configure({ mode: 'default' });

    let before: Set<string>;

    test.beforeEach(async ({ page, readyMap }) => {
        before = await snapshotFeatureIds(page);
        await readyMap.jumpTo(40, -105, 12);
    });

    test.afterEach(async ({ page }) => {
        await cleanupNewFeatures(page, before);
    });

    const spot = (index: number): [number, number] => DrawTools.SPOTS[index] ?? [0.3, 0.3];

    test('DT-70 Line Editing toolbar shows the snapping dropdown, Finish and Cancel', async ({ drawTools }) => {
        await drawTools.openTool('Draw Line');

        await expect(drawTools.modeToolbar('Line')).toBeVisible();
        await expect(drawTools.snappingSelect).toBeVisible();
        await expect(drawTools.finishDrawing).toBeVisible();
        await expect(drawTools.cancelEditing).toBeVisible();
    });

    test('DT-71 a 3 vertex line is created at the clicked coordinates', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Line');
        const clicked = await drawTools.clickSpots(readyMap, [spot(0), spot(1), spot(2)]);
        await drawTools.finishDrawing.click();

        const id = await drawTools.drawnId();
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.geometry.type).toBe('LineString');

        const coords = feat ? lineCoords(feat) : [];
        expect(coords).toHaveLength(3);
        for (const [index, point] of clicked.entries()) {
            expect(coords[index]?.[0] ?? NaN).toBeCloseTo(point[0], 5);
            expect(coords[index]?.[1] ?? NaN).toBeCloseTo(point[1], 5);
        }
    });

    test('DT-72 Finish with one point is disabled or creates no feature', async ({ page, readyMap, drawTools }) => {
        test.fail();
        await drawTools.openTool('Draw Line');
        await drawTools.clickSpots(readyMap, [spot(0)]);

        const disabled = /\bdisabled\b/.test(await drawTools.finishDrawing.getAttribute('class') ?? '');
        if (!disabled) {
            await drawTools.finishDrawing.click();
        }

        // Let a redirect to a created feature happen before checking for it
        await newFeaturesAfterSettle(page, before);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
    });

    test('DT-73 a new vertex snaps to an existing vertex', async ({ page, readyMap, drawTools }) => {
        // Existing line: its vertices are the snapping candidates
        await drawTools.openTool('Draw Line');
        const [existing] = await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);
        await drawTools.finishDrawing.click();
        const firstId = await drawTools.drawnId();
        await waitForNewFeatures(page, before);

        await drawTools.openTool('Draw Line');
        await expect.poll(() => drawTools.snappingCount(), {
            timeout: 20_000,
            message: 'the draw tool should load the existing vertices to snap to',
        }).toBeGreaterThan(0);

        // First click a few pixels off the existing vertex, second one far away
        const near: [number, number] = [spot(0)[0] + 0.003, spot(0)[1] + 0.004];
        const [raw] = await drawTools.clickSpots(readyMap, [near, spot(2)]);
        await drawTools.finishDrawing.click();
        await drawTools.drawnId([firstId]);

        const created = await waitForNewFeatures(page, before, 2);
        const second = created.find((feat) => feat.id !== firstId);
        const start = second ? lineCoords(second)[0] : undefined;

        expect(start?.[0] ?? NaN).toBeCloseTo(existing?.[0] ?? NaN, 6);
        expect(start?.[1] ?? NaN).toBeCloseTo(existing?.[1] ?? NaN, 6);
        // And it moved away from where the click itself landed
        expect(Math.abs((start?.[0] ?? NaN) - (raw?.[0] ?? NaN))).toBeGreaterThan(1e-5);
    });

    test('DT-74 cancelling mid-draw closes the toolbar and saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Line');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);
        await drawTools.cancelEditing.click();

        await expect(drawTools.modeToolbar('Line')).toBeHidden();
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
    });

    test('DT-75 switching tool mid-draw discards the partial line', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Line');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);

        await drawTools.openTool('Draw Polygon');
        await expect(drawTools.modeToolbar('Polygon')).toBeVisible();
        await expect(drawTools.modeToolbar('Line')).toBeHidden();
        await drawTools.cancelEditing.click();

        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });
});

test.describe('Draw Polygon', () => {
    // Cleanup works from an id snapshot of the shared account, so keep these tests in order in one worker
    test.describe.configure({ mode: 'default' });

    let before: Set<string>;

    test.beforeEach(async ({ page, readyMap }) => {
        before = await snapshotFeatureIds(page);
        await readyMap.jumpTo(40, -105, 12);
    });

    test.afterEach(async ({ page }) => {
        await cleanupNewFeatures(page, before);
    });

    const spot = (index: number): [number, number] => DrawTools.SPOTS[index] ?? [0.3, 0.3];

    test('DT-76 Polygon Editing toolbar shows Finish and Cancel', async ({ drawTools }) => {
        await drawTools.openTool('Draw Polygon');

        await expect(drawTools.modeToolbar('Polygon')).toBeVisible();
        await expect(drawTools.finishDrawing).toBeVisible();
        await expect(drawTools.cancelEditing).toBeVisible();
    });

    test('DT-77 a four corner polygon is created and closed', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Polygon');
        const clicked = await drawTools.clickSpots(readyMap, [spot(0), spot(1), spot(2), spot(3)]);
        await drawTools.finishDrawing.click();

        const id = await drawTools.drawnId();
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.geometry.type).toBe('Polygon');

        // 4 corners plus the closing position that repeats the first
        const ring = feat ? ringCoords(feat) : [];
        expect(ring).toHaveLength(5);
        // The stored winding is normalised (first corner, then the rest reversed), so match corners as a set
        for (const point of clicked) {
            const found = ring.some((c) => Math.abs(c[0] - point[0]) < 5e-6 && Math.abs(c[1] - point[1]) < 5e-6);
            expect(found, `corner ${point.join(',')} should be a ring vertex`).toBe(true);
        }
        expect(ring[4]?.[0] ?? NaN).toBeCloseTo(ring[0]?.[0] ?? NaN, 9);
        expect(ring[4]?.[1] ?? NaN).toBeCloseTo(ring[0]?.[1] ?? NaN, 9);
    });

    test('DT-78 finishing with too few points saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Polygon');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);

        // Finish may be enabled or disabled; either way no feature is created
        await drawTools.finishDrawing.click();

        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-79 cancelling mid-draw closes the toolbar and saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Polygon');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1), spot(2)]);
        await drawTools.cancelEditing.click();

        await expect(drawTools.modeToolbar('Polygon')).toBeHidden();
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-80 a self-crossing polygon is saved without an error', async ({ page, readyMap, drawTools, pageErrors }) => {
        await drawTools.openTool('Draw Polygon');
        // Corners in bow-tie order: the first and third edges cross
        await drawTools.clickSpots(readyMap, [[0.22, 0.25], [0.40, 0.42], [0.40, 0.25], [0.22, 0.42]]);
        await drawTools.finishDrawing.click();

        // Saved or rejected are both acceptable; a saved polygon must keep its 5 positions
        await drawTools.drawnId();
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.geometry.type).toBe('Polygon');
        expect(feat ? ringCoords(feat) : []).toHaveLength(5);
        await expect(page.getByText('Website Error')).toHaveCount(0);
        expect(pageErrors).toHaveLength(0);
    });
});

test.describe('Draw Rectangle, Circle and Sector', () => {
    // Cleanup works from an id snapshot of the shared account, so keep these tests in order in one worker
    test.describe.configure({ mode: 'default' });

    let before: Set<string>;

    test.beforeEach(async ({ page, readyMap }) => {
        before = await snapshotFeatureIds(page);
        await readyMap.jumpTo(40, -105, 12);
    });

    test.afterEach(async ({ page }) => {
        await cleanupNewFeatures(page, before);
    });

    const spot = (index: number): [number, number] => DrawTools.SPOTS[index] ?? [0.3, 0.3];

    test('DT-81 a rectangle is created on the third click without Finish', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Rectangle');
        await expect(drawTools.modeToolbar('Rectangle')).toBeVisible();

        const clicked = await drawTools.clickSpots(readyMap, [spot(0), spot(1), spot(3)]);

        const id = await drawTools.drawnId();
        await expect(drawTools.modeToolbar('Rectangle')).toBeHidden();

        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.properties.type).toBe('u-d-f');
        expect(feat?.geometry.type).toBe('Polygon');

        // The first two clicks are one edge of the rectangle; the third sets its width
        const ring = feat ? ringCoords(feat) : [];
        expect(ring).toHaveLength(5);
        expect(hasVertex(ring, clicked[0] ?? [NaN, NaN], 5e-6)).toBe(true);
        expect(hasVertex(ring, clicked[1] ?? [NaN, NaN], 5e-6)).toBe(true);
    });

    test('DT-82 cancelling a rectangle saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Rectangle');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);
        await drawTools.cancelEditing.click();

        await expect(drawTools.modeToolbar('Rectangle')).toBeHidden();
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-83 a circle is created with the clicked center and radius', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Circle');
        await expect(drawTools.modeToolbar('Circle')).toBeVisible();

        const clicked = await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);

        const id = await drawTools.drawnId();
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.properties.type).toBe('u-d-c-c');

        const [center, edge] = clicked as [[number, number], [number, number]];
        const radiusM = haversineKm(center, edge) * 1000;
        const ellipse = feat?.properties.shape?.ellipse;
        expect(ellipse?.major ?? NaN).toBeCloseTo(radiusM, -1);
        expect(ellipse?.minor ?? NaN).toBeCloseTo(radiusM, -1);
        expect(feat?.properties.center?.[0] ?? NaN).toBeCloseTo(center[0], 4);
        expect(feat?.properties.center?.[1] ?? NaN).toBeCloseTo(center[1], 4);

        // The drawn ring reaches the clicked radius east and west of the center
        const lngs = (feat ? ringCoords(feat) : []).map((c) => c[0]);
        const width = haversineKm([Math.min(...lngs), center[1]], [Math.max(...lngs), center[1]]);
        expect(width).toBeCloseTo(radiusM * 2 / 1000, 1);
    });

    test('DT-84 cancelling a circle saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Circle');
        await drawTools.clickSpots(readyMap, [spot(0)]);
        await drawTools.cancelEditing.click();

        await expect(drawTools.modeToolbar('Circle')).toBeHidden();
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });

    test('DT-85 a zero size circle creates no feature', async ({ page, readyMap, drawTools }) => {
        test.fail();
        await drawTools.openTool('Draw Circle');
        // Center and edge on the same pixel
        await drawTools.clickSpots(readyMap, [spot(0), spot(0)]);

        // Let a redirect to a created feature happen before checking for it
        await newFeaturesAfterSettle(page, before);
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
    });

    test('DT-86 a sector is created between the two arc points', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Sector');
        await expect(drawTools.modeToolbar('Sector')).toBeVisible();

        const clicked = await drawTools.clickSpots(readyMap, [spot(0), spot(1), spot(3)]);

        const id = await drawTools.drawnId();
        const [feat] = await waitForNewFeatures(page, before);
        expect(feat?.id).toBe(id);
        expect(feat?.properties.type).toBe('u-d-f');
        expect(feat?.geometry.type).toBe('Polygon');

        // A wedge: the center, then an arc at the second click's distance that runs between
        // the second click's bearing and the third click's bearing
        const [center, start, end] = clicked as [[number, number], [number, number], [number, number]];
        const radiusKm = haversineKm(center, start);
        const ring = feat ? ringCoords(feat) : [];
        expect(ring.length).toBeGreaterThan(10);
        expect(hasVertex(ring, center, 5e-6)).toBe(true);
        expect(hasVertex(ring, destination(center, bearingDeg(center, start), radiusKm), 3e-4)).toBe(true);
        expect(hasVertex(ring, destination(center, bearingDeg(center, end), radiusKm), 3e-4)).toBe(true);
    });

    test('DT-87 cancelling a sector saves nothing', async ({ page, readyMap, drawTools }) => {
        await drawTools.openTool('Draw Sector');
        await drawTools.clickSpots(readyMap, [spot(0), spot(1)]);
        await drawTools.cancelEditing.click();

        await expect(drawTools.modeToolbar('Sector')).toBeHidden();
        expect(new URL(page.url()).pathname).not.toContain('/cot/');
        expect(await newFeaturesAfterSettle(page, before)).toHaveLength(0);
    });
});

test.describe('Drawn features', () => {
    // Cleanup works from an id snapshot of the shared account, so keep these tests in order in one worker
    test.describe.configure({ mode: 'default' });

    let before: Set<string>;

    test.beforeEach(async ({ page, readyMap }) => {
        before = await snapshotFeatureIds(page);
        await readyMap.jumpTo(40, -105, 12);
    });

    test.afterEach(async ({ page }) => {
        await cleanupNewFeatures(page, before);
    });

    test('DT-88 a drawn point, line and polygon stay on the map and under Features', async ({ page, readyMap, drawTools, menuFeatures }) => {
        const ids: string[] = [];

        await drawTools.openTool('Draw Point');
        await drawTools.clickSpots(readyMap, [[0.22, 0.25]]);
        ids.push(await drawTools.drawnId(ids));

        await drawTools.openTool('Draw Line');
        await drawTools.clickSpots(readyMap, [[0.32, 0.22], [0.40, 0.32]]);
        await drawTools.finishDrawing.click();
        ids.push(await drawTools.drawnId(ids));

        await drawTools.openTool('Draw Polygon');
        await drawTools.clickSpots(readyMap, [[0.22, 0.45], [0.32, 0.45], [0.32, 0.54]]);
        await drawTools.finishDrawing.click();
        ids.push(await drawTools.drawnId(ids));

        // Let all three reach the server so cleanup sees them
        await waitForNewFeatures(page, before, 3);

        await expect.poll(async () => {
            const rendered = await readyMap.renderedIds();
            return ids.filter((id) => rendered.has(id)).length;
        }, { message: 'all three drawn features should be rendered on the map' }).toBe(3);

        await menuFeatures.open(readyMap);
        for (const id of ids) {
            await expect(menuFeatures.row(id)).toBeVisible();
        }
    });

    test('DT-89 a server error on save shows an error and leaves no ghost point', async ({ page, readyMap, drawTools }) => {
        test.fail();
        // Kept for the whole test so an outbox retry cannot succeed part way through
        let hits = 0;
        await page.route(/\/api\/profile\/feature(\?|$)/, (route) => {
            if (route.request().method() !== 'PUT') return route.fallback();
            hits += 1;
            return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ status: 500, message: 'QA simulated failure' }) });
        });

        await drawTools.openTool('Draw Point');
        await drawTools.clickSpots(readyMap, [[0.22, 0.25]]);
        const id = await drawTools.drawnId();
        await expect.poll(() => hits, { timeout: 15_000, message: 'the save request should reach the failing route' }).toBeGreaterThan(0);

        const errorShown = page.getByRole('alert').or(page.getByText(/Website Error|failed to save/i));
        await expect(errorShown.first()).toBeVisible({ timeout: 1000 });
        expect((await readyMap.renderedIds()).has(id)).toBe(false);
    });
});
