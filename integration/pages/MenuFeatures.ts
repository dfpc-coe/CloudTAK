import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';
import type { MapPage } from './MapPage.ts';

// Features menu panel (MenuFeatures.vue): the list of archived features
export class MenuFeatures {
    readonly page: Page;
    readonly panel: Locator;
    readonly title: Locator;
    readonly rows: Locator;
    readonly empty: Locator;

    constructor(page: Page) {
        this.page = page;
        this.panel = page.getByRole('menubar');
        this.title = this.panel.locator('.cloudtak-header .strong');
        this.rows = this.panel.locator('#general > div');
        this.empty = this.panel.getByText('No Archived Features');
    }

    // A list row by feature id (the row root carries the id; the grip handle repeats it)
    row(id: string): Locator {
        return this.rows.and(this.page.locator(`[id="${id}"]`));
    }

    // Opens from the right-hand menu, first leaving any pane (such as a feature's details) that is showing
    async open(map: MapPage): Promise<void> {
        if (await map.closeMenu.isVisible()) {
            await map.closeMenu.click();
        }
        await map.openMenu.click();
        await map.menuItem('Features').click();
        await expect(this.title).toHaveText('Features');
    }
}
