import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const date = '2026-12-27';
const touchTarget = 44;
const macroCount = 3;
const created = 201;
const half = 0.5;
const quarter = 0.25;
const threeQuarters = 0.75;
const recipeId = fixtureUuid('catalog-bowl');
const summary = {
    nutrition: [
        {
            dateFrom: `${date}T00:00:00Z`,
            dateTo: `${date}T23:59:59Z`,
            totalCalories: 1550,
            totalProteins: 96,
            totalFats: 50,
            totalCarbs: 140,
            totalFiber: 15,
            averageProteins: 96,
            averageFats: 50,
            averageCarbs: 140,
            averageFiber: 15,
        },
    ],
    days: [{ date, calorieGoal: 2000, proteinGoal: 120, fatGoal: 70, carbGoal: 230, waterByTimeMl: [0, 0, 0, 0, 0], meals: [] }],
    weight: [],
    waist: [],
};

function recipePage(snack: boolean, language: string, saved: boolean): object {
    const suggestion = snack
        ? { recommendedPortions: half, alternatePortions: 1, portionGroup: 'balanced', portionReason: 'snack', alternateReason: 'standard' }
        : { recommendedPortions: 1, alternatePortions: half, portionGroup: 'protein', portionReason: 'standard', alternateReason: 'snack' };
    const recipe = {
        id: recipeId,
        language,
        name: language === 'ru' ? 'Курица с рисом' : 'Chicken and rice',
        category: 'main_courses',
        servings: 2,
        servingRevision: 'catalog-v1',
        totalCalories: 800,
        totalProteins: 48,
        totalFats: 24,
        totalCarbs: 98,
        missingIngredientCount: 0,
        images: [],
        steps: [],
        ...(saved
            ? {
                  recommendedPortions: quarter,
                  alternatePortions: null,
                  portionGroup: 'protein',
                  portionReason: 'calories',
                  alternateReason: null,
              }
            : suggestion),
    };
    return { data: [recipe], page: 1, limit: 20, totalItems: 1, totalPages: 1 };
}

async function installCatalogAsync(page: Page, language: string): Promise<void> {
    await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
    const session = await installClientAuthApiAsync(page, userFixture({ language, timeZoneId: 'UTC' }));
    session.authenticated = true;
    // Load the client shell at the catalog URL so only the browser requests data from the Playwright fixtures.
    await page.route('**/explore?*', async route => {
        await route.continue({ url: new URL('/recipes', route.request().url()).href });
    });
    let saved = false;
    const after = {
        ...summary,
        nutrition: summary.nutrition.map(day => ({ ...day, totalCalories: 1850, totalProteins: 114, totalFats: 59, totalCarbs: 176.75 })),
    };
    await page.route('**/api/v1/statistics/summary**', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), saved ? after : summary)),
    );
    await page.route('**/api/v1/meals', async route => {
        const request = route.request();
        expect(request.method()).toBe('POST');
        expect(request.headers()['idempotency-key']).toBeTruthy();
        expect(request.postDataJSON()).toMatchObject({
            mealType: 'SNACK',
            items: [{ recipeId, amount: threeQuarters, expectedRecipeRevision: 'catalog-v1' }],
        });
        expect(saved).toBe(false);
        saved = true;
        const mealId = fixtureUuid('catalog-meal');
        const meal = {
            id: mealId,
            date: `${date}T12:00:00Z`,
            mealType: 'SNACK',
            isNutritionAutoCalculated: true,
            totalCalories: 300,
            totalProteins: 18,
            totalFats: 9,
            totalCarbs: 36.75,
            totalFiber: 0,
            totalAlcohol: 0,
            items: [
                { id: fixtureUuid('catalog-line'), mealId, recipeId, amount: threeQuarters, recipeServings: 2, recipeTotalCalories: 800 },
            ],
        };
        await route.fulfill(jsonFixture(contract, 'POST', request.url(), meal, created));
    });
    const empty = { data: [], page: 1, limit: 20, totalItems: 0, totalPages: 0 };
    for (const [path, data] of [
        ['/api/v1/features', { enabledFeatures: [] }],
        ['/api/v1/favorite-recipes/page', empty],
        ['/api/v1/recipes/public/categories', []],
        ['/api/v1/recipes/public', empty],
    ] as const) {
        await page.route(
            url => url.pathname === path,
            async route => route.fulfill(jsonFixture(contract, 'GET', path, data)),
        );
    }
    await page.route('**/api/v1/recipes/public/search', async route => {
        const request = route.request();
        const body: unknown = request.postDataJSON();
        expect(request.method()).toBe('POST');
        expect(body).toMatchObject({
            smartPortions: true,
            snackCalories: 200,
            ...(saved ? { remainingCalories: 150, remainingProtein: 6 } : { remainingCalories: 450, remainingProtein: 24 }),
        });
        const snack = typeof body === 'object' && body !== null && 'snack' in body && body.snack === true;
        await route.fulfill(jsonFixture(contract, 'POST', request.url(), recipePage(snack, language, saved)));
    });
}

async function expectFitsAsync(locator: Locator): Promise<void> {
    await expect(locator).toBeVisible();
    expect(await locator.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
}

async function captureAsync(page: Page, name: string): Promise<void> {
    const path = test.info().outputPath(`${name}.png`);
    await page.screenshot({ path });
    await test.info().attach(name, { path, contentType: 'image/png' });
}

function observeErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') {
            errors.push(message.text());
        }
    });
    return errors;
}

for (const scenario of [
    { language: 'ru', viewport: { width: 320, height: 760 }, hasTouch: true },
    { language: 'en', viewport: { width: 1440, height: 900 }, hasTouch: false },
]) {
    test.describe(`catalog smart portions at ${scenario.viewport.width}px`, () => {
        const { language, viewport, hasTouch } = scenario;
        const ru = language === 'ru';
        const dinner = ru ? 'Ужин' : 'Dinner';
        const snack = ru ? 'Перекус до 200 ккал' : 'Snack up to 200 kcal';
        const savedSnack = ru ? 'Перекус до 150 ккал' : 'Snack up to 150 kcal';
        test.use({ viewport, hasTouch, locale: language, timezoneId: 'UTC', serviceWorkers: 'block' });

        test('switches to a snack, keeps a manual quarter step and resets to the dinner suggestion', async ({ page }) => {
            const errors = observeErrors(page);
            await installCatalogAsync(page, language);
            await page.goto('/explore?meal=DINNER');
            const balance = page.locator('fd-catalog-balance');
            const picker = balance.locator('fd-ui-select button');
            const card = page.locator('fd-public-recipe-card');
            await expect(picker).toHaveText(dinner);
            await expect(card.locator('.catalog-portion')).toHaveText(ru ? '1 порция' : '1 serving');
            await expect(card.locator('.catalog-calories')).toContainText('400');
            if (hasTouch) {
                expect(await picker.evaluate(button => button.getBoundingClientRect().height)).toBeGreaterThanOrEqual(touchTarget);
                await picker.tap();
            } else {
                await picker.press('Enter');
            }
            await page.getByRole('option', { name: snack, exact: true }).click();
            await expect(page).toHaveURL(url => url.searchParams.get('meal') === 'SNACK');
            await expect(picker).toHaveText(snack);
            await expect(card.locator('.catalog-portion')).toHaveText(ru ? '½ порции' : '½ serving');
            await expect(card.locator('.catalog-calories')).toContainText('200');
            await expectFitsAsync(balance.locator('.catalog-balance'));
            await expectFitsAsync(picker.locator('.fd-ui-select__value'));
            await expectFitsAsync(card.locator('.catalog-portion'));
            await captureAsync(page, `catalog-${language}`);
            const add = card.locator('.catalog-add button');
            await expect(add).toHaveAccessibleName(ru ? 'Выбрать порцию и добавить в дневник' : 'Choose a serving and add to diary');
            if (hasTouch) {
                await add.tap();
            } else {
                await add.press('Enter');
            }
            const dialog = page.locator('fd-catalog-portion');
            const count = dialog.locator('.step strong');
            await expect(dialog.locator('fd-ui-select button')).toHaveText(ru ? 'Перекус' : 'Snack');
            await expect(count).toHaveText('½');
            await expect(dialog.locator('.energy strong')).toContainText('250');
            await dialog.locator('.step button').last().click();
            await expect(count).toHaveText('¾');
            await expect(dialog.locator('.nutrition > strong')).toContainText('300');
            await dialog.locator('fd-ui-select button').click();
            await page.getByRole('option', { name: dinner, exact: true }).click();
            await expect(count).toHaveText('¾');
            const reset = dialog.locator('.reset button');
            await expect(reset).toHaveText(ru ? 'Вернуть рекомендацию · 1' : 'Use suggestion · 1');
            await expectFitsAsync(dialog.locator('.count'));
            await expectFitsAsync(dialog.locator('.nutrition'));
            await expectFitsAsync(reset);
            const row = dialog.locator('.macros strong');
            await expect(row).toHaveCount(macroCount);
            const positions = await row.evaluateAll(values => values.map(value => value.getBoundingClientRect().top));
            expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1);
            await captureAsync(page, `portion-${language}`);
            await reset.click();
            await expect(count).toHaveText('1');
            await expect(dialog.locator('.nutrition > strong')).toContainText('400');
            await expect(dialog.locator('.energy strong')).toContainText('50');
            await expect(reset).toBeHidden();
            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
            await add.click();
            await expect(count).toHaveText('½');
            await dialog.locator('.step button').last().click();
            await expect(count).toHaveText('¾');
            await dialog.locator('[fdUiDialogFooter] button').last().click();
            await expect(dialog).toBeHidden();
            await expect(card.locator('.catalog-portion')).toHaveText(ru ? '¼ порции' : '¼ serving');
            await expect(card.locator('.catalog-calories')).toContainText('100');
            await expect(picker).toHaveText(savedSnack);
            expect(errors).toEqual([]);
        });
    });
}
