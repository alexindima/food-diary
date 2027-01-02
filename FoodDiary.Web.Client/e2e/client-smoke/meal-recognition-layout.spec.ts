import { expect, type Locator, type Page, test } from '@playwright/test';

import { consentingPrivacyFixture, userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createBillingOverview } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const timestamp = '2026-11-05T12:00:00Z';
const query = 'Боул с лососем, киноа, авокадо, огурцом, эдамаме и помидорами черри';
const explanation = 'В боуле 120 г лосося';
const photo = 'assets/images/stubs/products/salmon-bowl-photo.webp';
const assetId = fixtureUuid('food-image');
const accepted = 202;
const macroCount = 3;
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

async function openDashboardAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<{ starts: number; calculations: number }> {
    const calls = { starts: 0, calculations: 0 };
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
    await page.route('**/api/v1/ai/food/nutrition', async route => {
        calls.calculations++;
        await route.fulfill(jsonFixture(api, 'POST', route.request().url(), nutrition));
    });
    await page.route('**/api/v1/images/upload-url', async route => {
        const request = route.request();
        await route.fulfill(
            jsonFixture(api, 'POST', request.url(), {
                assetId,
                uploadUrl: new URL('/test-upload/bowl', page.url()).href,
                fileUrl: new URL(`/${photo}`, page.url()).href,
                expiresAtUtc: '2099-01-01T00:00:00Z',
            }),
        );
    });
    await page.route('**/test-upload/bowl', async route => route.fulfill({ status: 200, body: '' }));
    await page.route(`**/api/v1/images/${assetId}/confirm`, async route => {
        await route.fulfill(jsonFixture(api, 'POST', route.request().url(), { assetId, fileUrl: new URL(`/${photo}`, page.url()).href }));
    });
    let activeId = fixtureUuid('food-job');
    await page.route('**/api/v1/ai/food/recognitions**', async route => {
        const url = new URL(route.request().url());
        const start = route.request().method() === 'POST';
        if (start) {
            calls.starts++;
            const body = route.request().postDataJSON() as { id: string };
            expect(body).toMatchObject({ imageAssetId: assetId, description: explanation });
            activeId = body.id;
        }
        const job = {
            id: activeId,
            imageAssetId: assetId,
            imageUrl: new URL(`/${photo}`, page.url()).href,
            description: explanation,
            additionalImages: [],
            isProductLabel: false,
            status: 'Succeeded',
            createdOnUtc: timestamp,
            updatedOnUtc: timestamp,
            vision,
            nutrition,
        };
        if (start) {
            await route.fulfill(jsonFixture(api, 'POST', url.href, { ...job, status: 'Queued', vision: null, nutrition: null }, accepted));
            return;
        }
        const history = { data: [job], page: 1, limit: Number(url.searchParams.get('limit')), totalItems: 1, totalPages: 1 };
        await route.fulfill(jsonFixture(api, 'GET', url.href, url.pathname.endsWith('/page') ? history : job));
    });
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
    await expect(page.locator('fd-dashboard-quick-add').getByRole('textbox')).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
    return calls;
}

async function checkResultAsync(result: Locator, sideBySide: boolean): Promise<void> {
    await expect(result.locator('.ai-photo-result__table-row')).toHaveCount(portions.length);
    await expect(result.locator('.macros span')).toHaveCount(macroCount);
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

async function checkPortionsAsync(result: Locator): Promise<void> {
    const portionsToggle = result.locator('.portion').getByRole('radio');
    const firstAmount = result.locator('.ai-photo-result__table-row .amount input').first();
    const calories = result.locator('.ai-photo-result__products-calories');
    await expect(firstAmount).toHaveValue(String(portions[0].amount));
    await portionsToggle.first().click();
    await expect(firstAmount).toHaveValue(String(portions[0].amount / 2));
    await expect(calories).toContainText(String(nutrition.calories / 2));
    await portionsToggle.last().click();
    await expect(firstAmount).toHaveValue(String(portions[0].amount));
    await firstAmount.fill(String(portions[0].amount / 2));
    await expect(calories).toContainText(String(nutrition.calories - portions[0].calories / 2));
    await firstAmount.fill(String(portions[0].amount));
    await expect(calories).toContainText(String(nutrition.calories));
}

async function openDetailsAsync(toggle: Locator, width: number): Promise<void> {
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    if (width === desktop) {
        const page = toggle.page();
        const transparent = 'rgba(0, 0, 0, 0)';
        await toggle.hover();
        await expect(toggle).toHaveCSS('background-color', transparent);
        await page.mouse.down();
        try {
            await expect(toggle).toHaveCSS('background-color', transparent);
        } finally {
            await page.mouse.up();
        }
    } else {
        await toggle.tap();
    }
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

async function checkDetailsAsync(result: Locator, width: number): Promise<void> {
    const toggle = result.locator('.ai-photo-result__details-toggle button');
    await openDetailsAsync(toggle, width);
    const details = result.locator('.ai-photo-result__details-inner');
    const mealType = details.locator('fd-ui-segmented-toggle').getByRole('radio', { name: 'Обед', exact: true });
    await mealType.click();
    await expect(mealType).toBeChecked();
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
    const comment = details.locator('textarea');
    await comment.fill('Обед после прогулки');
    const compactHeight = await comment.evaluate(el => getComputedStyle(el).getPropertyValue('--fd-size-control-xxl').trim());
    await expect(comment).toHaveCSS('height', compactHeight);
    const groups = details.locator('fd-meal-details-fields').getByRole('radiogroup');
    await expect(groups).toHaveCount(2);
    const columns = await groups.evaluateAll(items => new Set(items.map(el => el.getBoundingClientRect().left)).size);
    expect(columns).toBe(width <= phone ? 1 : 2);
    const hunger = groups.first().getByRole('radio').first();
    await hunger.click();
    await toggle.click();
    await expect(result.locator('.ai-photo-result__details')).toHaveAttribute('aria-hidden', 'true');
    await expect(toggle).toContainText('Обед');
    await toggle.click();
    await expect(comment).toHaveValue('Обед после прогулки');
    await expect(hunger).toBeChecked();
    await expect(mealType).toBeChecked();
    await toggle.click();
}

async function checkEditorAsync(result: Locator, width: number): Promise<void> {
    await result.getByRole('button', { name: 'Редактировать', exact: true }).click();
    const rows = result.locator('.ai-photo-result__edit-row');
    await expect(rows).toHaveCount(portions.length);
    const remove = rows.first().getByRole('button');
    await expect(remove).toHaveCSS('width', '44px');
    await expect(remove).toHaveCSS('height', '44px');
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
                const calls = await openDashboardAsync(page, style);
                const bar = page.locator('fd-dashboard-quick-add');
                const input = bar.locator('.ai-input-bar__input');
                await input.fill(query);
                await input.press('Enter');
                const result = page.locator('fd-ai-photo-result');
                await expect(bar.locator('fd-ai-photo-result')).toHaveCount(1);
                await checkResultAsync(result, false);
                const preview = result.locator('.ai-photo-result__text-preview-value');
                await expect(preview).toHaveText(query);
                expect(await preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
                const rows = result.locator('.ai-photo-result__table-row');
                await checkPortionsAsync(result);
                expect(calls.calculations).toBe(1);
                await result.locator('.ai-photo-result__dismiss button').click();
                await expect(result).toHaveCount(0);
                await input.clear();
                const chooser = page.waitForEvent('filechooser');
                await bar.getByRole('button', { name: 'Распознать по фото', exact: true }).click();
                const fileChooser = await chooser;
                await fileChooser.setFiles(photo);
                const review = page.locator('fd-ai-photo-review');
                await expect(review.locator('img')).toBeVisible();
                const start = review.getByRole('button', { name: 'Распознать', exact: true });
                await expect(start).toBeEnabled();
                await review.getByRole('textbox').fill(explanation);
                expect(calls.starts).toBe(0);
                await start.click();
                await checkResultAsync(result, viewport.width > phone);
                expect(calls.starts).toBe(1);
                await result.locator('.ai-photo-result__dismiss button').click();
                await expect(result).toHaveCount(0);

                await bar.locator('.ai-input-bar__history button').click();
                await page.locator('.history-list__open').click();
                await checkResultAsync(result, viewport.width > phone);
                await expect(result.locator('.ai-photo-result__submit-action button')).toBeInViewport({ ratio: 1 });
                const toggle = result.locator('.ai-photo-result__header .ai-photo-result__annotation-toggle button');
                const labels = result.locator('button.ai-photo-result__annotation-marker:visible');
                await expect(labels).toHaveCount(portions.length);
                const firstLabelTop = await labels.evaluateAll(items => Math.min(...items.map(el => el.getBoundingClientRect().top)));
                expect(await toggle.evaluate(el => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(firstLabelTop);
                await labels.last().click();
                await expect(labels.last()).toHaveAttribute('aria-pressed', 'true');
                await expect(rows.last()).toHaveClass(/ai-photo-result__table-row--active/u);
                await expect(result.locator('.ai-photo-result__caption')).toContainText('Помидоры черри');
                await rows.first().getByRole('button').click();
                await expect(labels.first()).toHaveAttribute('aria-pressed', 'true');
                await toggle.click();
                await expect(labels).toHaveCount(0);
                await toggle.click();
                await expect(labels).toHaveCount(portions.length);
                await checkDetailsAsync(result, viewport.width);
                await checkEditorAsync(result, viewport.width);
                expect(calls).toEqual({ starts: 1, calculations: 1 });
            });
        });
    }
}
