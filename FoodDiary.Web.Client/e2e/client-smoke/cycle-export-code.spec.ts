import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const challengeId = fixtureUuid('cycle-export-challenge');
const challenge = { challengeId, expiresInSeconds: 300, resendAfterSeconds: 60 };
const invalidCode = { error: 'CycleExport.InvalidCode', message: 'Invalid or expired confirmation code.' };
const exportPath = '**/api/v1/export/cycle/sensitive';
const scenarios = [
    { width: 1440, email: true, telegram: true, channel: 'telegram' },
    { width: 390, email: false, telegram: true, channel: 'telegram' },
    { width: 320, email: true, telegram: false, channel: 'email' },
];

const badRequest = 400;
async function interceptExportAsync(page: Page): Promise<{ requests: unknown[]; submissions: unknown[] }> {
    const requests: unknown[] = [];
    const submissions: unknown[] = [];
    await page.route(`${exportPath}/code`, async route => {
        requests.push(route.request().postDataJSON());
        await route.fulfill(jsonFixture(contract, 'POST', route.request().url(), challenge));
    });
    await page.route(exportPath, async route => {
        submissions.push(route.request().postDataJSON());
        if (submissions.length === 1) {
            await route.fulfill(jsonFixture(contract, 'POST', route.request().url(), invalidCode, badRequest));
            return;
        }
        await route.fulfill({
            contentType: 'text/csv',
            headers: {
                'Content-Disposition': 'attachment; filename="cycle-test.csv"',
                'Access-Control-Expose-Headers': 'Content-Disposition',
            },
            body: 'RecordType,Date\n',
        });
    });
    return { requests, submissions };
}

for (const { width, email, telegram, channel } of scenarios) {
    test(`private CSV at ${width}px requires an explicit ${channel} code and accepts a corrected code`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(() => {
            localStorage.setItem('fd_language', 'ru');
        });
        const session = await installClientAuthApiAsync(
            page,
            userFixture({
                language: 'ru',
                hasPassword: false,
                hasTelegramIdentity: telegram,
                isEmailConfirmed: email,
                email: email ? 'owner@example.test' : null,
            }),
        );
        session.authenticated = true;
        await page.route('**/api/v1/cycles/privacy', async route =>
            route.fulfill(
                jsonFixture(contract, 'GET', route.request().url(), {
                    id: fixtureUuid('cycle-owner'),
                    nutritionInsightsConsentGranted: false,
                    fertilitySignalsConsentGranted: false,
                }),
            ),
        );

        const { requests, submissions } = await interceptExportAsync(page);
        await page.goto('/privacy-settings?section=cycle');
        const data = page.locator('fd-privacy-cycle-data details');
        await data.locator('summary').click();
        await data
            .getByRole('button', { name: /Скачать CSV/ })
            .nth(1)
            .click();
        const dialog = page.getByRole('dialog');
        const send = dialog.getByRole('button', { name: 'Получить код' });
        await expect(send).toBeVisible();
        await expect(dialog.locator('input[type=password]')).toHaveCount(0);
        if (email && telegram) {
            await dialog.locator('fd-ui-segmented-toggle').getByText('Telegram', { exact: true }).click();
        } else {
            await expect(dialog.locator('fd-ui-segmented-toggle')).toHaveCount(0);
        }
        expect(requests).toHaveLength(0);
        await send.click();
        const code = dialog.locator('input[autocomplete=one-time-code]');
        await expect(code).toBeFocused();
        await expect(code).toBeInViewport({ ratio: 1 });
        await expect(dialog).toContainText('Файл содержит личные данные');
        await expect(dialog).toContainText('Новый код через');
        await expect(dialog).toContainText(channel === 'email' ? 'из письма' : 'из Telegram');
        expect(requests).toEqual([
            { channel, dateFrom: expect.any(String), dateTo: expect.any(String), timeZoneOffsetMinutes: expect.any(Number) },
        ]);
        await page.screenshot({ path: testInfo.outputPath('confirm-code.png') });

        const download = dialog.getByRole('button', { name: 'Скачать личные данные' });
        await code.fill('123456');
        await download.click();
        await expect(dialog).toContainText('Код неверный');
        await code.fill('012345');
        const file = page.waitForEvent('download');
        await download.click();
        const saved = await file;
        expect(saved.suggestedFilename()).toBe('cycle-test.csv');
        await expect(dialog).toHaveCount(0);
        expect(requests).toHaveLength(1);
        expect(submissions).toEqual(
            ['123456', '012345'].map(confirmationCode => ({
                ...(requests[0] as object),
                challengeId,
                confirmationCode,
            })),
        );
    });
}
