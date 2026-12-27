import { expect, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';
import { shoppingOverview } from '../support/shopping-list-fixtures';

const contract = new OpenApiFixtures();
const overviewPath = '/api/v1/shopping-lists/overview';
const viewports = [
    { width: 1440, height: 960 },
    { width: 390, height: 844 },
];

for (const viewport of viewports) {
    test(`shopping list quick-add buttons keep their height on validation at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const session = await installClientAuthApiAsync(page);
        session.authenticated = true;
        session.user.language = 'ru';
        await page.route(`**${overviewPath}*`, async route =>
            route.fulfill(jsonFixture(contract, 'GET', overviewPath, shoppingOverview())),
        );
        await page.goto('/shopping-lists', { waitUntil: 'domcontentloaded' });

        const row = page.locator('.shopping-list__quick-add-row');
        const input = row.getByRole('textbox');
        const buttons = row.locator('fd-ui-button button');
        const error = row.getByRole('alert');
        const buttonHeightsAsync = async (): Promise<number[]> =>
            buttons.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
        await expect(buttons).toHaveCount(2);
        await expect(input).toBeVisible();
        const before = await buttonHeightsAsync();
        await input.focus();
        await row.locator('.shopping-list__quick-add-button button').click();
        await expect(error).toBeVisible();
        expect(await buttonHeightsAsync()).toEqual(before);
        await input.fill('Хлеб');
        await expect(error).toBeHidden();
        expect(await buttonHeightsAsync()).toEqual(before);
    });
}
