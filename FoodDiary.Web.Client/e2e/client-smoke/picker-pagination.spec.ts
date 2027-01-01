import { expect, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const TOTAL_PAGES = 3;

function productPage(page: number, limit: number): object {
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
            const search = new URL(route.request().url()).searchParams;
            const limit = Number(search.get('limit') ?? search.get('Limit'));
            await route.fulfill(
                jsonFixture(contract, 'GET', route.request().url(), {
                    allProducts: productPage(1, limit),
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                }),
            );
        });
        await page.route(/\/api\/v1\/products\?/, async route => {
            const query = new URL(route.request().url()).searchParams;
            await route.fulfill(
                jsonFixture(
                    contract,
                    'GET',
                    route.request().url(),
                    productPage(Number(query.get('page') ?? query.get('Page')), Number(query.get('limit') ?? query.get('Limit'))),
                ),
            );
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
        if (path === '/meals/add') {
            await page.getByRole('button', { name: 'Manually', exact: true }).click();
            const picker = page.locator('fd-meal-picker');
            await picker.locator('fd-ui-tabs').getByText('Products', { exact: true }).click();
            await expect(picker.getByText('Product on page 1', { exact: true })).toBeVisible();
            await picker.getByRole('button', { name: 'Show more', exact: true }).click();
            await expect(picker.getByText('Product on page 2', { exact: true })).toBeVisible();
            await expect(picker.getByText('Product on page 1', { exact: true })).toBeVisible();
            return;
        }
        await page.getByRole('button', { name: 'Add first ingredient', exact: true }).click();
        const picker = page.getByRole('dialog', { name: 'Choose an ingredient', exact: true });
        await expect(picker.getByText('Product on page 1', { exact: true })).toBeVisible();
        await picker.getByRole('button', { name: '2', exact: true }).click();
        await expect(picker.getByText('Product on page 2', { exact: true }), 'Picker did not display the requested page').toBeVisible();
        await expect(picker.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-current', 'page');
    });
}
