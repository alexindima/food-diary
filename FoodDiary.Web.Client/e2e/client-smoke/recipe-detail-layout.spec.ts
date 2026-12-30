import { expect, type Page, test } from '@playwright/test';

import type { PublicRecipeHttpResponse } from '../../src/app/shared/api/sdk/generated/model/public-recipe-http-response';
import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const photo = '/assets/images/stubs/products/salmon-bowl-photo.webp';
const recipe = {
    id: fixtureUuid('public-recipe-layout'),
    name: 'Лосось с киноа и свежими овощами',
    authorName: 'Анна',
    language: 'ru',
    category: 'main_courses',
    description: 'Запечённый лосось с рассыпчатой киноа и хрустящими овощами.',
    imageUrl: photo,
    images: [],
    servings: 2,
    prepTime: 15,
    cookTime: 20,
    totalCalories: 1600,
    totalProteins: 90,
    totalFats: 80,
    totalCarbs: 130,
    totalFiber: 24,
    totalAlcohol: 0,
    missingIngredientCount: 0,
    steps: [
        {
            stepNumber: 1,
            instruction: 'Сварите киноа.',
            images: [photo],
            ingredients: [{ name: 'Киноа', amountText: '120 г', isAvailable: true }],
        },
        { stepNumber: 2, instruction: 'Соберите боул.', images: [], ingredients: [] },
    ],
} satisfies PublicRecipeHttpResponse;

const narrowPhone = 320;
const phone = 390;
const tabletStart = 768;
const sidebarStart = 769;
const tablet = 820;
const wideTablet = 1024;
const desktop = 1440;
const height = 900;

async function openRecipeAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
    session.authenticated = true;
    const path = `/explore/${recipe.id}`;
    // Load the application shell so that the client resolver reads the Playwright fixture instead of an SSR response.
    await page.route(`**${path}`, async route => {
        const response = await route.fetch({ url: new URL('/recipes', route.request().url()).href });
        await route.fulfill({ response });
    });
    await page.route(`**/api/v1/recipes/public/${recipe.id}`, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), recipe)),
    );
    await page.route(`**/api/v1/favorite-recipes/check/${recipe.id}`, async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), false)),
    );
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
    await expect(page.getByRole('heading', { name: recipe.name })).toBeVisible();
    await expect(page.locator('.primary-nutrient dd')).toHaveText('800 ккал');
}

async function checkLayoutAsync(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width, height });
    const layout = await page.locator('.recipe-intro').evaluate(async intro => {
        await document.fonts.ready;
        const cover = intro.querySelector('.gallery-cover')?.getBoundingClientRect();
        const title = intro.querySelector('h1')?.getBoundingClientRect();
        const nutrition = intro.querySelector('.nutrition')?.getBoundingClientRect();
        const viewport = intro.closest('.fd-root__viewport');
        if (cover === undefined || title === undefined || nutrition === undefined || viewport === null) {
            throw new Error('Recipe cover, title and nutrition must be present');
        }
        const wrapped = [...intro.querySelectorAll('.nutrition-grid dd, .nutrition-grid div:not(.primary-nutrient) dt')]
            .filter(
                cell =>
                    cell.getBoundingClientRect().height > Number.parseFloat(getComputedStyle(cell).lineHeight) + 1 ||
                    cell.scrollWidth > cell.clientWidth,
            )
            .map(cell => cell.textContent.trim());
        return {
            square: Math.abs(cover.width - cover.height) <= 1,
            titleBeside: title.left >= cover.right,
            nutritionBeside: nutrition.left >= cover.right,
            fullWidth: Math.abs(nutrition.width - intro.getBoundingClientRect().width) <= 1,
            overflow: viewport.scrollWidth > viewport.clientWidth || document.documentElement.scrollWidth > window.innerWidth,
            wrapped,
        };
    });
    expect(layout, `Recipe at ${width}px`).toEqual({
        square: true,
        titleBeside: width >= tabletStart,
        nutritionBeside: width === desktop,
        fullWidth: width !== desktop,
        overflow: false,
        wrapped: [],
    });
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true });

for (const style of ['modern', 'classic'] as const) {
    test(`Recipe detail keeps nutrition readable and cooking steps accessible in ${style}`, async ({ page }) => {
        await openRecipeAsync(page, style);
        for (const width of [narrowPhone, phone, tabletStart, sidebarStart, tablet, wideTablet, desktop]) {
            await checkLayoutAsync(page, width);
        }
        await page.setViewportSize({ width: tablet, height });
        await page.getByRole('button', { name: 'Начать готовить' }).click();
        await expect(page.locator('.step-navigation')).toContainText('1 / 2');
        await expect(page.locator('.step-gallery img')).toBeVisible();
        await page.locator('.step-navigation button').last().click();
        await expect(page.locator('.step-instruction')).toHaveText('Соберите боул.');
    });
}
