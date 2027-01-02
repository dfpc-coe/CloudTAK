import type { Buffer } from 'node:buffer';
import { expect, type Locator, type Page } from '@playwright/test';
import type { MapPage } from './MapPage.ts';

// Drawing Tools dropdown (DrawTools.vue) and its floating tool panes.
// The dropdown teleports to <body> as ul.dropdown-menu; tool panes are
// .cloudtak-panel divs rendered by FloatingPane.vue.
export class DrawTools {
    readonly page: Page;

    // Dropdown menu
    readonly menu: Locator;
    readonly menuTitle: Locator;
    readonly searchToggle: Locator;
    readonly searchInput: Locator;
    readonly searchClear: Locator;
    readonly toolRows: Locator;
    readonly noTools: Locator;

    // Coordinate Entry pane
    readonly coordPane: Locator;
    readonly nameInput: Locator;
    readonly coordSection: Locator;
    readonly coordDisplay: Locator;
    readonly coordInput: Locator;
    readonly coordError: Locator;
    readonly doneEditing: Locator;
    readonly editCoordinates: Locator;
    readonly copyCoordinates: Locator;
    readonly createPoint: Locator;

    // Bottom draw-mode toolbar (DrawOverlay.vue)
    readonly cancelEditing: Locator;
    readonly finishDrawing: Locator;
    readonly pointToolbar: Locator;
    readonly lineToolbar: Locator;
    readonly snappingSelect: Locator;
    readonly dropMultiple: Locator;
    readonly lassoToolbar: Locator;
    readonly layerSelection: Locator;

    // Create Event pane (CreateCoreEntity.vue)
    readonly eventPane: Locator;
    readonly eventName: Locator;
    readonly eventPriority: Locator;
    readonly typeFilter: Locator;
    readonly affiliationSelect: Locator;
    readonly statusSelect: Locator;
    readonly typeRows: Locator;
    readonly noTypes: Locator;
    readonly eventLocation: Locator;
    readonly remarksEditor: Locator;
    readonly channelFilter: Locator;
    readonly channelClear: Locator;
    readonly channelRows: Locator;
    readonly noChannels: Locator;
    readonly channelWarning: Locator;
    readonly createEvent: Locator;

    // Event view (CoreEntityView.vue at /event/:id)
    readonly eventActions: Locator;
    readonly eventDelete: Locator;
    readonly deleteConfirmModal: Locator;

    // Range & Bearing pane (RangeInput.vue)
    readonly rbPane: Locator;
    readonly rbName: Locator;
    readonly createRangeBearing: Locator;

    // Range Rings pane (RangeRingsInput.vue)
    readonly ringsPane: Locator;
    readonly ringsName: Locator;
    readonly ringRows: Locator;
    readonly addRing: Locator;
    readonly styleOptions: Locator;
    readonly ringStyle: Locator;
    readonly createRangeRings: Locator;

    // Quick Pic pane (QuickPicInput.vue)
    readonly quickPane: Locator;
    readonly quickHint: Locator;
    readonly takePhoto: Locator;
    readonly quickFileInput: Locator;
    readonly quickError: Locator;

    // GeoJSON Import pane
    readonly geojsonPane: Locator;
    readonly geojsonFile: Locator;
    readonly geojsonFyi: Locator;
    readonly geojsonError: Locator;
    readonly geojsonRows: Locator;
    readonly geojsonLoading: Locator;
    readonly createFeatures: Locator;

    static readonly TOOLS = [
        'Coordinate Input',
        'Create Event',
        'Quick Pic',
        'Range & Bearing',
        'Range Rings',
        'Draw Point',
        'Draw Line',
        'Draw Polygon',
        'Draw Rectangle',
        'Draw Circle',
        'Draw Sector',
        'Lasso Select',
        'GeoJSON Import',
    ];

    static readonly FORMATS = ['DD', 'DM', 'DMS', 'MGRS', 'UTM'];

    // Pill label -> CoT type stored on the created feature (CoordinateType.vue + point-type.ts)
    static readonly POINT_TYPES: Record<string, string> = {
        'Custom Point': 'u-d-p',
        'Unknown Point': '13011000000000000000',
        'Friendly Point': '13031000000000000000',
        'Hostile Point': '13061000000000000000',
        'Neutral Point': '13041000000000000000',
    };

    constructor(page: Page) {
        this.page = page;

        this.menu = page.locator('ul.dropdown-menu').filter({
            has: page.getByRole('heading', { name: 'Drawing Tools' }),
        });
        this.menuTitle = this.menu.getByRole('heading', { name: 'Drawing Tools' });
        this.searchToggle = this.menu.getByTitle('Search Tools');
        this.searchInput = this.menu.getByPlaceholder('Search...');
        this.searchClear = this.menu.locator('a[aria-label="Clear"]');
        this.toolRows = this.menu.locator('.col-12.cursor-pointer');
        this.noTools = this.menu.getByText('No Tools');

        this.coordPane = this.pane('Coordinate Entry');
        this.nameInput = this.coordPane.locator('.floating-pane-body input').first();
        this.coordSection = this.coordPane.locator('div.mx-2').filter({
            has: page.locator('label.form-label', { hasText: 'Coordinates' }),
        });
        this.coordDisplay = this.coordSection.locator('.cursor-pointer').first();
        this.coordInput = this.coordSection.locator('input');
        this.coordError = this.coordSection.locator('.invalid-feedback');
        this.doneEditing = this.coordSection.getByTitle('Done Editing');
        this.editCoordinates = this.coordSection.getByTitle('Edit');
        this.copyCoordinates = this.coordSection.getByTitle('Copy');
        this.createPoint = this.coordPane.getByRole('button', { name: 'Create Point' });

        this.cancelEditing = page.getByTitle('Cancel Editing');
        this.finishDrawing = page.getByTitle('Finish Drawing');
        // Draw Point's toolbar is titled "Draw Point" rather than "<Mode> Editing"
        this.pointToolbar = page.locator('.cloudtak-panel').filter({
            has: page.locator('.card-header span.mx-2', { hasText: 'Draw Point' }),
        });
        this.lineToolbar = page.locator('.cloudtak-panel').filter({
            has: page.getByText('Line Editing', { exact: true }),
        });
        this.snappingSelect = this.lineToolbar.locator('select');
        this.dropMultiple = page.getByTitle('Drop Multiple Points');
        this.lassoToolbar = page.locator('.cloudtak-panel').filter({
            has: page.locator('.card-header span.mx-2', { hasText: 'Lasso Select' }),
        });
        this.layerSelection = this.lassoToolbar.locator('select');

        this.eventPane = this.pane('Create Event');
        this.eventName = this.eventPane.locator('.floating-pane-body input').first();
        this.eventPriority = this.eventPane.locator('select').filter({ has: page.locator('option[value="critical"]') });
        this.typeFilter = this.eventPane.getByPlaceholder('Filter', { exact: true });
        this.affiliationSelect = this.eventPane.locator('select').filter({ has: page.locator('option[value="Hostile"]') });
        this.statusSelect = this.eventPane.locator('select').filter({ has: page.locator('option[value="Damaged"]') });
        this.typeRows = this.eventPane.locator('.overflow-y-auto .cursor-pointer');
        this.noTypes = this.eventPane.getByText('No Types Found');
        this.eventLocation = this.eventPane.getByPlaceholder('Address or place name');
        this.remarksEditor = this.eventPane.locator('[contenteditable="true"], textarea').first();
        this.channelFilter = this.eventPane.getByPlaceholder('Filter Channels...');
        this.channelClear = this.eventPane.locator('.cloudtak-header a[aria-label="Clear"]');
        this.channelRows = this.eventPane.locator('.overflow-auto .col-12.cursor-pointer');
        this.noChannels = this.eventPane.getByText('No Groups');
        this.channelWarning = this.eventPane.getByText('Select at least one Channel to share the Event with');
        this.createEvent = this.eventPane.getByRole('button', { name: 'Create Event' });

        this.eventActions = page.locator('.entity-actions');
        this.eventDelete = this.eventActions.getByTitle('Delete');
        this.deleteConfirmModal = page.locator('.modal').filter({ hasText: 'Deletion Confirmation' });

        this.rbPane = this.pane('Range & Bearing');
        this.rbName = this.rbPane.locator('.floating-pane-body input').first();
        this.createRangeBearing = this.rbPane.getByRole('button', { name: 'Create Range & Bearing' });

        this.ringsPane = this.pane('Range Rings');
        this.ringsName = this.ringsPane.locator('.floating-pane-body input').first();
        this.ringRows = this.ringsPane.locator('.border > .position-relative');
        this.addRing = this.ringsPane.getByRole('button', { name: 'Add Ring' });
        this.styleOptions = this.ringsPane.getByText('Style Options');
        this.ringStyle = this.ringsPane.locator('select');
        this.createRangeRings = this.ringsPane.getByRole('button', { name: 'Create Range Rings' });

        this.quickPane = this.pane('Quick Pic');
        this.quickHint = this.quickPane.getByText('Take a photo to create a marker at your current location');
        this.takePhoto = this.quickPane.getByRole('button', { name: 'Take Photo' });
        this.quickFileInput = this.quickPane.locator('input[type="file"]');
        this.quickError = this.quickPane.getByText('An Error Occurred');

        this.geojsonPane = this.pane('GeoJSON Import');
        this.geojsonFile = this.geojsonPane.locator('input[type="file"]');
        this.geojsonFyi = this.geojsonPane.getByText('Large GeoJSON files should be uploaded via the Imports menu');
        this.geojsonError = this.geojsonPane.getByText('An Error Occurred');
        this.geojsonRows = this.geojsonPane.locator('.feature-row');
        this.geojsonLoading = this.geojsonPane.getByText('Loading...');
        this.createFeatures = this.geojsonPane.getByRole('button', { name: 'Create Features' });
    }

    // A floating tool pane, matched by its header title
    // (.cloudtak-panel alone also matches fixed UI like the menubar)
    pane(title: string): Locator {
        return this.panes().filter({
            has: this.page.getByText(title, { exact: true }),
        });
    }

    // Every open floating tool pane
    panes(): Locator {
        return this.page.locator('.cloudtak-panel.resizable-content');
    }

    paneClose(pane: Locator): Locator {
        return pane.getByTitle('Close Pane');
    }

    toolItem(label: string): Locator {
        return this.menu.getByText(label, { exact: true });
    }

    // Format tab in the coordinate field's unit switcher
    formatTab(label: string): Locator {
        return this.coordSection.getByRole('menuitem', { name: label, exact: true });
    }

    // The Coordinate component inside any tool pane (Coordinate Entry wraps it in
    // div.mx-2, Create Event in div.col-12)
    coordSectionIn(pane: Locator): Locator {
        return pane.locator('div.mx-2, div.col-12').filter({
            has: this.page.locator('label.form-label', { hasText: 'Coordinates' }),
        });
    }

    channelRow(name: string): Locator {
        return this.channelRows.filter({ hasText: name });
    }

    // A measurement fact row (PropertyMeasureRow) in a pane by its label
    measureRow(pane: Locator, label: string): Locator {
        return pane.locator(`div:has(> label.fact-label:text-is("${label}"))`);
    }

    measureDisplay(row: Locator): Locator {
        return row.locator('.cursor-pointer').first();
    }

    // Unit tab (deg/rad/mil or ft/yd/m/km/mi) in a measure row
    unitTab(row: Locator, label: string): Locator {
        return row.getByRole('menuitem', { name: label, exact: true });
    }

    activeUnit(row: Locator): Locator {
        return row.locator('[role="menuitem"].cloudtak-accent');
    }

    // Open a measure field for editing, replace its value and confirm
    async setMeasure(row: Locator, value: string): Promise<void> {
        await this.measureDisplay(row).click();
        await row.locator('input').fill(value);
        await row.getByTitle('Done Editing').click();
    }

    // Trash icon on a ring row, shown only while more than one ring exists
    // (direct child: the field's hover buttons match the same classes deeper down)
    ringRemove(index: number): Locator {
        return this.ringRows.nth(index).locator('> .position-absolute.cursor-pointer');
    }

    // Colour swatch in Style Options by its Tabler name, e.g. 'blue'
    styleSwatch(name: string): Locator {
        return this.ringsPane.locator(`label.form-colorinput:has(input[value="${name}"])`);
    }

    // Width or Opacity slider in Style Options by its label
    styleRange(label: string): Locator {
        return this.ringsPane.locator('.row')
            .filter({ has: this.page.getByText(label, { exact: true }) })
            .last()
            .locator('input[type="range"]');
    }

    readonly activeFormat = (): Locator =>
        this.coordSection.locator('[role="menuitem"].cloudtak-accent');

    // Point type pill by its tooltip label
    pointType(label: string): Locator {
        return this.coordPane.locator(`span[title="${label}"]`);
    }

    // The "<Mode> Editing" label in the bottom toolbar while a draw mode is active
    modeToolbar(mode: string): Locator {
        return this.page.getByText(`${mode} Editing`, { exact: true });
    }

    // Point type pill in the Draw Point toolbar by its tooltip label
    drawPointType(label: string): Locator {
        return this.pointToolbar.locator(`span[title="${label}"]`);
    }

    // Spots in the upper-left of the canvas, clear of the right-hand menu, floating
    // panes and the bottom toolbar; as fractions of the canvas box
    static readonly SPOTS: [number, number][] = [
        [0.22, 0.25], [0.32, 0.22], [0.40, 0.32], [0.30, 0.42], [0.24, 0.36], [0.42, 0.22],
    ];

    // Click canvas spots in order (a move before each click lets click-move modes preview)
    // and return the lng/lat each click landed on
    async clickSpots(map: MapPage, spots: [number, number][]): Promise<[number, number][]> {
        const box = await map.canvas.first().boundingBox();
        if (!box) throw new Error('map canvas has no bounding box');

        const landed: [number, number][] = [];
        for (const [fx, fy] of spots) {
            const x = Math.round(box.width * fx);
            const y = Math.round(box.height * fy);
            landed.push(await map.unproject(x, y));
            await this.page.mouse.move(box.x + x, box.y + y, { steps: 5 });
            await this.page.mouse.click(box.x + x, box.y + y);
        }
        return landed;
    }

    // Vertices in the snapping set the draw tool loaded for the current view
    async snappingCount(): Promise<number> {
        return await this.page.evaluate(() => {
            const root = document.querySelector('#app') as (Element & { __vue_app__?: unknown }) | null;
            const app = root?.__vue_app__ as {
                config: { globalProperties: { $pinia?: { _s: Map<string, { draw?: { snapping: Set<unknown> } }> } } };
            } | undefined;
            return app?.config.globalProperties.$pinia?._s.get('cloudtak')?.draw?.snapping.size ?? 0;
        });
    }

    // Id of the feature a finished draw redirected to (/cot/<id>), skipping ids already seen
    async drawnId(exclude: string[] = []): Promise<string> {
        const current = (): string =>
            /\/cot\/([^/?#]+)/.exec(new URL(this.page.url()).pathname)?.[1] ?? '';
        await expect.poll(() => {
            const id = current();
            return id !== '' && !exclude.includes(id);
        }, { timeout: 15_000, message: 'a finished draw should redirect to /cot/<id>' }).toBe(true);
        return current();
    }

    // Draw one shape with the matching tool and return its id and the lng/lat of each click.
    // Line and polygon end with Finish; the rest complete on their last click.
    async drawShape(
        map: MapPage,
        kind: 'point' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'sector',
        spots: [number, number][] = DrawTools.SHAPE_SPOTS[kind],
    ): Promise<{ id: string; clicked: [number, number][] }> {
        const tools = {
            point: 'Draw Point', line: 'Draw Line', polygon: 'Draw Polygon',
            rectangle: 'Draw Rectangle', circle: 'Draw Circle', sector: 'Draw Sector',
        };
        const seen = /\/cot\/([^/?#]+)/.exec(new URL(this.page.url()).pathname)?.[1];
        await this.openTool(tools[kind]);
        const clicked = await this.clickSpots(map, spots);
        if (kind === 'line' || kind === 'polygon') {
            await this.finishDrawing.click();
        }
        return { id: await this.drawnId(seen ? [seen] : []), clicked };
    }

    // Drag a handle at lng/lat by dx, dy pixels and return the lng/lat it was dropped on
    async dragVertex(map: MapPage, from: [number, number], dx: number, dy: number): Promise<[number, number]> {
        const box = await map.canvas.first().boundingBox();
        if (!box) throw new Error('map canvas has no bounding box');
        const start = await map.project(from[0], from[1]);
        await this.page.mouse.move(box.x + start.x, box.y + start.y);
        await this.page.mouse.down();
        await this.page.mouse.move(box.x + start.x + dx, box.y + start.y + dy, { steps: 10 });
        await this.page.mouse.up();
        return await map.unproject(start.x + dx, start.y + dy);
    }

    // Canvas spots for each shape, in the upper-left clear of panes and the toolbar
    static readonly SHAPE_SPOTS: Record<'point' | 'line' | 'polygon' | 'rectangle' | 'circle' | 'sector', [number, number][]> = {
        point: [[0.22, 0.25]],
        line: [[0.22, 0.25], [0.32, 0.22], [0.40, 0.32]],
        polygon: [[0.22, 0.25], [0.32, 0.22], [0.40, 0.32], [0.30, 0.42]],
        rectangle: [[0.22, 0.25], [0.32, 0.22], [0.30, 0.42]],
        circle: [[0.22, 0.25], [0.32, 0.22]],
        sector: [[0.22, 0.25], [0.32, 0.22], [0.30, 0.42]],
    };

    // Hand the import pane a file built in the test
    async chooseGeoJSON(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
        await this.geojsonFile.setInputFiles(file);
    }

    async openMenu(): Promise<void> {
        await this.page.getByTitle('Geometry Editing').click();
        await expect(this.menuTitle).toBeVisible();
    }

    async openTool(label: string): Promise<void> {
        await this.openMenu();
        await this.toolItem(label).click();
    }

    async openCoordinateEntry(): Promise<void> {
        await this.openTool('Coordinate Input');
        await expect(this.coordPane).toBeVisible();
    }

    // Open the coordinate field for editing and replace its value
    async setCoordinates(value: string): Promise<void> {
        await this.coordDisplay.click();
        await expect(this.coordInput).toBeVisible();
        await this.coordInput.fill(value);
    }

    async coordinatesText(): Promise<string> {
        return (await this.coordDisplay.innerText()).trim();
    }

    // Create a point with Coordinate Entry. Without coordinates it lands on the map centre;
    // otherwise coords is a DD string ("lat, lng"). The pane closes and the map flies to the point.
    async createNamedPoint(name: string, coords?: string): Promise<void> {
        await this.openCoordinateEntry();
        await this.nameInput.fill(name);
        if (coords === undefined) {
            await this.createPoint.click();
        } else {
            // Enter in the coordinate field submits the point
            await this.setCoordinates(coords);
            await this.coordInput.press('Enter');
        }
        await expect(this.coordPane).toBeHidden();
    }

    // Page position and lng/lat of a canvas fraction (same fractions as clickSpots)
    async canvasPoint(map: MapPage, fx: number, fy: number): Promise<{ x: number; y: number; lngLat: [number, number] }> {
        const box = await map.canvas.first().boundingBox();
        if (!box) throw new Error('map canvas has no bounding box');
        const cx = Math.round(box.width * fx);
        const cy = Math.round(box.height * fy);
        return { x: box.x + cx, y: box.y + cy, lngLat: await map.unproject(cx, cy) };
    }

    // Current draw mode from the draw store ('freehand' is the lasso)
    async drawMode(): Promise<string | undefined> {
        return await this.page.evaluate(() => {
            const root = document.querySelector('#app') as (Element & { __vue_app__?: unknown }) | null;
            const app = root?.__vue_app__ as {
                config: { globalProperties: { $pinia?: { _s: Map<string, { draw?: { mode?: string } }> } } };
            } | undefined;
            return app?.config.globalProperties.$pinia?._s.get('cloudtak')?.draw?.mode;
        });
    }

    // Drag a lasso through canvas fractions; releasing the button finishes the shape
    async dragLasso(map: MapPage, path: [number, number][]): Promise<void> {
        await expect.poll(() => this.drawMode(), { message: 'the lasso mode should be active' }).toBe('freehand');
        const points = [];
        for (const [fx, fy] of path) {
            points.push(await this.canvasPoint(map, fx, fy));
        }
        const [first, ...rest] = points;
        if (!first) throw new Error('lasso needs a path');
        // Approach the start so the draw layer sees the pointer before the button goes down
        await this.page.mouse.move(first.x + 30, first.y + 30);
        await this.page.mouse.move(first.x, first.y, { steps: 6 });
        await this.page.mouse.down();
        for (const point of [...rest, first]) {
            await this.page.mouse.move(point.x, point.y, { steps: 8 });
        }
        await this.page.mouse.up();
    }
}
