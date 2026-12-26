import { expect, type Locator, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const owner = {
    id: fixtureUuid('cycle-privacy-check'),
    nutritionInsightsConsentGranted: false,
    fertilitySignalsConsentGranted: true,
};
const desktopWidth = 1440;
const mobileWidth = 390;
const compactWidth = 320;
const widths = [desktopWidth, mobileWidth, compactWidth];

async function expectCenteredSummaryAsync(summary: Locator): Promise<void> {
    const offsets = await summary.evaluate(row => {
        const bounds = row.getBoundingClientRect();
        return Array.from(row.children, child => {
            const box = child.getBoundingClientRect();
            return (box.top + box.bottom - bounds.top - bounds.bottom) / 2;
        });
    });
    for (const offset of offsets) {
        expect(Math.abs(offset)).toBeLessThan(1);
    }
}

for (const width of widths) {
    test(`cycle privacy at ${width}px keeps optional consents, downloads and erasure independent`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.addInitScript(() => {
            localStorage.setItem('fd_language', 'ru');
        });
        const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', theme: 'ocean' }));
        session.authenticated = true;
        await page.route('**/api/v1/cycles/privacy', async route =>
            route.fulfill(jsonFixture(contract, 'GET', route.request().url(), owner)),
        );
        await page.goto('/privacy-settings?section=cycle');
        const consent = page.locator('details[data-consent="cycle"]');
        const data = page.locator('fd-privacy-cycle-data details');
        await expect(consent).toHaveJSProperty('open', true);
        await expect(data).toHaveJSProperty('open', false);
        const dialog = page.getByRole('dialog');
        const cancel = dialog.getByRole('button', { name: 'Отмена', exact: true });
        await consent.locator('fd-ui-switch').last().click();
        await expect(dialog).toContainText('без возможности восстановления');
        await cancel.click();
        await expect(dialog).toHaveCount(0);
        const summary = data.locator('summary');
        await summary.hover();
        await expectCenteredSummaryAsync(summary);
        await summary.screenshot({ path: testInfo.outputPath('cycle-data-hover.png') });
        await summary.click();
        await expect(data).toHaveJSProperty('open', true);
        await expectCenteredSummaryAsync(summary);
        await expect(page.locator('body')).toHaveJSProperty('scrollWidth', width);
        await page.screenshot({ fullPage: true, path: testInfo.outputPath('cycle-privacy.png') });
        await data.getByRole('button', { name: /Скачать CSV.*Выгрузка за период/u }).click();
        await expect(dialog.locator('fd-ui-date-input')).toHaveCount(2);
        await cancel.click();
        await expect(dialog).toHaveCount(0);
        await data.getByRole('button', { name: 'Удалить данные цикла' }).click();
        await expect(dialog).toContainText('Удалить все данные цикла?');
        await cancel.click();
        await expect(consent).toBeVisible();
        expect(session.unexpectedRequests).toEqual([]);
    });
}
