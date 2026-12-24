import { expect, type Page, test } from '@playwright/test';

import type { ActiveSessionHttpResponse } from '../../src/app/shared/api/sdk/generated/model/active-session-http-response';
import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const adminId = '00000000-0000-4000-8000-000000000003';
const started = '2026-11-15T07:09:49Z';
const active = '2026-12-20T04:20:38Z';
const device = {
    browser: 'Chrome',
    operatingSystem: 'Android',
    deviceType: 'Mobile',
    createdAtUtc: started,
    lastActiveAtUtc: active,
    authProvider: 'google',
};
const sessions: ActiveSessionHttpResponse[] = [
    { ...device, id: '00000000-0000-4000-8000-000000000002', isCurrent: true, sessionKind: 'browser' },
    { ...device, id: adminId, isCurrent: false, sessionKind: 'admin' },
    { ...device, id: '00000000-0000-4000-8000-000000000004', isCurrent: false, sessionKind: 'telegram-mini-app', authProvider: 'telegram' },
    {
        ...device,
        id: '00000000-0000-4000-8000-000000000005',
        isCurrent: false,
        sessionKind: 'browser',
        browser: 'Opera',
        operatingSystem: 'Windows',
        deviceType: 'Desktop',
    },
];

async function installSessionRoutesAsync(page: Page): Promise<string[]> {
    await page.route('**/api/v1/auth/sessions?*', async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), sessions));
    });
    const deletions: string[] = [];
    await page.route('**/api/v1/auth/sessions/*', async route => {
        expect(route.request().method()).toBe('DELETE');
        deletions.push(new URL(route.request().url()).pathname);
        await route.fulfill({ status: 204 });
    });
    return deletions;
}

for (const language of ['ru', 'en'] as const) {
    const ru = language === 'ru';
    const mobile = ru ? 'Мобильное устройство' : 'Mobile device';
    const computer = ru ? 'Компьютер' : 'Computer';
    const deviceDescription = ru ? /Мобильное устройство/u : /Mobile device/u;
    const deviceSummary = (count: number): string => (ru ? `Chrome · Android и ещё ${count}` : `Chrome · Android and ${count} more`);
    const adminLabel = ru ? /Панель администратора/u : /Admin panel/u;
    test(`distinguishes identical browser labels and ends only the selected session (${language})`, async ({ page }, testInfo) => {
        await page.setViewportSize(ru ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
        await page.addInitScript(locale => {
            localStorage.setItem('fd_language', locale);
        }, language);
        const state = await installClientAuthApiAsync(page, userFixture({ language }));
        state.authenticated = true;
        await page.route('**/api/v1/{weight,waist}-entries/latest*', async route => {
            await route.fulfill({ status: 204 });
        });
        await page.route('**/api/v1/auth/passkeys', async route => {
            await route.fulfill({ json: [] });
        });
        const deletions = await installSessionRoutesAsync(page);

        await page.goto('/profile');
        const security = page.locator('details[data-profile-settings="security"]');
        const securitySummary = security.locator(':scope > summary');
        await expect(securitySummary).toContainText(ru ? 'Безопасность и вход' : 'Security and sign-in');
        await expect(security).toHaveJSProperty('open', false);
        await securitySummary.click();
        await expect(security).toHaveJSProperty('open', true);
        const panel = security.locator('.user-manage__sessions');
        const summary = security.locator('fd-user-manage-active-sessions fd-user-manage-security-link button');
        await expect(summary).toContainText(ru ? 'Активные сессии' : 'Active sessions');
        await expect(summary).toContainText(deviceSummary(sessions.length - 1));
        await expect(panel).toHaveCount(0);
        await summary.click();
        await expect(panel).toBeVisible();
        const rows = panel.locator('.user-manage__session');
        await expect(rows).toHaveCount(sessions.length);
        const heading = rows.first().locator('summary');
        await expect(heading.getByRole('img', { name: mobile })).toBeVisible();
        await expect(heading).toContainText('Chrome · Android');
        await expect(rows.first()).not.toContainText(mobile);
        await expect(panel.locator('summary').filter({ hasText: 'Opera · Windows' }).getByRole('img', { name: computer })).toBeVisible();
        await expect(rows.first().locator('button')).toHaveCount(0);
        await expect(rows.first().locator('time').first()).toBeHidden();
        await heading.click();
        await expect(rows.first().getByText(ru ? 'Сайт или приложение' : 'Website or app')).toBeVisible();
        await expect(rows.first().locator('time').first()).toBeVisible();
        await expect(rows.first().locator('time').first()).toHaveAttribute('datetime', started);
        await expect(rows.first().locator('time').last()).toHaveAttribute('datetime', active);
        await expect(rows.first()).toContainText(ru ? 'Последняя активность' : 'Last active');
        const miniApp = rows.filter({ hasText: ru ? 'Мини-приложение Telegram' : 'Telegram Mini App' });
        const admin = rows.filter({ hasText: adminLabel });
        await expect(miniApp).toBeVisible();
        await expect(admin).toBeVisible();
        await expect(admin.locator('button')).toHaveAccessibleDescription(deviceDescription);
        await expect(panel.locator('time')).toHaveCount(sessions.length * 2);
        expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        await rows.first().screenshot({ path: testInfo.outputPath('current-session.png') });
        if (!ru) {
            await panel.screenshot({ path: testInfo.outputPath('sessions.png') });
        }

        await admin.locator('button').click();
        const confirm = panel.getByTestId('session-confirm').getByRole('button');
        await expect(confirm).toBeVisible();
        await expect(confirm).toHaveAccessibleDescription(adminLabel);
        await expect(panel.locator('#session-confirm-hint time')).toHaveAttribute('datetime', active);
        await expect(miniApp.locator('button')).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(admin.locator('button')).toBeFocused();
        await expect(miniApp.locator('button')).toBeEnabled();
        await admin.locator('button').click();
        expect(deletions).toEqual([]);
        await confirm.click();
        await expect(admin).toHaveCount(0);
        await expect(miniApp).toBeVisible();
        await expect(rows).toHaveCount(sessions.length - 1);
        expect(deletions).toEqual([`/api/v1/auth/sessions/${adminId}`]);
        await security.getByTestId('security-back').getByRole('button').click();
        await expect(summary).toContainText(deviceSummary(2));
        expect(state.unexpectedRequests).toEqual([]);
    });
}
