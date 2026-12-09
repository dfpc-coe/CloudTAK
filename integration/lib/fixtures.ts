import { test as base, expect, type Page } from '@playwright/test';
import { LoginPage } from '../pages/LoginPage.ts';
import { MapPage } from '../pages/MapPage.ts';
import { MenuPackages } from '../pages/MenuPackages.ts';
import { DrawTools } from '../pages/DrawTools.ts';
import { MenuFeatures } from '../pages/MenuFeatures.ts';
import { SelectedFeatures } from '../pages/SelectedFeatures.ts';
import { RadialMenu } from '../pages/RadialMenu.ts';
import { FeatureDetails } from '../pages/FeatureDetails.ts';
import { BufferDialog } from '../pages/BufferDialog.ts';
import { AppearancePane } from '../pages/AppearancePane.ts';
import { cloudtakUsername, cloudtakPassword } from './env.ts';

type Options = {
    autoLogin: boolean;
};

export async function skipPermissionsModal(page: Page): Promise<void> {
    const skip = page.getByRole('button', { name: 'Skip for now' });
    if (await skip.isVisible({ timeout: 1000 }).catch(() => false)) {
        await skip.click();
    }
}

type Fixtures = {
    loginPage: LoginPage;
    map: MapPage;
    authedMap: MapPage;
    pageErrors: Error[];
    readyMap: MapPage;
    menuPackages: MenuPackages;
    drawTools: DrawTools;
    menuFeatures: MenuFeatures;
    selected: SelectedFeatures;
    radial: RadialMenu;
    details: FeatureDetails;
    buffer: BufferDialog;
    appearance: AppearancePane;
};

export const test = base.extend<Fixtures & Options>({

    autoLogin: [true, { option: true }],

    page: async ({ page, autoLogin }, use) => {
        if (autoLogin) {
            const login = new LoginPage(page);
            await login.goto();
            await login.login(cloudtakUsername(), cloudtakPassword());
        }
        await use(page);
    },

    // Unauthenticated LoginPage, already on /login.
    loginPage: async ({ page }, use) => {
        const login = new LoginPage(page);
        await login.goto();
        await use(login);
    },

    // Bare MapPage for the current page (no navigation performed).
    map: async ({ page }, use) => {
        await use(new MapPage(page));
    },

    // Password login -> map loaded -> permissions modal skipped.
    authedMap: async ({ page, autoLogin }, use) => {
        if (!autoLogin) {
            const login = new LoginPage(page);
            await login.goto();
            await login.login(cloudtakUsername(), cloudtakPassword());
        }
        const map = new MapPage(page);
        await map.waitUntilLoaded();
        await skipPermissionsModal(page);
        await use(map);
    },

    // Uncaught exceptions and unhandled rejections, collected from before the first navigation.
    pageErrors: async ({ page }, use) => {
        const errors: Error[] = [];
        page.on('pageerror', (err) => errors.push(err));
        await use(errors);
    },

    // Map opened on the logged-in page, loaded, permissions modal skipped, tiles idle.
    // Depends on pageErrors so the listener is attached before goto().
    readyMap: async ({ page, pageErrors: _pageErrors }, use) => {
        const map = new MapPage(page);
        await map.goto();
        await map.waitUntilLoaded();
        await skipPermissionsModal(page);
        await map.expectMapIdle();
        await use(map);
    },

    // Data Packages menu panel
    menuPackages: async ({ page }, use) => {
        await use(new MenuPackages(page));
    },

    // Drawing Tools dropdown and tool panes
    drawTools: async ({ page }, use) => {
        await use(new DrawTools(page));
    },

    // Features menu panel
    menuFeatures: async ({ page }, use) => {
        await use(new MenuFeatures(page));
    },

    // Selected Features panel (lasso results)
    selected: async ({ page }, use) => {
        await use(new SelectedFeatures(page));
    },

    // Radial menu around a clicked marker
    radial: async ({ page }, use) => {
        await use(new RadialMenu(page));
    },

    // Feature details pane
    details: async ({ page }, use) => {
        await use(new FeatureDetails(page));
    },

    // Buffer Geometry dialog
    buffer: async ({ page }, use) => {
        await use(new BufferDialog(page));
    },

    // Appearance pane
    appearance: async ({ page }, use) => {
        await use(new AppearancePane(page));
    },
});

// First-login onboarding (WarnConfiguration.vue): set the required callsign
// decline the location disclosure, then skip the permission requests
// Every step is optional
export async function completeFirstLoginSetup(page: Page, callsign: string): Promise<void> {
    const callsignInput = page.getByPlaceholder('Enter your callsign');
    if (await callsignInput.isVisible({ timeout: 5000 }).catch(() => false)) {
        await callsignInput.fill(callsign);
        await page.getByRole('button', { name: 'Get Started' }).click();
    }

    const notNow = page.getByRole('button', { name: 'Not now' });
    if (await notNow.isVisible({ timeout: 2000 }).catch(() => false)) {
        await notNow.click();
    }

    await skipPermissionsModal(page);
}

export { expect };