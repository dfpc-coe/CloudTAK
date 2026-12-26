import type { Page, Locator, Response } from '@playwright/test';
import { expect } from '@playwright/test';

/**
 * Page Object for the CloudTAK Login view (/login)
 */
export class LoginPage {
    readonly page: Page;
    readonly username: Locator;
    readonly password: Locator;
    readonly signIn: Locator;

    constructor(page: Page) {
        this.page = page;
        this.username = page.locator('input[autocomplete="username webauthn"]');
        this.password = page.locator('input[type="password"]');
        this.signIn = page.getByRole('button', { name: 'Sign In', exact: true });
    }

    async goto(): Promise<void> {
        await this.page.goto('/login');
    }

    /**
     * Authenticate through the real login form, exactly as a user would,
     * and wait until the app has navigated away from /login.
     *
     * The SPA fetches brand configuration before rendering the form, so the
     * first visibility check gets a generous timeout.
     */
    async login(username: string, password: string): Promise<void> {
        await expect(this.username).toBeVisible({ timeout: 30_000 });

        await this.username.fill(username);
        await this.password.first().fill(password);

        // Note how the sign-in request ends, so a login that never completes can say why
        let status = 'no response';
        const onResponse = (res: Response): void => {
            if (res.request().method() === 'POST' && new URL(res.url()).pathname === '/api/login') {
                status = String(res.status());
            }
        };
        this.page.on('response', onResponse);

        try {
            await this.signIn.click();
            await this.page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
        } catch (err) {
            const dialog = await this.page.locator('.modal-content').first().innerText({ timeout: 2_000 })
                .then((text) => text.replace(/\s+/g, ' ').slice(0, 200))
                .catch(() => 'none');
            throw new Error(`Login did not leave /login within 30s: POST /api/login ${status}, error dialog: ${dialog} (${String(err)})`);
        } finally {
            this.page.off('response', onResponse);
        }
    }
}
