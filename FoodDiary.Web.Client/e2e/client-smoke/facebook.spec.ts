import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync, installVerificationHubAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const endpoint = '**/api/v1/auth/facebook';
const state = 'synthetic-facebook-state';
const code = 'synthetic-facebook-code';
const mobileLogin = '/mobile/login';
const securitySettings = '/profile?section=security';

function trackFacebookRequests(page: Page): string[] {
    const paths: string[] = [];
    page.on('request', request => {
        const { pathname } = new URL(request.url());
        if (pathname.startsWith('/api/v1/auth/facebook')) {
            paths.push(pathname);
        }
    });
    return paths;
}

async function installFacebookAsync(page: Page, link = false, cancel = false): Promise<void> {
    await page.route(`${endpoint}/configuration`, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { enabled: true })),
    );
    await page.route(`${endpoint}/start`, async route => {
        expect(route.request().postDataJSON()).toEqual({ link });
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                authorizationUrl: `https://www.facebook.com/v27.0/dialog/oauth?state=${state}`,
            }),
        );
    });
    await page.route('https://www.facebook.com/**', async route => {
        const redirected = new URL(route.request().url());
        expect(redirected.searchParams.get('state')).toBe(state);
        const callback = new URL('/auth/facebook/callback', page.url());
        callback.searchParams.set('state', state);
        callback.searchParams.set(cancel ? 'error' : 'code', cancel ? 'access_denied' : code);
        await route.fulfill({ status: 302, headers: { location: callback.href } });
    });
}

test('Facebook is available on both tabs of the public auth dialog when enabled', async ({ page }, testInfo) => {
    const errors: Error[] = [];
    page.on('pageerror', error => errors.push(error));
    await installClientAuthApiAsync(page);
    await installFacebookAsync(page);
    await page.goto('/?auth=login');
    await expect(page.locator('fd-auth-dialog fd-auth')).toBeVisible();
    const button = page.getByTestId('facebook-login');
    await expect(button).toBeVisible();
    await expect(button.locator('button')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('facebook-desktop.png'), animations: 'disabled' });
    await page.getByRole('tab', { name: 'Register' }).click();
    await expect(page.getByRole('tab', { name: 'Register' })).toHaveAttribute('aria-selected', 'true');
    await expect(button).toBeVisible();
    expect(errors).toEqual([]);
});

test('Facebook stays hidden when disabled and registration keeps working', async ({ page }) => {
    await installClientAuthApiAsync(page);
    const config = page.waitForResponse(response => response.url().endsWith('/auth/facebook/configuration'));
    await page.goto(mobileLogin);
    await config;
    await expect(page.getByTestId('facebook-login')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Register' }).click();
    await expect(page.getByRole('button', { name: 'Register' })).toBeVisible();
    await expect(page.getByTestId('facebook-login')).toHaveCount(0);
});

test('Facebook sign-in consumes a callback once and reloads the existing diary', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    await installFacebookAsync(page);
    let exchanges = 0;
    await page.route(endpoint, async route => {
        exchanges++;
        expect(route.request().postDataJSON()).toEqual({ state, code, rememberMe: true });
        session.authenticated = true;
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['User'],
                user: session.user,
            }),
        );
    });
    await page.goto(mobileLogin);
    await page.getByTestId('facebook-login').locator('button').click();
    await expect(page).toHaveURL(/\/dashboard$/u);
    await expect(page.locator('fd-dashboard')).toBeVisible();
    await page.reload();
    await expect(page.locator('fd-dashboard')).toBeVisible();
    expect(exchanges).toBe(1);
    expect(session.unexpectedRequests).toEqual([]);
});

test('Facebook registration in standalone PWA mode remembers the session and requests email confirmation', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'standalone', { value: true });
    });
    const session = await installClientAuthApiAsync(page, userFixture({ isEmailConfirmed: false }));
    await installFacebookAsync(page);
    await installVerificationHubAsync(page);
    await page.route('**/api/v1/auth/verify-email/resend', async route => route.fulfill({ status: 204 }));
    await page.route(endpoint, async route => {
        expect(route.request().postDataJSON()).toEqual({ state, code, rememberMe: true });
        session.authenticated = true;
        await route.fulfill(
            jsonFixture(contract, 'POST', route.request().url(), {
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: ['User'],
                user: session.user,
            }),
        );
    });
    await page.goto(mobileLogin);
    await page.getByRole('tab', { name: 'Register' }).click();
    await page.getByTestId('facebook-login').locator('button').click();
    await expect(page.locator('fd-email-verification-pending')).toBeVisible();
    expect(session.unexpectedRequests).toEqual([]);
});

test('Facebook cancellation on mobile returns to a clean Russian login without creating an account', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru' }));
    await installFacebookAsync(page, false, true);
    const requests = trackFacebookRequests(page);
    await page.goto(mobileLogin);
    const button = page.getByTestId('facebook-login').locator('button');
    await expect(button).toHaveAccessibleName('Продолжить через Facebook');
    await page.screenshot({ path: testInfo.outputPath('facebook-mobile-ru.png'), animations: 'disabled' });
    await button.focus();
    await expect(button).toBeFocused();
    await button.press('Enter');
    await expect(page).toHaveURL(/\/auth\/facebook\/callback$/u);
    await expect(page.locator('fd-facebook-callback [role="alert"]')).toContainText('Вы отменили запрос в Facebook');
    await page.getByRole('button', { name: 'Вернуться ко входу' }).click();
    await expect(page).toHaveURL(url => url.search === '?auth=login');
    await expect(button).toBeVisible();
    await button.click();
    await expect(page.locator('fd-facebook-callback [role="alert"]')).toContainText('Вы отменили запрос в Facebook');
    expect(requests.filter(path => path.endsWith('/start'))).toHaveLength(2);
    expect(requests).not.toContain('/api/v1/auth/facebook');
    expect(session.authenticated).toBe(false);
    expect(session.unexpectedRequests).toEqual([]);
});

test('Facebook link returns to the existing security settings and preserves the active account', async ({ page }) => {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    await page.route('**/api/v1/{weight,waist}-entries/latest', async route => route.fulfill({ status: 204 }));
    await page.route('**/api/v1/auth/passkeys', async route => route.fulfill({ json: [] }));
    await page.route('**/api/v1/auth/sessions?*', async route => route.fulfill({ json: [] }));
    const status = page.waitForResponse(response => response.url().endsWith('/auth/facebook/status'));
    await page.goto(securitySettings);
    await status;
    await expect(page.locator('fd-user-manage-facebook')).toBeAttached();
    await expect(page.getByTestId('facebook-link')).toHaveCount(0);

    await installFacebookAsync(page, true);
    let linked = false;
    await page.route(`${endpoint}/status`, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { enabled: true, linked })),
    );
    await page.route(`${endpoint}/link`, async route => {
        expect(route.request().postDataJSON()).toEqual({ state, code });
        linked = true;
        await route.fulfill(jsonFixture(contract, 'POST', route.request().url(), session.user));
    });
    await page.reload();
    await page.getByTestId('facebook-link').locator('button').click();
    await expect(page.getByText('Facebook', { exact: true })).toBeVisible();
    await expect(page.getByTestId('facebook-link')).toHaveCount(0);
    await expect(page).toHaveURL(securitySettings);
    expect(linked).toBe(true);
    expect(session.unexpectedRequests).toEqual([]);
});
