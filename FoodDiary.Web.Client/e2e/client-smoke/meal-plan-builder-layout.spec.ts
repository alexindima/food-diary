import { expect, type Locator, type Page, test } from '@playwright/test';

import type { MealPlanHttpResponse } from '../../src/app/shared/api/sdk/generated/model/meal-plan-http-response';
import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse, createOwnedRecipe } from '../support/client-api-fixtures';
import { chooseIngredientAsync, installRecipePickerAsync } from '../support/ingredient-picker';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const phone = 390;
const narrow = 320;
const small = 360;
const tablet = 820;
const landscape = 1024;
const desktop = 1440;
const height = 844;
const touch = 44;
const week = 7;
const mealCount = 4;
const pairedRows = 2;
const nutrientCount = 4;
const revisionLength = 64;
const revision = 'a'.repeat(revisionLength);
const recipe = {
    ...createOwnedRecipe(),
    id: fixtureUuid('builder-granola'),
    name: 'Гранола с ягодами и миндалём',
    servingRevision: revision,
};
const summary = {
    id: fixtureUuid('builder-plan'),
    name: 'Сбалансированная неделя',
    dietType: 'Balanced',
    durationDays: week,
    targetCaloriesPerDay: 1900,
    isCurated: false,
};
const endpoint = '/api/v1/meal-plans';

function planFor(dish: typeof recipe): MealPlanHttpResponse {
    const breakfast = {
        mealType: 'Breakfast',
        recipeId: dish.id,
        recipeName: dish.name,
        recipeServingRevision: revision,
        servings: 1,
        calories: 320,
        proteins: 12,
        fats: 9,
        carbs: 46,
    };
    const days = Array.from({ length: week }, (_, i) => ({
        id: fixtureUuid(`builder-day-${i}`),
        dayNumber: i + 1,
        meals: i === 0 || i === 2 ? [{ ...breakfast, id: fixtureUuid(`builder-meal-${i}`) }] : [],
    }));
    return { ...summary, revision, days };
}

async function installPickerApiAsync(page: Page): Promise<void> {
    const onePage = { page: 1, limit: 20, totalItems: 1, totalPages: 1 };
    await page.route(/\/api\/v1\/products(?:\/overview)?(?:\?|$)/u, async route =>
        route.fulfill(createClientApiResponse(api, 'GET', new URL(route.request().url()).pathname)),
    );
    await page.route(/\/api\/v1\/(?:goals|meal-plans\/active)$/u, async route =>
        route.fulfill(createClientApiResponse(api, 'GET', new URL(route.request().url()).pathname)),
    );
    await page.route(
        url => url.pathname === endpoint,
        async route => route.fulfill(jsonFixture(api, 'GET', endpoint, { ...onePage, data: [{ ...summary, totalRecipes: 2 }] })),
    );
    await installRecipePickerAsync(page, api, recipe);
    await page.route(
        url => url.pathname === `/api/v1/recipes/${recipe.id}`,
        async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), recipe)),
    );
}

async function installPlanAsync(page: Page, active: boolean): Promise<void> {
    const existing = { ...recipe, id: fixtureUuid('builder-yogurt'), name: 'Гранола с ягодами и йогуртом' };
    const plan = { ...planFor(existing), isActive: active, startDate: active ? '2026-12-21' : null };
    await page.clock.setFixedTime(new Date('2026-12-21T12:00:00Z'));
    await page.route(`**${endpoint}/${summary.id}`, async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), plan)));
    await page.route(
        url => url.pathname === `/api/v1/recipes/${existing.id}`,
        async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), existing)),
    );
    if (active) {
        await page.route(`**${endpoint}/active`, async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), plan)));
        await page.route('**/api/v1/meals/planned?*', async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), [])));
    }
    await page.goto(`/meal-plans/${summary.id}`);
}

async function expectFitsAsync(target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    const overflow = await target.evaluate(element =>
        Math.max(element.scrollWidth - element.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
    );
    expect(overflow, target.toString()).toBeLessThanOrEqual(1);
}

async function expectOneGapAsync(day: Locator): Promise<void> {
    const gap = await day.evaluate(root => {
        const row = root.querySelector('h2')?.parentElement;
        const nutrition = root.querySelector('fd-builder-nutrition');
        if (nutrition === null || row === null || row === undefined || row.parentElement === null) {
            throw new Error('Missing day heading or nutrition panel');
        }
        const actual = nutrition.getBoundingClientRect().top - row.getBoundingClientRect().bottom;
        return { actual, expected: Number.parseFloat(getComputedStyle(row.parentElement).rowGap) };
    });
    expect(gap.actual).toBeGreaterThan(0);
    expect(gap.actual).toBeCloseTo(gap.expected);
}

async function checkPickerLayoutAsync(page: Page, kind: 'product' | 'recipe'): Promise<void> {
    const isProduct = kind === 'product';
    const slot = page.locator('fd-builder-slot').first();
    await slot.getByRole('button', { name: isProduct ? 'Продукт' : 'Рецепт', exact: true }).click();
    const picker = page.locator('fd-item-select-dialog');
    await expect(picker.getByRole('heading', { name: isProduct ? 'Выбор продукта' : 'Выбор рецепта' })).toBeVisible();
    const footer = picker.locator('.fd-ui-dialog__footer');
    await expect(footer).toBeVisible();
    const confirm = footer.locator('fd-ui-button.item-picker__confirm button');
    await expect(confirm).toBeDisabled();
    const filter = picker.getByRole('button', { name: 'Фильтры', exact: true });
    const row = picker.locator('.item-picker-row').filter({ hasText: isProduct ? 'Greek yogurt' : recipe.name });
    await expect(row).toBeVisible();
    await expect(row.locator('.quantity')).toBeHidden();
    await expect(picker.getByRole('alert')).toHaveCount(0);
    for (const width of [narrow, phone, tablet, desktop]) {
        await page.setViewportSize({ width, height });
        await expectFitsAsync(picker.locator('.fd-ui-dialog__body'));
        await expectFitsAsync(row);
        await expectFitsAsync(footer);
        await expect(confirm).toBeInViewport({ ratio: 1 });
        const searchBox = await picker.locator('fd-ui-input.item-picker__search input').boundingBox();
        const buttonBox = await filter.boundingBox();
        if (searchBox === null || buttonBox === null) {
            throw new Error('Missing search or filter control');
        }
        expect(buttonBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width);
        expect(buttonBox.y + buttonBox.height / 2).toBeCloseTo(searchBox.y + searchBox.height / 2, 0);
        expect(buttonBox.height).toBeGreaterThanOrEqual(touch);
        expect(buttonBox.width).toBeGreaterThanOrEqual(touch);
        const toggle = await row.locator('button.item-picker-row__toggle').boundingBox();
        expect(toggle?.width).toBeGreaterThanOrEqual(touch);
        expect(toggle?.height).toBeGreaterThanOrEqual(touch);
    }
    await page.setViewportSize({ width: phone, height });
    await filter.click();
    await expect(page.locator('.fd-ui-dialog')).toHaveCount(2);
    await page.locator('.fd-ui-dialog__close-button').last().click();
    await expect(page.locator('.fd-ui-dialog')).toHaveCount(1);
    await row.locator('button.item-picker-row__toggle').click();
    await expect(row.locator('button.item-picker-row__details')).toHaveAttribute('aria-expanded', 'true');
    await expect(confirm).toBeEnabled();
    await expectFitsAsync(row);
    await expectFitsAsync(footer);
    await confirm.click();
    await expect(picker).toHaveCount(0);
}

async function checkEmptyLayoutAsync(page: Page, breakfast: Locator): Promise<void> {
    const summaryPanel = page.locator('fd-builder-day .summary');
    for (const width of [narrow, small, phone, tablet, landscape, desktop]) {
        await page.setViewportSize({ width, height });
        if (width === narrow) {
            const header = page.locator('.fd-page-header');
            await expect(header.locator('.fd-page-header__actions')).toBeHidden();
            await expect(header.locator('.fd-page-header__back')).toBeVisible();
            await expect(header).toHaveCSS('grid-template-areas', '"back title"');
        }
        const columns = await summaryPanel.evaluate(panel => getComputedStyle(panel).gridTemplateColumns.split(' ').length);
        expect(columns, `Nutrient columns at ${width}px`).toBe(width < phone ? 2 : nutrientCount);
        const aligned = await page.locator('fd-builder-slot').evaluateAll(slots =>
            slots.map(slot => {
                const heading = slot.querySelector('h3')?.getBoundingClientRect();
                const action = slot.querySelector('button')?.getBoundingClientRect();
                if (heading === undefined || action === undefined) {
                    throw new Error('Missing meal heading or action');
                }
                return heading.bottom > action.top && heading.top < action.bottom;
            }),
        );
        expect(aligned[0]).toBe(width !== narrow);
        if (width === tablet || width === landscape) {
            expect(aligned.every(Boolean)).toBe(true);
            const slots = page.locator('fd-builder-slot');
            const rows = await slots.evaluateAll(items => new Set(items.map(item => Math.round(item.getBoundingClientRect().y))).size);
            expect(rows, `Meal rows at ${width}px`).toBe(width === tablet ? mealCount : pairedRows);
        }
        await expectFitsAsync(breakfast);
    }
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Meal plan builder layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
            await installPickerApiAsync(page);
        });

        test('keeps both food pickers aligned with usable filters and a shared confirmation footer', async ({ page }) => {
            await page.goto('/meal-plans/new');
            await checkPickerLayoutAsync(page, 'product');
            await checkPickerLayoutAsync(page, 'recipe');
        });

        test('keeps the day gap stable, stacks narrow controls and pairs preview days on wide screens', async ({ page }) => {
            await page.route(`**${endpoint}/preview`, async route =>
                route.fulfill(jsonFixture(api, 'POST', route.request().url(), { plan: planFor(recipe), ingredients: [] })),
            );
            await page.goto('/meal-plans/new');
            const day = page.locator('fd-builder-day');
            const slots = page.locator('fd-builder-slot');
            const breakfast = slots.first();
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(slots).toHaveCount(mealCount);
            await expectOneGapAsync(day);
            await expect(slots.last()).toBeInViewport({ ratio: 1 });
            await expect(day.locator('.days button')).toHaveCount(week);
            await expect(day.locator('.days button').first()).toHaveCSS('height', `${touch}px`);
            await checkEmptyLayoutAsync(page, breakfast);
            await page.setViewportSize({ width: phone, height });
            await page.locator('.overview input').fill(summary.name);
            await breakfast.getByRole('button', { name: 'Рецепт', exact: true }).click();
            await chooseIngredientAsync(page, recipe.name);
            const copy = day.getByRole('button', { name: 'Копировать день' });
            await expect(copy).toBeVisible();
            await expectOneGapAsync(day);
            await copy.click();
            await page.getByRole('menuitem', { name: 'День 3' }).click();
            await page.getByRole('button', { name: 'Проверить план' }).click();
            const headings = page.locator('fd-builder-preview h3');
            await expect(headings).toHaveText(['День 1', 'День 3']);
            for (const width of [phone, tablet, landscape, desktop]) {
                await page.setViewportSize({ width, height });
                const rows = await headings.evaluateAll(items => new Set(items.map(h => Math.round(h.getBoundingClientRect().y))).size);
                expect(rows, `Preview rows at ${width}px`).toBe(width < landscape ? 2 : 1);
                await expectFitsAsync(page.locator('fd-builder-preview'));
            }
        });

        test('fits a long plan name, seven dates and the calorie meter while replacing breakfast', async ({ page }) => {
            await page.setViewportSize({ width: narrow, height });
            await installPlanAsync(page, false);
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await page.getByRole('radio', { name: 'День', exact: true }).click();
            await page.getByRole('button', { name: 'Добавить рецепт' }).click();
            await chooseIngredientAsync(page, recipe.name);
            const dialog = page.locator('fd-recipe-plan-dialog');
            const picker = dialog.locator('fd-recipe-plan-picker');
            await expect(picker.locator('fd-ui-select')).toContainText(summary.name);
            await expectFitsAsync(picker);
            await expect(picker.locator('.date')).toHaveCount(week);
            await expect(picker.locator('.date').first()).toHaveCSS('height', `${touch}px`);
            await dialog.getByRole('radio', { name: 'Заменить' }).check();
            await expect(dialog.locator('.meter')).toBeVisible();
            for (const width of [narrow, phone, tablet, desktop]) {
                await page.setViewportSize({ width, height });
                await expectFitsAsync(dialog.locator('.fd-ui-dialog__body'));
                await expectFitsAsync(dialog.locator('.totals .row'));
            }
        });

        test('groups the four diary nutrients into two columns', async ({ page }) => {
            await installPlanAsync(page, true);
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await page.getByRole('button', { name: /Добавить в дневник Гранола/u }).click();
            const nutrition = page.locator('fd-plan-entry-frame .nutrition');
            await expect(nutrition.locator(':scope > span')).toHaveCount(nutrientCount);
            for (const width of [narrow, tablet, desktop]) {
                await page.setViewportSize({ width, height });
                await expectFitsAsync(nutrition);
                expect(await nutrition.evaluate(panel => getComputedStyle(panel).gridTemplateColumns.split(' ').length)).toBe(2);
            }
        });
    });
}
