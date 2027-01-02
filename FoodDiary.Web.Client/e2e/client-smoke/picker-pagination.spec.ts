import { expect, type Locator, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const TOTAL_PAGES = 3;

function productPage(url: string): object {
    const query = new URL(url).searchParams;
    const page = Number(query.get('page') ?? query.get('Page'));
    const limit = Number(query.get('limit') ?? query.get('Limit'));
    return {
        data: [
            {
                id: fixtureUuid(`picker-product-${page}`),
                name: `Product on page ${page}`,
                baseUnit: 'G',
                baseAmount: 100,
                defaultPortionAmount: 100,
                caloriesPerBase: 95,
                proteinsPerBase: 10,
                fatsPerBase: 4,
                carbsPerBase: 5,
                fiberPerBase: 0,
                alcoholPerBase: 0,
                usageCount: 0,
                visibility: 'Private',
                createdAt: '2026-04-19T00:00:00Z',
                isOwnedByCurrentUser: true,
                qualityScore: 80,
                qualityGrade: 'green',
            },
        ],
        page,
        limit,
        totalPages: TOTAL_PAGES,
        totalItems: TOTAL_PAGES * limit,
    };
}

for (const path of ['/meals/add', '/recipes/add']) {
    test(`loads product page two in the picker at ${path}`, async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const session = await installClientAuthApiAsync(page);
        session.authenticated = true;
        await page.route('**/api/v1/products/overview?*', async route => {
            await route.fulfill(
                jsonFixture(contract, 'GET', route.request().url(), {
                    allProducts: productPage(route.request().url()),
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                }),
            );
        });
        await page.route(/\/api\/v1\/products\?/, async route => {
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), productPage(route.request().url())));
        });
        await page.route('**/api/v1/recipes/overview?*', async route => {
            await route.fulfill(
                jsonFixture(contract, 'GET', route.request().url(), {
                    allRecipes: { data: [], page: 1, limit: 10, totalPages: 0, totalItems: 0 },
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                    mineTotalCount: 0,
                }),
            );
        });
        await page.goto(path);
        const picker =
            path === '/meals/add' ? page.locator('fd-meal-picker') : page.getByRole('dialog', { name: 'Add ingredients', exact: true });
        if (path === '/meals/add') {
            await page.getByRole('button', { name: 'Manually', exact: true }).click();
            await picker.locator('fd-ui-tabs').getByText('Products', { exact: true }).click();
        } else {
            await page.getByRole('button', { name: 'Add first ingredient', exact: true }).click();
        }
        const product = (name: string): Locator =>
            path === '/meals/add'
                ? picker.getByText(name, { exact: true })
                : picker.getByRole('button', { name: `Add ${name}`, exact: true });
        const first = product('Product on page 1');
        const second = product('Product on page 2');
        await expect(first).toBeVisible();
        await expect(second).toHaveCount(0);
        await picker.getByRole('button', { name: 'Show more', exact: true }).click();
        await expect(second, 'Picker did not display the requested page').toBeVisible();
        await expect(first, 'Loading more products should preserve the previous page').toBeVisible();
    });
}
