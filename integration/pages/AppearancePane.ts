import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';

// Appearance pane of a feature (/cot/<id>/appearance, CoTAppearance.vue); changes apply as they are made
export class AppearancePane {
    readonly page: Page;
    readonly panel: Locator;
    readonly header: Locator;
    readonly subtitle: Locator;
    readonly affiliationMenu: Locator;
    readonly typeTrigger: Locator;
    readonly typeSearch: Locator;

    constructor(page: Page) {
        this.page = page;
        this.panel = page.getByRole('menubar');
        this.header = this.panel.locator('.fw-bold.text-truncate').first();
        this.subtitle = this.panel.locator('.text-secondary.small.text-truncate').first();
        // "More affiliations" dropdown; its label also shows a rarer affiliation and the context
        this.affiliationMenu = this.panel.locator('button.btn-ghost-secondary').first();
        this.typeTrigger = this.panel.locator('.type-trigger');
        this.typeSearch = page.getByPlaceholder('Search all types');
    }

    // The four affiliation chips
    chip(label: string): Locator {
        return this.panel.getByRole('radio', { name: label, exact: true });
    }

    // Entry in the affiliation dropdown (More affiliations, then Context)
    menuEntry(label: string): Locator {
        return this.page.locator('.dropdown-item').filter({ has: this.page.getByText(label, { exact: true }) });
    }

    // Pick from the dropdown: a rarer affiliation, or a context (Reality, Exercise, Simulation)
    async chooseFromMenu(label: string): Promise<void> {
        await this.affiliationMenu.click();
        await this.menuEntry(label).click();
    }

    // Marker style button: Military symbol, Custom icon or Spot
    marker(label: string): Locator {
        return this.panel.getByRole('radio', { name: label, exact: true });
    }

    // Colour swatch by its name (White, Red, Orange, ...)
    swatch(label: string): Locator {
        return this.panel.locator(`button[role="radio"][title="${label}"]`);
    }

    // Indicator pill (Headquarters, Task force, Feint / Dummy)
    indicator(label: string): Locator {
        return this.panel.getByRole('button', { name: label, exact: true });
    }

    // Search all types and take the first row with that title
    async chooseType(search: string, title: string): Promise<void> {
        await this.typeTrigger.click();
        await this.typeSearch.fill(search);
        await this.panel.locator('.type-panel button').filter({ has: this.page.getByText(title, { exact: true }) }).first().click();
        await expect(this.typeSearch).toBeHidden();
    }
}
