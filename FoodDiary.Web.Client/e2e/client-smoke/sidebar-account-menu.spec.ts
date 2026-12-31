import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';

const DESKTOP_WIDTH = 1440;
const MOBILE_WIDTH = 767;
const MOBILE_BOUNDARY = 768;
const FIRST_DESKTOP_WIDTH = 769;
const VIEWPORT_HEIGHT = 900;
const MOBILE_KEYBOARD_WIDTH = 390;
const MOBILE_KEYBOARD_HEIGHT = 844;

test('shows complete account menu labels with collapsed desktop navigation', async ({ page }, testInfo) => {
    await openRussianDesktopAsync(page, { surfaceStyle: 'glass' });
    await expect(page.locator('html')).toHaveAttribute('data-surface-style', 'glass');

    await page.getByRole('button', { name: 'Свернуть навигацию' }).click();
    const trigger = page.getByRole('button', { name: 'Меню пользователя' });
    await trigger.click();
    const menu = page.getByRole('menu', { name: 'Меню пользователя' });
    for (const name of ['Профиль', 'Выход']) {
        const item = menu.getByRole('menuitem', { name, exact: true });
        const label = item.getByText(name, { exact: true });
        await expect(label).toBeVisible();
        const labelFits = await label.evaluate(element => {
            const text = document.createRange();
            text.selectNodeContents(element);
            const textRight = text.getBoundingClientRect().right;
            const itemRight = element.closest('[role="menuitem"]')?.getBoundingClientRect().right ?? 0;
            const menuRight = element.closest('[role="menu"]')?.getBoundingClientRect().right ?? 0;
            return textRight <= Math.min(itemRight, menuRight);
        });
        expect(labelFits, `Account menu label is clipped: ${name}`).toBe(true);
    }
    await menu.screenshot({ path: testInfo.outputPath('collapsed-account-menu.png') });

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
});

test('keeps the desktop header actions visible while the menu scrolls', async ({ page }, testInfo) => {
    await openRussianDesktopAsync(page, { theme: 'ocean' });

    const sidebar = page.locator('fd-sidebar-desktop aside');
    const header = sidebar.locator('fd-ui-sidebar-brand');
    const bell = header.getByRole('button', { name: 'Уведомления' });
    const collapse = header.getByRole('button', { name: 'Свернуть навигацию' });
    const transparent = 'rgba(0, 0, 0, 0)';
    await expect(bell).toHaveCSS('background-color', transparent);
    await expect(collapse).toHaveCSS('background-color', transparent);
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-expanded.png') });
    await bell.hover();
    await expect(bell).not.toHaveCSS('background-color', transparent);
    await collapse.hover();
    await expect(bell).toHaveCSS('background-color', transparent);
    await expect(collapse).not.toHaveCSS('background-color', transparent);
    await collapse.click();
    const expand = header.getByRole('button', { name: 'Развернуть навигацию' });
    await expect(expand).toBeInViewport();
    await sidebar.screenshot({ path: testInfo.outputPath('sidebar-collapsed.png') });

    await page.setViewportSize({ width: FIRST_DESKTOP_WIDTH, height: 500 });
    const profile = sidebar.getByRole('button', { name: 'Меню пользователя' });
    await expect(profile).toBeInViewport({ ratio: 1 });
    await expect(profile).toHaveCSS('width', '44px');
    await expect(profile).toHaveCSS('height', '44px');
    await sidebar.getByRole('link').last().scrollIntoViewIfNeeded();
    await expect(sidebar.getByRole('link').first()).not.toBeInViewport();
    await expect(profile).toBeInViewport({ ratio: 1 });
    await expect(bell).toBeInViewport({ ratio: 1 });
    await expect(expand).toBeInViewport({ ratio: 1 });
});

test('closes the desktop account menu when keyboard focus moves to the page', async ({ page }) => {
    await openSidebarAtWidthAsync(page, DESKTOP_WIDTH);
    const trigger = page.locator('fd-sidebar-desktop .sidebar__user');
    const menu = page.getByRole('menu', { name: 'User menu' });
    const profile = menu.getByRole('menuitem', { name: 'Profile', exact: true });
    const logout = menu.getByRole('menuitem', { name: 'Logout', exact: true });
    const viewport = page.getByRole('region', { name: 'Skip to main content' });

    await trigger.press('Enter');
    await expect(profile).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(logout).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(viewport).toBeFocused();

    await expect.soft(menu).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(viewport).toBeFocused();
});

test('keeps the desktop navigation toggle reachable after notifications and focused in both layouts', async ({ page }) => {
    await openSidebarAtWidthAsync(page, DESKTOP_WIDTH);
    const sidebar = page.locator('fd-sidebar-desktop');
    const notifications = sidebar.getByRole('button', { name: 'Notifications' });
    const collapse = sidebar.getByRole('button', { name: 'Collapse navigation' });
    const expand = sidebar.getByRole('button', { name: 'Expand navigation' });

    await notifications.focus();
    await page.keyboard.press('Tab');
    await expect(collapse).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(expand).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(collapse).toBeFocused();
});

test('restores the remounted mobile User button after cancelling a keyboard logout', async ({ page, baseURL }, testInfo) => {
    if (baseURL === undefined) {
        throw new Error('The keyboard logout test requires a local application origin.');
    }
    const origin = new URL(baseURL).origin;
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const externalRequests: string[] = [];
    page.on('console', message => {
        if (message.type() === 'error') {
            consoleErrors.push(message.text());
        }
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.origin === origin && !/^\/(api|hubs)\//u.test(url.pathname)) {
            await route.continue();
            return;
        }
        externalRequests.push(`${route.request().method()} ${url.origin}${url.pathname}`);
        await route.abort('blockedbyclient');
    });
    let logouts = 0;
    page.on('request', request => {
        if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/v1/auth/logout') {
            logouts++;
        }
    });
    const session = await openSidebarAtWidthAsync(page, MOBILE_KEYBOARD_WIDTH, MOBILE_KEYBOARD_HEIGHT);

    const user = page.locator('fd-sidebar-mobile nav button[data-mobile-sheet="user"]');
    await user.focus();
    await expect(user).toBeFocused();
    await user.press('Enter');
    const sheet = page.locator('.sidebar-mobile__sheet');
    const logout = sheet.locator('button.sidebar-mobile__sheet-logout');
    await expect(logout).toBeVisible();
    await logout.focus();
    await expect(logout).toBeFocused();
    await logout.press('Enter');

    const confirmation = page.locator('fd-ui-confirm-dialog');
    await expect(confirmation.getByText('Log out?', { exact: true })).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(user).toHaveAttribute('aria-expanded', 'false');
    const backgroundIsInert = await user.evaluate(element => element.closest('[inert]') !== null);
    expect(backgroundIsInert).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('mobile-logout-confirmation.png') });

    const cancel = confirmation.getByRole('button', { name: 'Cancel', exact: true });
    await cancel.focus();
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');

    await expect(confirmation).toHaveCount(0);
    await expect(user).toBeVisible();
    const restored = await user.evaluate(element => ({
        activeElement: document.activeElement?.tagName,
        focusOnUser: document.activeElement === element,
        backgroundIsInert: element.closest('[inert]') !== null,
    }));
    await testInfo.attach('mobile-logout-focus', {
        body: JSON.stringify({
            ...restored,
            logouts,
            externalRequests,
            consoleErrors,
            pageErrors,
            unmatchedApi: session.unexpectedRequests,
        }),
        contentType: 'application/json',
    });
    await page.screenshot({ path: testInfo.outputPath('mobile-logout-cancelled.png') });
    expect(logouts).toBe(0);
    expect(restored.backgroundIsInert).toBe(false);
    await expect(page).toHaveURL(/\/dashboard$/u);
    await expect(user).toBeFocused();
    expect(session.unexpectedRequests).toEqual([]);
    expect(externalRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
});

test.describe('sidebar viewport transitions', () => {
    test('dismisses the desktop account menu at the mobile breakpoint', async ({ page }) => {
        await openSidebarAtWidthAsync(page, DESKTOP_WIDTH);
        const trigger = page.locator('fd-sidebar-desktop .sidebar__user');
        const menu = page.locator('fd-sidebar-desktop [role="menu"]');
        await trigger.click();
        await expect(menu).toBeVisible();

        await page.setViewportSize({ width: MOBILE_BOUNDARY, height: VIEWPORT_HEIGHT });
        await expect(page.locator('fd-sidebar-mobile nav')).toBeVisible();
        await expect(menu).toHaveCount(0);

        await page.setViewportSize({ width: DESKTOP_WIDTH, height: VIEWPORT_HEIGHT });
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    });

    test('keeps an open mobile sheet at the last mobile width and dismisses it on desktop', async ({ page }) => {
        await openSidebarAtWidthAsync(page, MOBILE_WIDTH);
        const food = page.locator('button[data-mobile-sheet="food"]');
        const sheet = page.locator('.sidebar-mobile__sheet');
        await food.click();
        await expect(sheet).toBeVisible();

        await page.setViewportSize({ width: MOBILE_BOUNDARY, height: VIEWPORT_HEIGHT });
        await page.evaluate(async () => {
            await new Promise<void>(resolve => {
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        resolve();
                    });
                });
            });
        });
        await expect(food).toHaveAttribute('aria-expanded', 'true');
        await expect(sheet).toBeVisible();

        await page.setViewportSize({ width: FIRST_DESKTOP_WIDTH, height: VIEWPORT_HEIGHT });
        await expect(sheet).toHaveCount(0);
        await expect(page.locator('fd-sidebar-desktop .sidebar__user')).toBeVisible();
    });
});

async function openRussianDesktopAsync(page: Page, appearance: Parameters<typeof userFixture>[0]): Promise<void> {
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    await openSidebarAtWidthAsync(page, DESKTOP_WIDTH, VIEWPORT_HEIGHT, userFixture({ ...appearance, language: 'ru' }));
}

async function openSidebarAtWidthAsync(
    page: Page,
    width: number,
    height = VIEWPORT_HEIGHT,
    user = userFixture(),
): ReturnType<typeof installClientAuthApiAsync> {
    await page.setViewportSize({ width, height });
    const session = await installClientAuthApiAsync(page, user);
    session.authenticated = true;
    await page.goto('/dashboard');
    await expect(page.locator('fd-dashboard')).toBeVisible();
    return session;
}
