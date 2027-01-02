import { expect, type Page, type Locator } from '@playwright/test';
import type { DrawTools } from './DrawTools.ts';

// "Buffer Geometry" dialog from the radial menu's Share submenu (BufferInput.vue)
export class BufferDialog {
    readonly page: Page;
    readonly dialog: Locator;
    readonly radius: Locator;
    readonly cancel: Locator;
    readonly apply: Locator;
    readonly close: Locator;

    constructor(page: Page) {
        this.page = page;
        this.dialog = page.locator('.modal-content').filter({ hasText: 'Buffer Geometry' });
        this.radius = this.dialog.locator('.modal-body');
        this.cancel = this.dialog.getByRole('button', { name: 'Cancel', exact: true });
        this.apply = this.dialog.getByRole('button', { name: 'Apply', exact: true });
        this.close = this.dialog.getByLabel('Close');
    }

    // Set the radius in the given unit, apply it and wait for the dialog to close
    async applyRadius(drawTools: DrawTools, unit: string, value: string): Promise<void> {
        await drawTools.unitTab(this.radius, unit).click();
        await drawTools.setMeasure(this.radius, value);
        await this.apply.click();
        await expect(this.dialog).toBeHidden();
    }
}
