import { expect, type Locator, type Page, test } from '@playwright/test';

import { consentingPrivacyFixture, userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createBillingOverview } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const timestamp = '2026-11-05T12:00:00Z';
const query = 'Боул с лососем, киноа, авокадо, огурцом, эдамаме и помидорами черри';
const portions = [
    { nameLocal: 'Лосось на гриле', nameEn: 'Salmon', amount: 120, calories: 248, centerX: 0.31, centerY: 0.43 },
    { nameLocal: 'Киноа', nameEn: 'Quinoa', amount: 100, calories: 120, centerX: 0.5, centerY: 0.54 },
    { nameLocal: 'Авокадо', nameEn: 'Avocado', amount: 50, calories: 80, centerX: 0.68, centerY: 0.26 },
    { nameLocal: 'Бобы эдамаме', nameEn: 'Edamame', amount: 40, calories: 49, centerX: 0.24, centerY: 0.65 },
    { nameLocal: 'Огурец', nameEn: 'Cucumber', amount: 50, calories: 8, centerX: 0.79, centerY: 0.61 },
    { nameLocal: 'Помидоры черри', nameEn: 'Cherry tomatoes', amount: 40, calories: 7, centerX: 0.84, centerY: 0.42 },
] as const;
const vision = {
    items: portions.map(({ nameLocal, nameEn, amount, centerX, centerY }) => ({
        nameLocal,
        nameEn,
        amount,
        unit: 'g',
        confidence: 1,
        centerX,
        centerY,
        locationConfidence: 1,
    })),
};
const nutrients = { protein: 0, fat: 0, carbs: 0, fiber: 0, alcohol: 0 };
const nutrition = {
    ...nutrients,
    calories: portions.reduce((sum, { calories }) => sum + calories, 0),
    items: portions.map(({ nameLocal: name, amount, calories }) => ({ name, amount, calories, unit: 'g', ...nutrients })),
};
const desktop = 1440;
const phone = 390;
const narrow = 320;
const viewports = [
    { width: narrow, height: 680 },
    { width: phone, height: 844 },
    { width: 820, height: 1180 },
    { width: desktop, height: 960 },
];

async function openDashboardAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    const user = userFixture({ language: 'ru', uiStyle, aiConsentAcceptedAt: timestamp, dashboardLayout: { setupHintDismissed: true } });
    await installClientAuthApiAsync(page, user);
    const session = { sessionId: fixtureUuid('food-session'), roles: ['User', 'Premium'], user };
    await page.route('**/api/v1/auth/session', async route => route.fulfill(jsonFixture(api, 'POST', route.request().url(), session)));
    await page.route('**/api/v1/billing/overview', async route =>
        route.fulfill(jsonFixture(api, 'GET', route.request().url(), { ...createBillingOverview(), isPremium: true })),
    );
    await page.route('**/api/v1/users/privacy', async route =>
        route.fulfill(jsonFixture(api, 'GET', route.request().url(), { ...consentingPrivacyFixture(), aiAcceptedAtUtc: timestamp })),
    );
    await page.route('**/api/v1/ai/food/text', async route => route.fulfill(jsonFixture(api, 'POST', route.request().url(), vision)));
    await page.route('**/api/v1/ai/food/nutrition', async route =>
        route.fulfill(jsonFixture(api, 'POST', route.request().url(), nutrition)),
    );
    await page.route('**/api/v1/ai/food/recognitions**', async route => {
        const url = new URL(route.request().url());
        const job = {
            id: fixtureUuid('food-job'),
            imageAssetId: fixtureUuid('food-image'),
            imageUrl: new URL('/assets/images/stubs/products/salmon-bowl-photo.webp', page.url()).href,
            additionalImages: [],
            isProductLabel: false,
            status: 'Succeeded',
            createdOnUtc: timestamp,
            updatedOnUtc: timestamp,
            vision,
            nutrition,
        };
        const history = { data: [job], page: 1, limit: Number(url.searchParams.get('limit')), totalItems: 1, totalPages: 1 };
        await route.fulfill(jsonFixture(api, 'GET', url.href, url.pathname.endsWith('/page') ? history : job));
    });
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
    await expect(page.locator('fd-dashboard-quick-add').getByRole('textbox')).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
}

async function checkResultAsync(result: Locator, sideBySide: boolean): Promise<void> {
    await expect(result.locator('.ai-photo-result__products-count')).toContainText(String(portions.length));
    await expect(result.locator('.ai-photo-result__products-calories')).toContainText(String(nutrition.calories));
    await expect(result.locator('.ai-photo-result__item-name')).toHaveText(portions.map(item => item.nameLocal));
    const media = await result.locator('.ai-photo-result__media').boundingBox();
    const list = await result.locator('.ai-photo-result__products').boundingBox();
    if (media === null || list === null) {
        throw new Error('Missing recognition preview or product list');
    }
    if (sideBySide) {
        expect(list.x).toBeGreaterThanOrEqual(media.x + media.width - 1);
    } else {
        expect(list.y).toBeGreaterThanOrEqual(media.y + media.height - 1);
    }
    const regions = result.locator('.ai-photo-result__workspace, .ai-photo-result__actions, .ai-photo-result__products');
    expect(await regions.evaluateAll(elements => elements.map(el => el.scrollWidth - el.clientWidth))).toEqual([0, 0, 0]);
}

async function checkDetailsAsync(result: Locator, width: number): Promise<void> {
    const toggle = result.locator('.ai-photo-result__details-toggle button');
    await toggle.click();
    const details = result.locator('.ai-photo-result__details-inner');
    const comment = details.locator('textarea');
    await comment.fill('Обед после прогулки');
    const compactHeight = await comment.evaluate(el => getComputedStyle(el).getPropertyValue('--fd-size-control-xxl').trim());
    await expect(comment).toHaveCSS('height', compactHeight);
    const placement = await details.evaluate(el => {
        const date = el.querySelector('fd-ui-date-input label')?.getBoundingClientRect();
        const time = el.querySelector('fd-ui-time-input label')?.getBoundingClientRect();
        if (date === undefined || time === undefined) {
            throw new Error('Missing meal date or time label');
        }
        return {
            clipped: date.top < el.getBoundingClientRect().top - 1,
            aligned: Math.abs(date.top - time.top) <= 1 && date.right < time.left,
        };
    });
    expect(placement.clipped).toBe(false);
    if (width >= phone) {
        expect(placement.aligned).toBe(true);
    }
    const groups = details.getByRole('radiogroup');
    await expect(groups).toHaveCount(2);
    const columns = await groups.evaluateAll(items => new Set(items.map(el => el.getBoundingClientRect().left)).size);
    expect(columns).toBe(width <= phone ? 1 : 2);
    const hunger = groups.first().getByRole('radio').first();
    await hunger.click();
    await toggle.click();
    await expect(details).toHaveJSProperty('clientHeight', 0);
    await toggle.click();
    await expect(comment).toHaveValue('Обед после прогулки');
    await expect(hunger).toBeChecked();
    await toggle.click();
}

async function checkEditorAsync(result: Locator, width: number): Promise<void> {
    await result.getByRole('button', { name: 'Редактировать', exact: true }).click();
    const rows = result.locator('.ai-photo-result__edit-row');
    await expect(rows).toHaveCount(portions.length);
    const amount = rows.first().getByRole('spinbutton');
    await expect(amount).toHaveValue('120');
    expect(await amount.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await rows.evaluateAll(items => items.every(row => row.scrollWidth <= row.clientWidth + 1))).toBe(true);
    if (width <= phone) {
        const name = await rows.first().getByRole('textbox').boundingBox();
        const quantity = await amount.boundingBox();
        const unit = await rows.first().getByRole('combobox').boundingBox();
        if (name === null || quantity === null || unit === null) {
            throw new Error('Missing product editor fields');
        }
        expect(quantity.y).toBeGreaterThanOrEqual(name.y + name.height);
        expect(unit.y).toBeCloseTo(quantity.y);
        expect(unit.x).toBeGreaterThanOrEqual(quantity.x + quantity.width);
    }
}

for (const style of ['modern', 'classic'] as const) {
    for (const viewport of viewports) {
        test.describe(`Meal recognition in ${style} at ${viewport.width}px`, () => {
            test.use({ viewport, hasTouch: viewport.width < desktop, locale: 'ru', serviceWorkers: 'block' });

            test('keeps text, annotated photo, meal details and editable portions readable', async ({ page }) => {
                await openDashboardAsync(page, style);
                const bar = page.locator('fd-dashboard-quick-add');
                const input = bar.getByRole('textbox');
                await input.fill(query);
                await input.press('Enter');
                const result = page.locator('fd-ai-photo-result');
                await checkResultAsync(result, false);
                const preview = result.locator('.ai-photo-result__text-preview-value');
                await expect(preview).toHaveText(query);
                expect(await preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
                const rows = result.locator('.ai-photo-result__table-row');
                const columns = await rows.evaluateAll(items => new Set(items.map(el => el.getBoundingClientRect().left)).size);
                expect(columns).toBe(viewport.width === desktop ? 2 : 1);
                await result.locator('.ai-photo-result__dismiss button').click();
                await expect(result).toHaveCount(0);

                await bar.locator('.ai-input-bar__history button').click();
                await page.locator('.history-list__open').click();
                await checkResultAsync(result, viewport.width > phone);
                await expect(result.locator('.ai-photo-result__submit-action button')).toBeInViewport({ ratio: 1 });
                if (viewport.width === phone) {
                    await expect(rows.last()).toBeInViewport({ ratio: 1 });
                }
                const toggle = result.locator('.ai-photo-result__header .ai-photo-result__annotation-toggle');
                const labels = result.locator('.ai-photo-result__annotation-card:visible');
                await expect(labels).toHaveCount(portions.length);
                const firstLabelTop = await labels.evaluateAll(items => Math.min(...items.map(el => el.getBoundingClientRect().top)));
                expect(await toggle.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(firstLabelTop);
                await toggle.click();
                await expect(labels).toHaveCount(0);
                await toggle.click();
                await expect(labels).toHaveCount(portions.length);
                await checkDetailsAsync(result, viewport.width);
                await checkEditorAsync(result, viewport.width);
            });
        });
    }
}
