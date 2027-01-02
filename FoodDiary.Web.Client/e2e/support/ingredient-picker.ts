import { expect, type Page } from '@playwright/test';

import { jsonFixture, type OpenApiFixtures } from './openapi-fixtures.mjs';

export async function installRecipePickerAsync(page: Page, api: OpenApiFixtures, recipe: Record<string, unknown>): Promise<void> {
    await page.route(
        url => url.pathname === '/api/v1/recipes/overview' && url.searchParams.get('picker') === 'true',
        async route =>
            route.fulfill(
                jsonFixture(api, 'GET', route.request().url(), {
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                    allRecipes: {
                        page: 1,
                        limit: 10,
                        totalItems: 1,
                        totalPages: 1,
                        data: [{ ...recipe, steps: [] }],
                    },
                }),
            ),
    );
}

export async function chooseIngredientAsync(page: Page, name: string): Promise<void> {
    const picker = page.locator('fd-item-select-dialog');
    const row = picker.locator('.item-picker-row').filter({ hasText: name });
    await row.locator('button.item-picker-row__details').click();
    await expect(row.locator('button.item-picker-row__toggle')).toHaveAttribute('aria-pressed', 'true');
    await picker.locator('fd-ui-button.item-picker__confirm button').click();
    await expect(picker).toHaveCount(0);
}
