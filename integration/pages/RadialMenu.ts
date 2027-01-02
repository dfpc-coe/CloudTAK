import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import type { MapPage } from './MapPage.ts';

// Radial menu that opens around a clicked marker (RadialMenu.vue / RadialMenu.js).
// Slices are svg groups keyed by data-id: edit, delete, lock, geometry-change, view;
// geometry-change opens a submenu with geometry-buffer and copy, plus a centre back button.
export class RadialMenu {
    readonly page: Page;
    readonly popup: Locator;
    readonly current: Locator;
    readonly slices: Locator;
    readonly back: Locator;
    readonly picker: Locator;
    readonly pickerRows: Locator;

    constructor(page: Page) {
        this.page = page;
        this.popup = page.locator('.radial-menu-popup');
        // The visible level; hidden levels carry the inner or outer class
        this.current = this.popup.locator('svg.menu:not(.inner):not(.outer)');
        this.slices = this.current.locator('> g.sector');
        this.back = this.current.locator('> g.center');
        // Overlapping features open this list instead of a menu (MultipleSelect.vue)
        this.picker = page.locator('.multiple-select-popup');
        this.pickerRows = this.picker.locator('div.col-12[role="menuitem"]');
    }

    slice(id: string): Locator {
        return this.current.locator(`> g.sector[data-id="${id}"]`);
    }

    async sliceIds(): Promise<(string | null)[]> {
        return await this.slices.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-id')));
    }

    // Slices are svg shapes with transitions, so click the middle of the icon with the mouse
    async clickSlice(id: string): Promise<void> {
        const box = await this.slice(id).locator('use').boundingBox();
        if (!box) throw new Error(`radial slice ${id} has no bounding box`);
        await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }

    // Click the marker at lng/lat on the map and wait for its menu
    async openAt(map: MapPage, lng: number, lat: number): Promise<void> {
        // The map may still be easing to the marker; wait for it to settle, then click once
        // (the menu builds from the worker database, so it can take a few seconds to appear)
        await map.expectMapIdle();
        const { x, y } = await map.project(lng, lat);
        await map.canvas.first().click({ position: { x, y } });
        await expect(this.slices.first()).toBeVisible({ timeout: 15_000 });
    }

    // Click the map at lng/lat and wait for the overlap picker
    async openPickerAt(map: MapPage, lng: number, lat: number): Promise<void> {
        await map.expectMapIdle();
        const { x, y } = await map.project(lng, lat);
        await map.canvas.first().click({ position: { x, y } });
        await expect(this.picker).toBeVisible({ timeout: 15_000 });
    }

    // Ids of the features the picker lists, in row order
    async pickerIds(): Promise<string[]> {
        return await this.page.evaluate(() => {
            const root = document.querySelector('#app') as (Element & { __vue_app__?: unknown }) | null;
            const app = root?.__vue_app__ as {
                config: { globalProperties: { $pinia?: { _s: Map<string, { select?: { feats: { properties: { id?: string } }[] } }> } } };
            } | undefined;
            const feats = app?.config.globalProperties.$pinia?._s.get('cloudtak')?.select?.feats ?? [];
            return feats.map((feat) => String(feat.properties.id));
        });
    }

    // Id of the feature the open radial menu belongs to
    async targetId(): Promise<string> {
        return await this.page.evaluate(() => {
            const root = document.querySelector('#app') as (Element & { __vue_app__?: unknown }) | null;
            const app = root?.__vue_app__ as {
                config: { globalProperties: { $pinia?: { _s: Map<string, { radial?: { cot?: { properties?: { id?: string } } } }> } } };
            } | undefined;
            return String(app?.config.globalProperties.$pinia?._s.get('cloudtak')?.radial?.cot?.properties?.id);
        });
    }
}
