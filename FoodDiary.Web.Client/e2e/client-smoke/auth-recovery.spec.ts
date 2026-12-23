import { expect, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync, installVerificationHubAsync, seedClientSessionAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const MAX_RESTORATION_REQUESTS = 3;
const HTTP_NO_CONTENT = 204;
const HTTP_SERVICE_UNAVAILABLE = 503;
const ACTIVE_TOAST = 'fd-ui-toast-host fd-ui-toast-item:not(.is-leaving)';

test.beforeEach(async ({ page, baseURL }) => {
    await page.route('**/*', async route => {
        if (new URL(route.request().url()).origin === baseURL) {
            await route.continue();
        } else {
            await route.abort('blockedbyclient');
        }
    });
});

test('a cookie-free guest opens the landing and login without browser errors', async ({ page }) => {
    const state = await installClientAuthApiAsync(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') {
            errors.push(message.text());
        }
    });
    const restoration = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/auth/session');
    await page.goto('/');
    const restored = await restoration;
    expect(restored.status()).toBe(HTTP_NO_CONTENT);
    await expect(page.locator('h1')).toBeVisible();
    await page.goto('/?auth=login');
    await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
    await expect(page.locator(ACTIVE_TOAST)).toHaveCount(0);
    expect(state.authenticated).toBe(false);
    expect(state.unexpectedRequests).toEqual([]);
    expect(errors).toEqual([]);
});

test('a session warning leaves the landing page in place and can be expanded or dismissed', async ({ page }) => {
    await installClientAuthApiAsync(page);
    await page.route('**/api/v1/logs', async route => route.fulfill({ status: 204 }));
    await page.goto('/');
    const heading = page.locator('h1');
    await expect(heading).toBeVisible();
    const headingTopAsync = async (): Promise<number> =>
        heading.evaluate(async element => {
            await document.fonts.ready;
            return element.getBoundingClientRect().top;
        });
    const top = await headingTopAsync();

    await page.route('**/api/v1/auth/session', async route => route.fulfill({ status: HTTP_SERVICE_UNAVAILABLE, json: {} }));
    await page.reload();
    await expect(page.getByText('Connection needed', { exact: true })).toBeVisible();
    await expect(heading).toBeVisible();
    expect(await headingTopAsync(), 'Session warning must not shift the page').toBeCloseTo(top);

    const toast = page.locator(ACTIVE_TOAST);
    const details = toast.getByRole('button', { name: 'Connection needed' });
    await expect(details).toHaveAttribute('aria-expanded', 'false');
    await details.click();
    await expect(toast.getByText(/We could not check your sign-in session/u)).toBeVisible();
    expect(await headingTopAsync()).toBeCloseTo(top);
    await toast.getByRole('button', { name: 'Close notification' }).click();
    await expect(page.locator('fd-ui-toast-item')).toHaveCount(0);
    expect(await headingTopAsync()).toBeCloseTo(top);
});

test('an existing browser session restores the dashboard after reload', async ({ page }) => {
    const state = await installClientAuthApiAsync(page);
    state.authenticated = true;
    await page.goto('/dashboard');
    await expect(page.locator('fd-dashboard')).toBeVisible();
    await page.reload();
    await expect(page.locator('fd-dashboard')).toBeVisible();
    await expect(page.locator(ACTIVE_TOAST)).toHaveCount(0);
    expect(state.unexpectedRequests).toEqual([]);
});

test('a Russian narrow-screen session outage preserves the requested route and recovers through the retry control', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const state = await installClientAuthApiAsync(page, userFixture({ language: 'ru' }));
    await page.route('**/api/v1/logs', async route => route.fulfill({ status: 204 }));
    state.authenticated = true;
    let unavailable = true;
    let restorations = 0;
    await page.route('**/api/v1/auth/session', async route => {
        restorations++;
        if (unavailable) {
            await route.fulfill({ status: 503, json: {} });
        } else {
            await route.fallback();
        }
    });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/dashboard');
    const notice = page.locator(ACTIVE_TOAST).filter({ hasText: 'Нужно подключение' });
    await expect(notice.getByText('Нужно подключение', { exact: true })).toBeVisible();
    await expect(page.locator('fd-dashboard')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath('recovery-ru-mobile.png'), fullPage: true });
    unavailable = false;
    await notice.getByRole('button', { name: 'Повторить', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/dashboard$/u);
    await expect(page.locator('fd-dashboard')).toBeVisible();
    await expect(notice).toHaveCount(0);
    expect(restorations).toBeGreaterThanOrEqual(2);
    expect(restorations).toBeLessThanOrEqual(MAX_RESTORATION_REQUESTS);
    expect(state.unexpectedRequests).toEqual([]);
    expect(errors).toEqual([]);
});

test('failed sign-out remains visibly pending across reload and retries the original session before restoring', async ({ page }) => {
    const user = userFixture({ isEmailConfirmed: false });
    await installClientAuthApiAsync(page, user);
    await installVerificationHubAsync(page);
    await page.route('**/api/v1/logs', async route => route.fulfill({ status: 204 }));
    await seedClientSessionAsync(page, user);
    const originalSession = '00000000-0000-4000-8000-000000000002';
    const logoutPath = '/api/v1/auth/logout';
    const notice = page.locator(ACTIVE_TOAST).filter({ hasText: 'Sign-out not confirmed' });
    const accessDialog = page.getByRole('dialog', { name: 'Account access' });
    const retry = notice.getByRole('button', { name: 'Try again', exact: true });
    let unavailable = true;
    const selectors: Array<string | undefined> = [];
    await page.route(`**${logoutPath}`, async route => {
        selectors.push(route.request().headers()['x-fooddiary-session']);
        if (unavailable) {
            await route.fulfill({ status: HTTP_SERVICE_UNAVAILABLE, json: {} });
        } else {
            await route.fallback();
        }
    });
    const waitForLogoutAsync = async (expectedStatus: number): Promise<void> => {
        const request = await page.waitForRequest(
            candidate => candidate.method() === 'POST' && new URL(candidate.url()).pathname === logoutPath,
        );
        expect(request.headers()['x-fooddiary-session']).toBe(originalSession);
        const response = await request.response();
        if (response === null) {
            throw new Error('The logout request failed before receiving a response.');
        }
        expect(response.status()).toBe(expectedStatus);
        await response.finished();
    };

    await page.goto('/verify-pending');
    await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible();
    await Promise.all([
        waitForLogoutAsync(HTTP_SERVICE_UNAVAILABLE),
        page.getByRole('button', { name: 'Sign out and use another email', exact: true }).click(),
    ]);
    await expect(notice).toContainText('server has not confirmed sign-out');
    await expect(accessDialog).toBeVisible();

    await Promise.all([waitForLogoutAsync(HTTP_SERVICE_UNAVAILABLE), page.reload()]);
    await expect(notice).toContainText('server has not confirmed sign-out');
    await expect(page.locator('fd-email-verification-pending')).toHaveCount(0);
    await accessDialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(accessDialog).toBeHidden();
    await expect(retry).toBeEnabled();
    const pending: unknown = JSON.parse((await page.evaluate(() => localStorage.getItem('pendingBrowserLogout'))) ?? 'null');
    expect(pending).toMatchObject({
        sessionId: originalSession,
        contextId: null,
        telegram: false,
    });
    await page.screenshot({ path: test.info().outputPath('pending-logout-reload.png'), fullPage: true });

    const attemptsBeforeRetry = selectors.length;
    unavailable = false;
    await Promise.all([waitForLogoutAsync(HTTP_NO_CONTENT), retry.click()]);
    await expect(notice).toHaveCount(0);
    await expect(accessDialog.getByLabel('Email', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('pendingBrowserLogout'))).toBeNull();
    expect(selectors).toHaveLength(attemptsBeforeRetry + 1);
    expect(selectors.every(value => value === originalSession)).toBe(true);
});

test('signing in to a replacement account in another tab clears the old pending logout without revoking the replacement', async ({
    page,
    context,
}) => {
    const oldUser = userFixture({ isEmailConfirmed: false });
    const replacement = userFixture({ id: '00000000-0000-4000-8000-000000000003', username: 'replacement-user' });
    const other = await context.newPage();
    const firstState = await installClientAuthApiAsync(page, oldUser);
    const secondState = await installClientAuthApiAsync(other, oldUser);
    await installVerificationHubAsync(page);
    firstState.authenticated = true;
    secondState.authenticated = true;
    const logoutSelectors: Array<string | undefined> = [];
    let replaced = false;
    for (const tab of [page, other]) {
        await tab.route('**/api/v1/logs', async route => route.fulfill({ status: 204 }));
        await tab.route('**/api/v1/auth/session', async route => {
            await route.fulfill(
                jsonFixture(contract, 'POST', route.request().url(), {
                    sessionId: replaced ? '00000000-0000-4000-8000-000000000004' : '00000000-0000-4000-8000-000000000002',
                    roles: ['User'],
                    user: replaced ? replacement : oldUser,
                }),
            );
        });
        await tab.route('**/api/v1/auth/logout', async route => {
            logoutSelectors.push(route.request().headers()['x-fooddiary-session']);
            await route.fulfill({ status: 503, json: {} });
        });
    }
    await page.goto('/verify-pending');
    await expect(page.getByRole('heading', { name: 'Check your email', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Sign out and use another email', exact: true }).click();
    await expect(page.locator(ACTIVE_TOAST).filter({ hasText: 'Sign-out not confirmed' })).toContainText(
        'server has not confirmed sign-out',
    );
    await other.route('**/api/v1/auth/login', async route => {
        replaced = true;
        firstState.user = replacement;
        secondState.user = replacement;
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                sessionId: '00000000-0000-4000-8000-000000000004',
                roles: ['User'],
                user: replacement,
            }),
        );
    });
    await other.goto('/?auth=login');
    await other.getByLabel('Email', { exact: true }).fill('replacement@example.test');
    await other.getByTestId('password-entry').click();
    await other.getByLabel('Password', { exact: true }).fill('SyntheticPassword123!');
    await other.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(other.locator('fd-dashboard')).toBeVisible();
    expect(await other.evaluate(() => localStorage.getItem('pendingBrowserLogout'))).toBeNull();
    await page.goto('/dashboard');
    await expect(page.locator('fd-dashboard')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.getItem('userId'))).toBe(replacement.id);
    expect(logoutSelectors.length).toBeGreaterThan(0);
    expect(logoutSelectors.every(value => value === '00000000-0000-4000-8000-000000000002')).toBe(true);
    await page.screenshot({ path: test.info().outputPath('replacement-account-first-tab.png'), fullPage: true });
});
