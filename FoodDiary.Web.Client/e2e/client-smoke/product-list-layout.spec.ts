import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedProduct } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const narrowPhone = 320;
const phone = 390;
const tabletStart = 768;
const sidebarStart = 769;
const tablet = 820;
const wideTablet = 1024;
const desktop = 1440;
const height = 900;
const layouts = [
    [narrowPhone, 'compact'],
    [phone, 'compact'],
    [tabletStart, 'medium'],
    // At 769px the navigation rail opens, so the available width decreases.
    [sidebarStart, 'compact'],
    [tablet, 'medium'],
    [wideTablet, 'table'],
    [desktop, 'table'],
] as const;
const longName = 'Хлеб цельнозерновой с семенами подсолнечника и льна';
const products = [longName, 'Йогурт греческий', 'Гранола с орехами и ягодами', 'Салат с курицей и авокадо'].map((name, index) => ({
    ...createOwnedProduct(),
    id: fixtureUuid(`product-layout-${index}`),
    name,
    lastPortionAmount: 120,
    fiberPerBase: 3.5,
}));

async function routeProductsAsync(page: Page, items: typeof products, pending?: Promise<void>): Promise<void> {
    const response = {
        allProducts: { data: items, page: 1, limit: 20, totalPages: items.length > 0 ? 1 : 0, totalItems: items.length },
        recentItems: items,
        favoriteItems: [],
        favoriteTotalCount: 0,
    };
    await page.route(
        url => url.pathname === '/api/v1/products/overview',
        async route => {
            await pending;
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), response));
        },
    );
    await page.route(
        url => url.pathname === '/api/v1/products',
        async route => {
            await pending;
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), response.allProducts));
        },
    );
}

async function checkListAsync(page: Page, width: number, layout: 'compact' | 'medium' | 'table'): Promise<void> {
    await page.setViewportSize({ width, height });
    const row = page.locator('.product-catalog__row').first();
    const geometry = await row.evaluate(async element => {
        await document.fonts.ready;
        const bounds = (selector: string): DOMRect => {
            const child = element.querySelector(selector);
            if (child === null) {
                throw new Error(`Missing product row element ${selector}`);
            }
            return child.getBoundingClientRect();
        };
        const name = bounds('.product-catalog__text');
        const calories = bounds('.product-catalog__calories');
        const nutrients = bounds('.product-catalog__nutrients');
        const minTarget = 40;
        const favorite = bounds('.product-catalog__favorite button');
        const add = bounds('.product-catalog__add button');
        const fits = [favorite, add].every(action => Math.min(action.width, action.height) >= minTarget);
        return {
            caloriesBesideName: calories.left >= name.right - 1,
            nutrientsBelowName: nutrients.top >= name.bottom - 1,
            usableActions: fits && favorite.right <= add.left,
            overflow: element.scrollWidth > element.clientWidth + 1,
        };
    });
    expect(geometry, `Product row at ${width}px`).toEqual({
        caloriesBesideName: layout !== 'compact',
        nutrientsBelowName: layout !== 'table',
        usableActions: true,
        overflow: false,
    });
    await expect(row.locator('.product-catalog__fiber')).toBeVisible({ visible: layout !== 'compact' });
    await expect(page.locator('.product-catalog__header')).toBeVisible({ visible: layout === 'table' });
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Product list layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
        });

        test('recent portions and long product names fit on either side of the sidebar breakpoint', async ({ page }) => {
            await routeProductsAsync(page, products);
            await page.goto('/products', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const recent = page.locator('.recent-products__item');
            await expect(recent).toHaveCount(products.length);
            await expect(page.locator('.product-catalog__name').first()).toHaveText(longName);
            for (const [width, layout] of layouts) {
                await checkListAsync(page, width, layout);
                const columns = await recent.evaluateAll(items => new Set(items.map(item => item.getBoundingClientRect().left)).size);
                expect(columns, `Recent portions at ${width}px`).toBe(layout === 'table' ? products.length : 2);
                await expect(recent.first().locator('.recent-products__calories')).toBeVisible({ visible: width >= tabletStart });
            }
            await page.getByRole('radio', { name: 'Мои', exact: true }).click();
            await expect(recent).toHaveCount(0);
            const results = page.locator('.product-list__results');
            await expect(results.locator('.product-catalog__row')).toHaveCount(products.length);
            await expect(results.locator('[aria-busy="true"]')).toHaveCount(0);
            await checkListAsync(page, wideTablet, 'table');
            await page.locator('.product-catalog__add button').first().click({ trial: true });
        });

        test('personal list transitions from a compact skeleton to an empty card', async ({ page }) => {
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await routeProductsAsync(page, [], pending);
            const inset = uiStyle === 'modern' ? '6px' : '8px';
            try {
                await page.goto('/products?onlyMine=true', { waitUntil: 'domcontentloaded' });
                await expect(page.locator('.product-catalog__placeholder').first()).toBeVisible();
                await expect(page.locator('.product-catalog .fd-ui-card')).toHaveCSS('padding-left', inset);
            } finally {
                release();
            }
            await expect(page.getByRole('radio', { name: 'Мои', exact: true })).toBeChecked();
            const empty = page.locator('.product-list__empty-state');
            await expect(empty).toHaveCSS('padding', inset);
            await expect(empty.getByRole('button')).toBeVisible();
            await expect(page.locator('.product-catalog__placeholder')).toHaveCount(0);
        });
    });
}
