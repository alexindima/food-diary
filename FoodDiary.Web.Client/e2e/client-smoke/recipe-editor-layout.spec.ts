import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedRecipe } from '../support/client-api-fixtures';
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
const ingredient = {
    id: fixtureUuid('editor-ingredient'),
    productId: fixtureUuid('editor-salmon'),
    productName: 'Филе лосося охлаждённое',
    productBaseUnit: 'G',
    productBaseAmount: 100,
    productCaloriesPerBase: 200,
    productMeasurementRevision: 1,
    amount: 320,
};
const recipe = {
    ...createOwnedRecipe(),
    id: fixtureUuid('editor-recipe'),
    name: 'Лосось с лимонной заправкой',
    language: 'ru',
    languageConfirmed: true,
    revision: 'editor-v1',
    steps: [{ id: fixtureUuid('editor-step'), stepNumber: 1, instruction: 'Запеките рыбу.', ingredients: [ingredient] }],
};

async function checkColumnsAsync(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.phone-tabs')).toBeHidden();
    if (width === tabletStart) {
        // The shell still groups header actions at 768px, even though the form has left phone mode.
        await page.getByRole('button', { name: 'Ещё действия' }).click();
        await expect(page.getByRole('menuitem', { name: 'Предпросмотр' })).toBeVisible();
        await page.keyboard.press('Escape');
    } else {
        await expect(page.locator('.desktop-actions')).toBeVisible();
    }
    const layout = await page.locator('.recipe-manage__grid').evaluate(async grid => {
        await document.fonts.ready;
        const main = grid.querySelector('.recipe-manage__column');
        const secondary = grid.querySelector('.secondary');
        if (main === null || secondary === null) {
            throw new Error('Recipe editor requires both the main form and the nutrition column');
        }
        const form = main.getBoundingClientRect();
        const nutrition = secondary.getBoundingClientRect();
        return {
            beside: nutrition.left >= form.right,
            below: nutrition.top >= form.bottom,
            sticky: getComputedStyle(secondary).position === 'sticky',
            overflow: main.scrollWidth > main.clientWidth + 1 || grid.scrollWidth > grid.clientWidth + 1,
        };
    });
    expect(layout, `Editor at ${width}px`).toEqual({
        beside: width >= wideTablet,
        below: width < wideTablet,
        sticky: width >= wideTablet,
        overflow: false,
    });
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Recipe editor layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
        });

        test('new recipe shares compact card spacing with the import panel', async ({ page }) => {
            await page.goto('/recipes/add', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const panel = page.locator('.recipe-manage__import-card');
            await panel.locator('summary').click();
            const inset = uiStyle === 'modern' ? '6px' : '8px';
            await expect(page.locator('.editor-main')).toHaveCSS('row-gap', uiStyle === 'modern' ? '8px' : '10px');
            await expect(panel.locator('summary')).toHaveCSS('padding', inset);
            await expect(panel.locator('.recipe-manage__import')).toHaveCSS('padding', `0px ${inset} ${inset}`);
            for (const width of [tabletStart, sidebarStart, tablet, wideTablet, desktop]) {
                await checkColumnsAsync(page, width);
            }
        });

        test('ingredient controls stay accessible in phone tabs and beside the sidebar', async ({ page }) => {
            await page.route(
                url => url.pathname === `/api/v1/recipes/${recipe.id}`,
                async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), recipe)),
            );
            await page.goto(`/recipes/${recipe.id}/edit`, { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(page.locator('fd-recipe-basic-info .name input')).toHaveValue(recipe.name);
            const tabs = page.locator('.phone-tabs');
            const row = page.locator('.recipe-ingredient');
            await page.setViewportSize({ width: narrowPhone, height });
            await tabs.getByRole('radio', { name: 'Состав' }).click();
            await expect(row.locator('.linked-name')).toContainText(ingredient.productName);
            await tabs.getByRole('radio', { name: 'Шаги' }).click();
            await expect(page.locator('fd-recipe-step-card')).toBeVisible();
            await tabs.getByRole('radio', { name: 'Основное' }).click();
            for (const width of [tabletStart, sidebarStart, tablet, wideTablet, desktop]) {
                await checkColumnsAsync(page, width);
                await expect(row).toBeVisible();
                await row.locator('.recipe-ingredient__amount input').click({ trial: true });
                await row.locator('.recipe-ingredient__amount > fd-ui-button button').click({ trial: true });
            }
            await page.setViewportSize({ width: tablet, height });
            await page.getByRole('button', { name: 'Предпросмотр' }).click();
            await expect(page.locator('fd-recipe-review')).toContainText(recipe.name);
            await checkColumnsAsync(page, tablet);
        });
    });
}
