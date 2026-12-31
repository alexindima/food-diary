import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createBillingOverview, createOwnedProduct } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const product = { ...createOwnedProduct(), id: fixtureUuid('label-yogurt') };
const recognized = { name: 'Йогурт', brand: 'Утро', baseAmount: 100, baseUnit: 'g', calories: 105, protein: 6, fat: 5, carbs: 9 };
const timestamp = '2026-09-25T10:00:00Z';
const nutrientCount = 6;
const actionCount = 3;
const mobileThumbnailRows = 3;
const touch = 44;
const hintLines = 6;
const screens = [
    { width: 320, height: 680, photos: 5, mobile: true, preview: '8.5rem', maxUploadHeight: 171 },
    { width: 390, height: 844, photos: 2, mobile: true, preview: '9rem', maxUploadHeight: 144 },
    { width: 820, height: 1180, photos: 5, mobile: false, preview: '11rem', maxUploadHeight: 176 },
    { width: 1440, height: 960, photos: 2, mobile: false, preview: '11rem', maxUploadHeight: 176 },
];

async function installEditorAsync(page: Page, uiStyle: 'modern' | 'classic', photos: number): Promise<void> {
    const user = userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle, aiConsentAcceptedAt: timestamp });
    await installClientAuthApiAsync(page, user);
    const session = { sessionId: fixtureUuid('label-session'), roles: ['User', 'Premium'], user };
    await page.route('**/api/v1/auth/session', async route => route.fulfill(jsonFixture(api, 'POST', route.request().url(), session)));
    await page.route('**/api/v1/billing/overview', async route =>
        route.fulfill(jsonFixture(api, 'GET', route.request().url(), { ...createBillingOverview(), isPremium: true })),
    );
    await page.route(`**/api/v1/products/${product.id}`, async route =>
        route.fulfill(jsonFixture(api, 'GET', route.request().url(), product)),
    );
    await page.route('**/api/v1/ai/food/recognitions**', async route => {
        const url = new URL(route.request().url());
        const photo = (index: number): { imageAssetId: string; imageUrl: string } => ({
            imageAssetId: fixtureUuid(`label-image-${index}`),
            imageUrl: new URL(`/assets/images/stubs/products/greek-yogurt-photo.webp?photo=${index}`, page.url()).href,
        });
        const job = {
            ...photo(1),
            id: fixtureUuid('label-job'),
            isProductLabel: true,
            additionalImages: Array.from({ length: photos - 1 }, (_, i) => photo(i + 2)),
            status: 'Succeeded',
            description: null,
            createdOnUtc: timestamp,
            updatedOnUtc: timestamp,
            vision: { items: [], productLabel: { ...recognized, fiber: null, alcohol: null, notes: null } },
            nutrition: null,
            errorCode: null,
            nutritionErrorCode: null,
        };
        const history = { data: [job], page: 1, limit: Number(url.searchParams.get('limit')), totalItems: 1, totalPages: 1 };
        await route.fulfill(jsonFixture(api, 'GET', url.href, url.pathname.endsWith('/page') ? history : job));
    });
    await page.goto(`/products/${product.id}/edit`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
    await page.getByRole('button', { name: 'С этикетки' }).click();
}

async function checkHintAsync(hint: Locator): Promise<void> {
    const minimum = await hint.evaluate(el => el.clientHeight);
    await hint.fill('На этикетке указана пищевая ценность на порцию.\n'.repeat(hintLines));
    await expect.poll(async () => hint.evaluate(el => el.clientHeight)).toBeGreaterThan(minimum);
    expect(await hint.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    await hint.clear();
    await expect.poll(async () => hint.evaluate(el => el.clientHeight)).toBe(minimum);
}

async function checkFieldsAsync(dialog: Locator, mobile: boolean): Promise<void> {
    const review = dialog.locator('fd-product-recognition-review');
    const form = dialog.locator('.product-ai-dialog__guidance');
    const name = form.locator('.product-ai-dialog__form-grid input').first();
    await expect(name).toHaveValue(recognized.name);
    const photos = await review.boundingBox();
    const fields = await form.boundingBox();
    if (photos === null || fields === null) {
        throw new Error('Both preview and editable label fields must be visible');
    }
    if (mobile) {
        expect(fields.y).toBeGreaterThan(photos.y + photos.height);
    } else {
        expect(fields.x).toBeGreaterThan(photos.x + photos.width);
        expect(fields.width).toBeGreaterThan(photos.width);
    }
    const nutrients = form.locator('.product-ai-dialog__nutrition-grid input');
    await expect(nutrients).toHaveCount(nutrientCount);
    const rows = await nutrients.evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().top));
    expect(new Set(rows).size).toBe(nutrientCount / 2);
    expect(await nutrients.evaluateAll(inputs => inputs.every(input => input.scrollWidth <= input.clientWidth + 1))).toBe(true);
}

async function checkActionsAsync(dialog: Locator, mobile: boolean): Promise<void> {
    const actions = dialog.locator('.product-ai-dialog__footer button');
    const refine = dialog.getByRole('button', { name: 'Уточнить распознавание' });
    const apply = dialog.getByRole('button', { name: 'Применить значения' });
    await expect(refine).toHaveText(mobile ? 'Уточнить' : 'Уточнить распознавание', { useInnerText: true });
    await expect(apply).toHaveText(mobile ? 'Применить' : 'Применить значения', { useInnerText: true });
    const bounds = await actions.evaluateAll(buttons =>
        buttons.map(button => {
            const { top, left, right } = button.getBoundingClientRect();
            return { top, left, right };
        }),
    );
    expect(bounds).toHaveLength(actionCount);
    expect(new Set(bounds.map(rect => rect.top)).size).toBe(1);
    expect(bounds.every((rect, i) => rect.left >= (bounds[i - 1]?.right ?? 0))).toBe(true);
    await expect(apply).toBeInViewport({ ratio: 1 });
    await expect(apply).toBeDisabled();
    await dialog.locator('#product-ai-replace').check();
    await expect(apply).toBeEnabled();
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, reducedMotion: 'reduce' });

for (const style of ['modern', 'classic'] as const) {
    for (const { width, height, mobile, photos, preview, maxUploadHeight } of screens) {
        test(`Product label recognition in ${style} at ${width}px keeps photos, history, fields and actions usable`, async ({ page }) => {
            await page.setViewportSize({ width, height });
            await installEditorAsync(page, style, photos);
            const dialog = page.locator('fd-product-ai-recognition-dialog');
            const uploader = dialog.locator('.recognition-photos__strip');
            await expect(uploader).toBeVisible();
            await page.evaluate(async () => document.fonts.ready);
            await expect(uploader.locator('fd-image-upload-field')).toHaveCSS('--image-preview-height', preview);
            expect(await uploader.evaluate(el => el.clientHeight)).toBeLessThanOrEqual(maxUploadHeight);
            await checkHintAsync(dialog.locator('textarea'));
            await dialog.locator('.product-ai-dialog__history-link button').click();
            const saved = dialog.locator('.history-list__open');
            await expect(saved).toBeVisible();
            for (const selector of ['.product-ai-dialog__history-header', '.history-list__row', '.history-list__metadata']) {
                expect(await dialog.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth), selector).toBeLessThanOrEqual(1);
            }
            await saved.click();
            const thumbnails = dialog.locator('.source-strip__photo');
            await expect(thumbnails).toHaveCount(photos);
            const sizes = await thumbnails.evaluateAll(items =>
                items.map(item => {
                    const rect = item.getBoundingClientRect();
                    return { left: rect.left, width: rect.width, height: rect.height };
                }),
            );
            expect(sizes.every(rect => rect.width >= touch && rect.height >= touch)).toBe(true);
            expect(new Set(sizes.map(rect => rect.left)).size).toBe(mobile ? Math.ceil(photos / mobileThumbnailRows) : photos);
            const source = await thumbnails.last().locator('img').getAttribute('src');
            expect(source).toContain(`photo=${photos}`);
            await thumbnails.last().getByRole('button').click();
            await expect(dialog.locator('.source-photo img')).toHaveAttribute('src', source ?? '');
            await checkFieldsAsync(dialog, mobile);
            await checkActionsAsync(dialog, mobile);
            await dialog.locator('.review-heading button').click();
            const gallery = dialog.locator('.recognition-photos__item');
            await expect(gallery).toHaveCount(photos);
            const cover = await gallery.first().evaluate(item => item.getBoundingClientRect().right);
            const second = await gallery.nth(1).evaluate(item => item.getBoundingClientRect().left);
            expect(second).toBeGreaterThan(cover);
            expect(await dialog.locator('.fd-ui-dialog__body').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        });
    }
}
