import { expect, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse, createOwnedProduct, createOwnedRecipe, createUser } from '../support/client-api-fixtures';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const REVISION_LENGTH = 64;
const PHONE_WIDTH = 360;
const api = new OpenApiFixtures();
const planId = '6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3';
const planMealId = '2c74670d-4422-5754-ae0e-98a9c811ac22';
const planProductId = '2c74670d-4422-5754-ae0e-98a9c811ac23';
const recipe = createOwnedRecipe();
const product = createOwnedProduct();
const productNutrition = {
    baseAmount: product.baseAmount,
    caloriesPerBase: product.caloriesPerBase,
    proteinsPerBase: product.proteinsPerBase,
    fatsPerBase: product.fatsPerBase,
    carbsPerBase: product.carbsPerBase,
};
const plan = {
    id: planId,
    name: 'My menu',
    dietType: 'Balanced',
    durationDays: 7,
    revision: 'a'.repeat(REVISION_LENGTH),
    isCurated: false,
    savedPlanId: planId,
    days: Array.from({ length: 7 }, (_, i) => ({
        id: `c3b6f102-3c01-5a43-a7f9-d098065933b${i}`,
        dayNumber: i + 1,
        meals:
            i !== 0
                ? []
                : [
                      {
                          id: planMealId,
                          mealType: 'Breakfast',
                          recipeId: recipe.id,
                          recipeName: recipe.name,
                          servings: 1,
                          calories: 320,
                          proteins: 12,
                          fats: 9,
                          carbs: 46,
                      },
                  ],
        products:
            i !== 0
                ? []
                : [
                      {
                          id: planProductId,
                          mealType: 'Breakfast',
                          productId: product.id,
                          name: product.name,
                          amount: 200,
                          unit: 'G',
                          measurementRevision: 4,
                          ...productNutrition,
                          calories: 190,
                          proteins: 20,
                          fats: 8,
                          carbs: 10,
                      },
                  ],
    })),
};

async function installMealPlanApiAsync(page: Page, language = 'en'): Promise<void> {
    await page.addInitScript(lang => {
        localStorage.setItem('fd_language', lang);
    }, language);
    const auth = await installClientAuthApiAsync(page, { ...createUser(), language });
    auth.authenticated = true;
    await page.route('**/api/v1/**', async route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path.includes('/auth/') || path.startsWith('/api/v1/users/')) {
            await route.fallback();
            return;
        }
        if (path === '/api/v1/recipes') {
            await route.fulfill({ json: { data: [recipe], page: 1, limit: 20, totalPages: 1, totalItems: 1 } });
            return;
        }
        if (path === '/api/v1/meal-plans/preview') {
            await route.fulfill({ json: { plan, ingredients: [] } });
            return;
        }
        if (path === '/api/v1/meal-plans' && request.method() === 'POST') {
            await route.fulfill({ status: 201, json: plan });
            return;
        }
        if (path === `/api/v1/meal-plans/${planId}`) {
            await route.fulfill({ json: plan });
            return;
        }
        await route.fulfill(createClientApiResponse(api, request.method(), path));
    });
}

async function openCatalogAsync(page: Page, language = 'en'): Promise<void> {
    await installMealPlanApiAsync(page, language);
    await page.goto('/meal-plans');
}

test('creates a personal week with a recipe and product from the meal plan catalog', async ({ page }, testInfo) => {
    await openCatalogAsync(page);
    await page.getByRole('button', { name: 'Create plan', exact: true }).click();
    await expect(page).toHaveURL('/meal-plans/new');
    const editor = page.locator('fd-meal-plan-builder-page');
    await editor.locator('input').first().fill('My menu');
    const breakfast = editor.locator('fd-builder-slot').first();
    await breakfast.getByRole('button', { name: 'Product', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: 'Greek yogurt' }).click();
    await breakfast.locator('input').first().fill('200');
    await breakfast.getByRole('button', { name: 'Recipe', exact: true }).click();
    await page
        .locator('fd-recipe-select-dialog')
        .getByRole('button', { name: /Roasted vegetable bowl/u })
        .click();
    await expect(breakfast).toContainText('510');
    await page.screenshot({ path: testInfo.outputPath('desktop.png') });
    await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
    await expect(editor).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE_WIDTH);
    await page.screenshot({ path: testInfo.outputPath('mobile.png') });
    const preview = page.waitForRequest('**/api/v1/meal-plans/preview');
    await editor.getByRole('button', { name: 'Review plan' }).click();
    const draft = {
        name: 'My menu',
        meals: [{ day: 1, mealType: 'Breakfast', recipeId: recipe.id, servings: 1 }],
        products: [{ day: 1, mealType: 'Breakfast', productId: product.id, amount: 200, expectedUnit: 'G', expectedRevision: 0 }],
    };
    const proposal = await preview;
    expect(proposal.postDataJSON()).toEqual(draft);
    const save = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/meal-plans'));
    await editor.getByRole('button', { name: 'Create plan', exact: true }).click();
    const confirmation = await save;
    expect(confirmation.postDataJSON()).toEqual({ ...draft, expectedRevision: plan.revision });
    await expect(page).toHaveURL(`/meal-plans/${planId}`);
    await expect(page.locator('fd-plan-week')).toContainText('Greek yogurt');
    await expect(page.locator('fd-plan-week')).toContainText('510');
    await page.locator('fd-plan-week button').first().click();
    await expect(page.locator('fd-meal-plan-detail-days')).toContainText('200 g');
    await expect(page.locator('fd-plan-totals')).toContainText('510');
});

test('copies a product to a free day in the Russian mobile builder', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
    await openCatalogAsync(page, 'ru');
    const create = page.getByRole('button', { name: 'Создать план', exact: true });
    await expect(create).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('catalog-ru.png') });
    await create.click();
    const editor = page.locator('fd-meal-plan-builder-page');
    const breakfast = editor.locator('fd-builder-slot').first();
    await breakfast.getByRole('button', { name: 'Продукт', exact: true }).click();
    await page.getByRole('listitem').filter({ hasText: 'Greek yogurt' }).click();
    await editor.getByRole('button', { name: 'Копировать день' }).click();
    await page.getByRole('menuitem', { name: 'День 5' }).click();
    await expect(editor.getByRole('heading', { name: 'День 5' })).toBeVisible();
    await expect(breakfast.locator('input').first()).toHaveValue('100');
    await breakfast.locator('input').first().fill('200');
    await expect(breakfast).toContainText('190');
    await page.screenshot({ path: testInfo.outputPath('mobile-ru.png') });
    await editor.getByRole('button', { name: /День 1,/u }).click();
    await expect(breakfast.locator('input').first()).toHaveValue('100');
    await expect(editor.getByRole('button', { name: 'Проверить план' })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE_WIDTH);
});

async function installActivePlanAsync(page: Page, language = 'en'): Promise<void> {
    const date = '2026-04-20';
    await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
    await installMealPlanApiAsync(page, language);
    const activePlan = { ...plan, startDate: date, isActive: true };
    await page.route('**/api/v1/meal-plans/active', async route => route.fulfill({ json: activePlan }));
    await page.route(`**/api/v1/meal-plans/${planId}`, async route => route.fulfill({ json: activePlan }));

    const recipeEntry = {
        mealId: 'b4f9cf1b-fc5c-4c7e-b3a8-152ad875b748',
        canRemoveFromPlan: false,
        planMealId,
        recipeId: recipe.id,
        date,
        servings: 1,
        revision: 'b'.repeat(REVISION_LENGTH),
        caloriesPerServing: 320,
        proteinsPerServing: 12,
        fatsPerServing: 9,
        carbsPerServing: 46,
    };
    const productEntry = {
        mealId: 'fdeea252-07c7-4671-b682-84b258a620a7',
        canRemoveFromPlan: true,
        planProductId,
        productId: product.id,
        date,
        amount: 200,
        unit: 'G',
        revision: 'c'.repeat(REVISION_LENGTH),
        ...productNutrition,
    };
    const updatedEntry = { ...productEntry, amount: 125, revision: 'd'.repeat(REVISION_LENGTH) };
    let logged: typeof productEntry | null = null;
    const planned = '/api/v1/meals/planned';
    await page.route(/\/api\/v1\/meals\/planned(?:\/|\?|$)/u, async route => {
        const request = route.request();
        const { pathname, searchParams } = new URL(request.url());
        if (pathname === planned && request.method() === 'GET') {
            await route.fulfill({ json: [recipeEntry] });
            return;
        }
        if (request.method() === 'GET' && pathname === `${planned}/products`) {
            expect(searchParams.get('date')).toBe(date);
            expect(searchParams.get('toDate')).toBe('2026-04-26');
            await route.fulfill({ json: logged === null ? [] : [logged] });
            return;
        }
        if (request.method() === 'POST' && pathname === `${planned}/products`) {
            expect(logged).toBeNull();
            expect(request.postDataJSON()).toEqual({
                planProductId,
                productId: product.id,
                date,
                amount: 200,
                expectedUnit: 'G',
                expectedMeasurementRevision: 4,
            });
            logged = productEntry;
            await route.fulfill({ status: 201, json: logged });
            return;
        }
        if (request.method() === 'PATCH' && pathname === `${planned}/products/${productEntry.mealId}`) {
            expect(searchParams.get('expectedRevision')).toBe(productEntry.revision);
            expect(request.postDataJSON()).toEqual({ amount: updatedEntry.amount });
            logged = updatedEntry;
            await route.fulfill({ json: logged });
            return;
        }
        expect(request.method()).toBe('DELETE');
        expect(pathname).toBe(`${planned}/${productEntry.mealId}`);
        expect(searchParams.get('expectedRevision')).toBe(updatedEntry.revision);
        logged = null;
        await route.fulfill({ status: 204 });
    });
}

test('logs, edits and removes a planned product independently of a logged recipe', async ({ page }) => {
    await installActivePlanAsync(page);
    await page.goto(`/meal-plans/${planId}`);
    const day = page.locator('fd-meal-plan-detail-days');
    const progress = day.locator('.progress');
    const recipeButton = day.getByRole('button', { name: 'Edit diary entry Roasted vegetable bowl' });
    const addProduct = day.getByRole('button', { name: 'Add to diary Greek yogurt' });
    const editProduct = day.getByRole('button', { name: 'Edit diary entry Greek yogurt' });
    const dialog = page.locator('fd-plan-product-entry-dialog');
    const amount = dialog.locator('input');
    await expect(progress).toContainText('1 of 2');
    await expect(recipeButton).toBeEnabled();
    await addProduct.click();
    await expect(amount).toHaveValue('200');
    await dialog.getByRole('button', { name: 'Log meal', exact: true }).click();
    await expect(progress).toContainText('2 of 2');

    await editProduct.click();
    await amount.fill('125');
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(day).toContainText('Logged · 125 g');
    await page.reload();
    await expect(progress).toContainText('2 of 2');
    await editProduct.click();
    await expect(amount).toHaveValue('125');
    const remove = dialog.getByRole('button', { name: 'Remove from diary', exact: true });
    await remove.click();
    await remove.click();
    await expect(progress).toContainText('1 of 2');
    await page.reload();
    await expect(progress).toContainText('1 of 2');
    await expect(addProduct).toBeEnabled();
    await expect(recipeButton).toBeEnabled();
    await recipeButton.click();
    const savedRecipe = page.locator('fd-plan-entry-dialog');
    await expect(savedRecipe.getByRole('button', { name: 'Open diary' })).toBeVisible();
    await expect(savedRecipe.getByRole('button', { name: 'Remove from diary' })).toHaveCount(0);
});

test('confirms a planned product in the Russian mobile diary dialog', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: PHONE_WIDTH, height: 800 });
    await installActivePlanAsync(page, 'ru');
    await page.goto(`/meal-plans/${planId}`);
    const day = page.locator('fd-meal-plan-detail-days');
    await day.getByRole('button', { name: 'Добавить в дневник Greek yogurt' }).click();
    const dialog = page.locator('fd-plan-product-entry-dialog');
    const log = dialog.getByRole('button', { name: 'В дневник', exact: true });
    await expect(dialog.locator('input')).toHaveValue('200');
    await expect(log).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('product-ru.png') });
    await log.click();
    await expect(day.locator('.progress')).toContainText('2 из 2');
    await expect(day.getByRole('button', { name: 'Изменить запись Greek yogurt' })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE_WIDTH);
    await page.screenshot({ path: testInfo.outputPath('completed-ru.png') });
});
