import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedProduct } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const phone = { width: 320, height: 680 };
const phoneEnd = 767;
const tabletStart = 768;
const sidebarStart = 769;
const tablet = 820;
const wideTablet = 1024;
const desktop = 1440;
const height = 900;
const nutrients = 6;
const yogurt = {
    ...createOwnedProduct(),
    id: fixtureUuid('editor-yogurt'),
    name: 'Йогурт греческий 2%',
    brand: 'Молочная ферма',
    productType: 'Dairy',
    barcode: '4601234567893',
    comment: 'Обычно добавляю к завтраку с ягодами.',
    defaultPortionAmount: 140,
    caloriesPerBase: 73,
    proteinsPerBase: 9,
    fatsPerBase: 2,
    carbsPerBase: 4,
};
const used = {
    ...createOwnedProduct(),
    id: fixtureUuid('editor-salad'),
    name: 'Салат с курицей, помидорами черри и авокадо в медово-горчичной заправке',
    usageCount: 4,
};

async function openEditorAsync(page: Page, product: typeof yogurt | typeof used): Promise<void> {
    await page.route(
        url => url.pathname === `/api/v1/products/${product.id}`,
        async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), product)),
    );
    await page.goto(`/products/${product.id}/edit`, { waitUntil: 'domcontentloaded' });
}

async function checkLayoutAsync(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width, height });
    const beside = width === phoneEnd || width === tabletStart || width >= wideTablet;
    const grid = page.locator('.product-manage__grid');
    await expect
        .poll(
            async () =>
                grid.evaluate(root => {
                    const basic = root.querySelector('fd-product-basic-info');
                    const nutrition = root.querySelector('fd-product-nutrition-editor');
                    if (basic === null || nutrition === null) {
                        throw new Error('Both sections of the product form are required');
                    }
                    const first = basic.getBoundingClientRect();
                    const second = nutrition.getBoundingClientRect();
                    return {
                        beside: second.left >= first.right,
                        below: second.top >= first.bottom,
                        fits: root.scrollWidth <= root.clientWidth + 1,
                    };
                }),
            { message: `Product form at ${width}px` },
        )
        .toEqual({ beside, below: !beside, fits: true });
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: phone });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Product editor layout in ${uiStyle}`, () => {
        const inset = uiStyle === 'modern' ? '6px' : '8px';
        const gap = uiStyle === 'modern' ? '8px' : '10px';

        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
        });

        test('new product keeps nutrient fields paired and uses compact card spacing on a narrow phone', async ({ page }) => {
            await page.goto('/products/add', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(page.locator('.product-manage__grid')).toHaveCSS('row-gap', gap);
            await expect(page.locator('.product-manage__fieldset')).toHaveCSS('row-gap', gap);
            await expect(page.locator('.product-manage__card--basic .fd-ui-card')).toHaveCSS('padding', inset);
            const fields = page.locator('fd-nutrition-editor fd-ui-input');
            await expect(fields).toHaveCount(nutrients);
            const rows = await fields.evaluateAll(inputs => inputs.map(input => input.getBoundingClientRect().top));
            expect([...new Set(rows)]).toHaveLength(nutrients / 2);
            await expect(page.getByRole('button', { name: 'Создать', exact: true })).toBeVisible();
        });

        test('expanded product keeps the barcode and portion readable and adapts to the sidebar', async ({ page }) => {
            await openEditorAsync(page, yogurt);
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const barcode = page.getByRole('textbox', { name: 'Штрихкод', exact: true });
            await expect(barcode).toHaveValue(yogurt.barcode);
            await expect(page.locator('.product-manage__additional')).toHaveAttribute('open');
            await expect(page.locator('.portion__kcal strong')).toHaveText('102,2');
            await page.evaluate(async () => {
                await document.fonts.ready;
            });
            const type = page.locator('.product-manage__additional fd-ui-select');
            const typeBottom = await type.evaluate(el => el.getBoundingClientRect().bottom);
            expect(await barcode.evaluate(el => el.getBoundingClientRect().top)).toBeGreaterThan(typeBottom);
            const portion = page.getByRole('radio', { name: 'На порцию 140 г' });
            await expect(portion).toBeVisible();
            expect(
                await portion.evaluate(button => {
                    const text = document.createRange();
                    text.selectNodeContents(button);
                    return text.getClientRects().length;
                }),
            ).toBe(1);
            for (const control of [barcode, page.locator('.fd-ui-pie-chart__center')]) {
                expect(await control.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
            }
            for (const width of [phoneEnd, tabletStart, sidebarStart, tablet, wideTablet, desktop]) {
                await checkLayoutAsync(page, width);
                await expect(barcode).toBeVisible();
                if (width > tabletStart) {
                    const header = page.locator('.product-manage__header');
                    await expect(header.getByRole('button', { name: 'Сканировать штрихкод' })).toBeVisible();
                    await expect(header.getByRole('button', { name: 'С этикетки' })).toBeVisible();
                    await expect(header.locator('.product-manage__tool-label').first()).toBeVisible({ visible: width === desktop });
                }
            }
        });

        test('a used product keeps the copy and visibility actions in a compact summary', async ({ page }) => {
            await openEditorAsync(page, used);
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const summary = page.locator('fd-product-locked-summary .locked');
            await expect(summary.getByRole('heading', { name: used.name })).toBeVisible();
            await expect(summary).toHaveCSS('padding', inset);
            await expect(page.locator('.product-manage__grid')).toHaveCount(0);
            await summary.getByRole('button', { name: 'Создать копию' }).click({ trial: true });
            await page.locator('fd-product-visibility button').click({ trial: true });
            expect(await summary.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        });
    });
}
