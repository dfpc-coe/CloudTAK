import type { Page, Locator } from '@playwright/test';
import { expect } from '@playwright/test';

export class MenuMissions {
    readonly page: Page;
    readonly createSync: Locator;
    readonly refresh: Locator;
    readonly tabs: Locator;
    readonly filterInput: Locator;
    readonly filterButton: Locator;
    readonly sortButton: Locator;
    readonly sortOptions: Locator;
    readonly rows: Locator;
    readonly rowNames: Locator;
    readonly noMatch: Locator;
    readonly noSubscribed: Locator;
    readonly pane: Locator;
    readonly errorDialog: Locator;
    readonly paneTitle: Locator;
    readonly back: Locator;
    readonly description: Locator;
    readonly paneError: Locator;
    readonly searchTemplates: Locator;
    readonly closeTemplateSearch: Locator;
    readonly templateSearchInput: Locator;
    readonly templateCards: Locator;
    readonly channelsFilter: Locator;
    readonly advancedOptions: Locator;
    readonly newKeyword: Locator;
    readonly passwordToggle: Locator;
    readonly passwordInput: Locator;
    readonly defaultRole: Locator;
    readonly createDataSync: Locator;

    constructor(page: Page) {
        this.page = page;
        this.createSync = page.getByTitle('Create Sync');
        this.refresh = page.getByTitle('Refresh');
        this.tabs = page.getByRole('group').filter({ has: page.getByRole('radio', { name: 'Available' }) });
        this.filterInput = page.getByPlaceholder('Filter data syncs');
        this.filterButton = page.getByTitle('Filter');
        this.sortButton = page.getByTitle('Sort');
        this.sortOptions = page.locator('.tabler-dropdown__menu .dropdown-item');
        this.rows = page.locator('.standard-item');
        this.rowNames = this.rows.locator('.fw-semibold');
        this.noMatch = page.getByText('No data syncs match your filter');
        this.noSubscribed = page.getByText('No subscribed data syncs');
        this.pane = page.locator('.cloudtak-header').filter({ hasText: 'New Data Sync' }).locator('xpath=..');
        this.errorDialog = page.getByRole('dialog').filter({ hasText: 'Website Error' });
        this.paneTitle = this.pane.locator('.cloudtak-header').getByText('New Data Sync', { exact: true });
        this.back = this.pane.locator('.cloudtak-header').getByTitle('Back');
        this.description = this.pane.getByPlaceholder('No Description');
        this.paneError = this.pane.locator('.card-body').filter({ has: page.locator('h3') });
        this.searchTemplates = this.pane.getByTitle('Search Templates');
        this.closeTemplateSearch = this.pane.getByTitle('Close Search');
        this.templateSearchInput = this.pane.getByPlaceholder('Search Templates...');
        this.templateCards = this.pane.locator('.card');
        this.channelsFilter = this.pane.getByPlaceholder('Filter Channels...');
        this.advancedOptions = this.pane.getByText('Advanced Options');
        this.newKeyword = this.pane.getByTitle('Add keyword');
        this.passwordToggle = this.pane.locator('.form-switch input[type="checkbox"]');
        this.passwordInput = this.field('Password');
        this.defaultRole = this.field('Default Subscriber Role');
        this.createDataSync = this.pane.getByRole('button', { name: 'Create Data Sync' });
    }

    templateCard(name: string): Locator {
        return this.templateCards.filter({ hasText: name });
    }

    channelOption(name: string): Locator {
        return this.pane.locator('.cursor-pointer').filter({ hasText: name }).first();
    }

    field(label: string): Locator {
        return this.pane
            .locator(`xpath=.//span[text()="${label}"]/ancestor::div[contains(@class, "row")][1]`)
            .locator('input, select');
    }

    async openCreatePane(): Promise<void> {
        await this.createSync.click();
        await expect(this.paneTitle).toBeVisible();
        await expect(this.createDataSync).toBeVisible();
    }

    async templateCardNames(): Promise<string[]> {
        return (await this.templateCards.locator('.small').allTextContents()).map((name) => name.trim());
    }

    tab(label: 'Subscribed' | 'Available'): Locator {
        return this.tabs.locator('label').filter({ hasText: label });
    }

    tabRadio(label: 'Subscribed' | 'Available'): Locator {
        return this.tabs.getByRole('radio', { name: label });
    }

    sortOption(label: string): Locator {
        return this.sortOptions.filter({ hasText: label });
    }

    rowPasswordInput(name: string): Locator {
        return this.rows.filter({ hasText: name }).locator('input[type="password"]');
    }

    rowUnlockButton(name: string): Locator {
        return this.rows.filter({ hasText: name }).getByRole('button', { name: 'Unlock' });
    }

    async names(): Promise<string[]> {
        return (await this.rowNames.allTextContents()).map((name) => name.trim());
    }

    async waitForList(): Promise<void> {
        await expect(this.rows.first()).toBeVisible({ timeout: 30_000 });
    }

    async showAvailable(): Promise<void> {
        await this.tab('Available').click();
        await expect(this.tabRadio('Available')).toBeChecked();
        await this.waitForList();
    }
}
