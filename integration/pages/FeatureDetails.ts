import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import type { Buffer } from 'node:buffer';

// Details pane of one feature (/cot/<id>, CoTView.vue)
export class FeatureDetails {
    readonly page: Page;
    readonly panel: Locator;
    readonly detailsTab: Locator;
    readonly debugTab: Locator;
    readonly zoomTo: Locator;
    readonly navigate: Locator;
    readonly lockOn: Locator;
    readonly share: Locator;
    readonly breadcrumb: Locator;
    readonly moreActions: Locator;
    readonly deleteButton: Locator;
    readonly chat: Locator;
    readonly addAttachment: Locator;
    readonly navigationBar: Locator;
    readonly thumbnails: Locator;
    readonly editAppearance: Locator;
    readonly radiusRow: Locator;

    constructor(page: Page) {
        this.page = page;
        this.panel = page.getByRole('menubar');
        this.detailsTab = this.panel.getByText('Details', { exact: true });
        this.debugTab = this.panel.getByText('Debug', { exact: true });
        this.zoomTo = this.panel.getByTitle('Zoom To', { exact: true });
        this.navigate = this.panel.getByTitle('Navigate', { exact: true });
        this.lockOn = this.panel.getByTitle('Lock On', { exact: true });
        this.share = this.panel.getByTitle('Share', { exact: true });
        this.breadcrumb = this.panel.getByTitle('Breadcrumb', { exact: true });
        this.moreActions = this.panel.getByTitle('More Actions', { exact: true });
        this.deleteButton = this.panel.getByTitle('Delete', { exact: true });
        this.chat = this.panel.getByTitle('Chat', { exact: true });
        this.addAttachment = this.panel.getByTitle('Add Attachment', { exact: true });
        this.navigationBar = page.locator('.cloudtak-navigating');
        this.thumbnails = this.panel.locator('.attachment-thumb');
        this.editAppearance = this.panel.getByTitle('Edit Appearance');
        // The Radius row of a circle: the block that holds the label and its unit tabs
        this.radiusRow = this.panel.locator('div').filter({ hasText: /^Radius/ }).filter({ has: page.getByTitle('Feet', { exact: true }) }).last();
    }

    // Section label (Location, Creator, Remarks, Attachments)
    label(text: string): Locator {
        return this.panel.getByText(text, { exact: true });
    }

    // Location format tab (DD, DM, DMS, MGRS, UTM) by its tooltip
    format(label: string): Locator {
        const titles: Record<string, string> = {
            DD: 'Decimal Degrees',
            DM: 'Degrees Minutes',
            DMS: 'Degrees Minutes Seconds',
            MGRS: 'Military Grid Reference System',
            UTM: 'Universal Transverse Mercator',
        };
        return this.panel.getByTitle(titles[label] ?? label, { exact: true });
    }

    // Add Attachment opens the file chooser at once, so catch it and hand it the file
    async attach(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
        const chooser = this.page.waitForEvent('filechooser');
        await this.addAttachment.click();
        await (await chooser).setFiles(file);
        await expect(this.thumbnails).toHaveCount(1, { timeout: 30_000 });
    }

    // More Actions menu entry by label
    action(label: string): Locator {
        return this.page.getByText(label, { exact: true });
    }
}
