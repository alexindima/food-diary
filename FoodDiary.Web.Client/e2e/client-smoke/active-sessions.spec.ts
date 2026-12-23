import { expect, test } from '@playwright/test';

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

for (const language of ['ru', 'en'] as const) {
    const ru = language === 'ru';
    const mobile = ru ? 'Мобильное устройство' : 'Mobile device';
    const computer = ru ? 'Компьютер' : 'Computer';
    const deviceDescription = ru ? /Мобильное устройство/u : /Mobile device/u;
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
        await page.route('**/api/v1/auth/sessions?*', async route => {
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), sessions));
        });
        const deletions: string[] = [];
        await page.route('**/api/v1/auth/sessions/*', async route => {
            expect(route.request().method()).toBe('DELETE');
            deletions.push(new URL(route.request().url()).pathname);
            await route.fulfill({ status: 204 });
        });

        await page.goto('/profile');
        const security = page.locator('details[data-profile-settings="security"]');
        const securitySummary = security.locator(':scope > summary');
        await expect(securitySummary).toContainText(ru ? 'Безопасность и вход' : 'Security and sign-in');
        await expect(security).toHaveJSProperty('open', false);
        await securitySummary.click();
        await expect(security).toHaveJSProperty('open', true);
        const panel = security.locator('details.user-manage__sessions');
        const summary = panel.locator('summary');
        await expect(summary).toContainText(ru ? 'Активные сессии' : 'Active sessions');
        await expect(panel).toHaveJSProperty('open', false);
        await summary.click();
        await expect(panel).toHaveJSProperty('open', true);
        const rows = panel.locator('.user-manage__session');
        await expect(rows).toHaveCount(sessions.length);
        const heading = rows.first().locator('.user-manage__method-heading');
        await expect(heading.getByRole('img', { name: mobile })).toBeVisible();
        await expect(heading).toContainText('Chrome · Android');
        await expect(rows.first()).not.toContainText(mobile);
        await expect(
            panel.locator('.user-manage__method-heading').filter({ hasText: 'Opera · Windows' }).getByRole('img', { name: computer }),
        ).toBeVisible();
        await expect(rows.first()).toContainText(ru ? 'Сайт или приложение' : 'Website or app');
        await expect(rows.first().getByRole('button')).toHaveCount(0);
        await expect(rows.first().locator('time').first()).toHaveAttribute('datetime', started);
        await expect(rows.first().locator('time').last()).toHaveAttribute('datetime', active);
        await expect(rows.first()).toContainText(ru ? 'Последняя активность' : 'Last active');
        const miniApp = rows.filter({ hasText: ru ? 'Мини-приложение Telegram' : 'Telegram Mini App' });
        const admin = rows.filter({ hasText: ru ? 'Панель администратора' : 'Admin panel' });
        await expect(miniApp).toBeVisible();
        await expect(admin).toBeVisible();
        await expect(admin.getByRole('button')).toHaveAccessibleDescription(deviceDescription);
        await expect(panel.locator('time')).toHaveCount(sessions.length * 2);
        expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        await rows.first().screenshot({ path: testInfo.outputPath('current-session.png') });
        if (!ru) {
            await panel.screenshot({ path: testInfo.outputPath('sessions.png') });
        }

        await admin.getByRole('button').click();
        await expect(admin).toHaveCount(0);
        await expect(miniApp).toBeVisible();
        await expect(rows).toHaveCount(sessions.length - 1);
        expect(deletions).toEqual([`/api/v1/auth/sessions/${adminId}`]);
        expect(state.unexpectedRequests).toEqual([]);
    });
}
