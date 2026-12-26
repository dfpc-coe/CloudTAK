import type { Page, Locator } from '@playwright/test';

// "Selected Features" panel that a lasso fills (SelectFeats.vue)
export class SelectedFeatures {
    readonly page: Page;
    readonly panel: Locator;
    readonly rows: Locator;
    readonly close: Locator;
    readonly share: Locator;
    readonly moreOptions: Locator;
    readonly newDataPackage: Locator;
    readonly moveToDataSync: Locator;
    readonly deleteFeatures: Locator;

    constructor(page: Page) {
        this.page = page;
        this.panel = page.locator('.cloudtak-panel').filter({ hasText: 'Selected Features' });
        this.rows = this.panel.locator('.feature-row');
        this.close = this.panel.getByTitle('Close', { exact: true });
        this.share = this.panel.getByRole('button', { name: 'Share' });
        this.moreOptions = this.panel.getByTitle('More Options');
        this.newDataPackage = page.getByText('New Data Package', { exact: true });
        this.moveToDataSync = page.getByText('Move to Data Sync', { exact: true });
        this.deleteFeatures = page.getByText('Delete Features', { exact: true });
    }

    // Row for a feature by callsign
    row(callsign: string): Locator {
        return this.rows.filter({ hasText: callsign });
    }

    // Callsigns of every selected row, in list order
    async callsigns(): Promise<string[]> {
        return (await this.rows.locator('.fw-semibold').allInnerTexts()).map((text) => text.trim());
    }
}
