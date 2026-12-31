import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const narrow = { width: 320, height: 680 };
const phone = 390;
const iconLimit = 385;
const touchSize = 44;
const settingsLayouts = [
    { width: phone, rows: 2 },
    { width: 820, rows: 1 },
    { width: 1440, rows: 1 },
];
const assistant = {
    enabled: true,
    diaryEnabled: true,
    memoryEnabled: true,
    initiativesEnabled: true,
    actionsEnabled: true,
    canChat: true,
    revision: 1,
    settings: {
        revision: 1,
        accepted: true,
        diaryDays: 7,
        includeGoals: true,
        memoryEnabled: true,
        initiativeMode: 'off',
        language: 'ru',
    },
    remaining: 18,
    dailyRemaining: 4,
    resetsAtUtc: '2026-12-28T00:00:00Z',
    messages: [],
    memories: [],
    experiment: { text: 'Брать домашний обед на работу.', dueDate: '2026-12-29', feedback: null },
    initiative: null,
};

async function checkSendRowAsync(page: Page): Promise<void> {
    const tools = page.locator('fd-assistant-composer .tools');
    const send = tools.getByRole('button', { name: 'Отправить', exact: true });
    const diary = tools.locator('fd-ui-select button');
    await diary.click();
    await page.getByText('Последние 28 дней', { exact: true }).click();
    const value = diary.locator('.fd-ui-select__value');
    await expect(value).toHaveText('Последние 28 дней');
    for (const width of [narrow.width, iconLimit, iconLimit + 1, phone]) {
        await page.setViewportSize({ width, height: narrow.height });
        const button = await send.boundingBox();
        const field = await diary.boundingBox();
        if (button === null || field === null) {
            throw new Error(`Missing assistant controls at ${width}px`);
        }
        expect(button.x).toBeGreaterThanOrEqual(field.x + field.width);
        expect(button.x + button.width).toBeLessThanOrEqual(width);
        expect(Math.abs(button.y + button.height / 2 - field.y - field.height / 2)).toBeLessThan(1);
        expect(button.height).toBeGreaterThanOrEqual(touchSize);
        if (width <= iconLimit) {
            expect(button.width).toBe(touchSize);
            await expect(send.getByText('Отправить', { exact: true })).toBeHidden();
        } else {
            expect(button.width).toBeGreaterThan(touchSize);
            await expect(send.getByText('Отправить', { exact: true })).toBeVisible();
        }
        expect(await value.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    }
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: narrow });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Nutrition assistant layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
            await page.route('**/api/v1/features', async route => {
                await route.fulfill(jsonFixture(api, 'GET', route.request().url(), { enabledFeatures: ['nutrition-assistant'] }));
            });
            await page.route('**/api/v1/nutrition-assistant', async route => {
                await route.fulfill(jsonFixture(api, 'GET', route.request().url(), assistant));
            });
            await page.goto('/nutrition-assistant', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(page.locator('fd-assistant-chat .welcome')).toBeVisible();
            await page.evaluate(async () => document.fonts.ready);
        });

        test('the empty chat starts in full view and typing grows the compact composer', async ({ page }) => {
            const log = page.locator('fd-assistant-chat [role="log"]');
            await expect(log.locator('.welcome')).toBeInViewport({ ratio: 0.99 });
            expect(await log.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
            const question = page.getByRole('textbox', { name: 'Ваш вопрос' });
            const { initial, lineHeight } = await question.evaluate(element => ({
                initial: element.clientHeight,
                lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
            }));
            expect(Math.round(initial / lineHeight)).toBe(2);
            await question.fill('Завтрак\nОбед\nУжин\nПерекус');
            await expect.poll(async () => question.evaluate(element => element.clientHeight)).toBeGreaterThan(initial);
            await question.clear();
            await expect.poll(async () => question.evaluate(element => element.clientHeight)).toBe(initial);
            await checkSendRowAsync(page);
        });

        test('experiment fits a small phone and settings share a row on wider screens', async ({ page }) => {
            await page.getByRole('button', { name: 'Как идёт эксперимент?' }).click();
            const experiment = page.locator('fd-assistant-experiment');
            await expect(experiment.getByRole('textbox')).toBeVisible();
            const clipped = await experiment
                .locator('label, fd-ui-button')
                .evaluateAll(elements =>
                    elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.textContent),
                );
            expect(clipped).toEqual([]);
            await page.locator('fd-page-header').getByRole('button', { name: 'Настройки', exact: true }).click();
            const fields = page.locator('fd-assistant-settings .options fd-ui-select');
            await expect(fields).toHaveCount(2);
            const frequency = fields.first().locator('.fd-ui-select__value');
            await expect(frequency).toHaveText('Только по моему запросу');
            for (const { width, rows } of settingsLayouts) {
                await page.setViewportSize({ width, height: 900 });
                const positions = await fields.evaluateAll(elements =>
                    elements.map(element => Math.round(element.getBoundingClientRect().top)),
                );
                expect(new Set(positions).size, `Settings at ${width}px`).toBe(rows);
                expect(await frequency.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
                const overflow = await page.locator('.assistant').evaluate(element => element.scrollWidth - element.clientWidth);
                expect(overflow).toBeLessThanOrEqual(1);
            }
        });
    });
}
