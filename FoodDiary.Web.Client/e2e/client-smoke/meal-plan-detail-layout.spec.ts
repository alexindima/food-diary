import { expect, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const height = 900;
const phone = 390;
const narrowDesktop = 1152;
const touchSize = 44;
const weekLength = 7;
const dayLayouts = [
    { width: phone, columns: 1 },
    { width: 820, columns: 1 },
    { width: 901, columns: 1 },
    { width: 1024, columns: 2 },
    { width: 1100, columns: 1 },
    { width: narrowDesktop, columns: 1 },
    { width: 1200, columns: 2 },
    { width: 1440, columns: 2 },
];
const weekLayouts = [
    { width: phone, columns: 1 },
    { width: 820, columns: 4 },
    { width: 1024, columns: 4 },
    { width: 1440, columns: 4 },
];
const meals = [
    { mealType: 'Breakfast', recipeName: 'Гранола с ягодами и йогуртом' },
    { mealType: 'Lunch', recipeName: 'Овощной суп с курицей' },
    { mealType: 'Snack', recipeName: 'Салат с курицей и авокадо' },
    { mealType: 'Dinner', recipeName: 'Боул с лососем и рисом' },
];
const plan = {
    id: fixtureUuid('layout-plan'),
    name: 'Сбалансированная неделя',
    dietType: 'Balanced',
    durationDays: weekLength,
    isCurated: false,
    isActive: true,
    startDate: '2026-12-21',
    days: Array.from({ length: weekLength }, (_, index) => ({
        id: fixtureUuid(`layout-day-${index}`),
        dayNumber: index + 1,
        meals: meals.map(meal => ({
            ...meal,
            id: fixtureUuid(`layout-meal-${index}-${meal.mealType}`),
            recipeId: fixtureUuid(`layout-recipe-${meal.mealType}`),
            servings: 1,
            calories: 410,
            proteins: 20,
            fats: 10,
            carbs: 60,
        })),
    })),
};

async function installPlanAsync(page: Page, pending?: Promise<void>): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-12-24T11:00:00Z'));
    await page.route('**/api/v1/meal-plans/active', async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), plan)));
    await page.route('**/api/v1/meals/planned?*', async route => route.fulfill(jsonFixture(api, 'GET', route.request().url(), [])));
    await page.route(`**/api/v1/meal-plans/${plan.id}`, async route => {
        await pending;
        await route.fulfill(jsonFixture(api, 'GET', route.request().url(), plan));
    });
    await page.goto(`/meal-plans/${plan.id}`, { waitUntil: 'domcontentloaded' });
}

type DayLayout = { width: number; cards: Array<{ x: number; width: number }> };

async function measureDayAsync(page: Page): Promise<DayLayout[]> {
    const grid = page.locator('.meal-plan-detail .body');
    const layouts: DayLayout[] = [];
    for (const { width, columns } of dayLayouts) {
        await page.setViewportSize({ width, height });
        if (width === narrowDesktop) {
            await expect(page.locator('.fd-root__viewport')).toHaveCSS('scrollbar-gutter', 'stable');
        }
        const layout = await grid.evaluate(element => {
            const cards = Array.from(element.children, child => {
                const rect = child.getBoundingClientRect();
                return { x: Math.round(rect.x), width: Math.round(rect.width) };
            });
            return {
                columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
                overflow: element.scrollWidth > element.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth,
                cards,
            };
        });
        expect(layout.columns, `Day layout at ${width}px`).toBe(columns);
        expect(layout.overflow).toBe(false);
        expect(layout.cards).toHaveLength(2);
        layouts.push({ width, cards: layout.cards });
    }
    return layouts;
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Meal plan detail layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
        });

        test('loading and active day keep the meal and totals cards aligned across the sidebar breakpoint', async ({ page }) => {
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            const skeleton = page.locator('.meal-plan-detail fd-page-skeleton');
            let loading: DayLayout[];
            try {
                await installPlanAsync(page, pending);
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(skeleton).toBeVisible();
                loading = await measureDayAsync(page);
            } finally {
                release();
            }
            await expect(skeleton).toHaveCount(0);
            await expect(page.locator('fd-meal-plan-detail-days .recipe')).toHaveCount(meals.length);
            await expect(page.locator('fd-plan-totals')).toBeVisible();
            expect(await measureDayAsync(page)).toEqual(loading);
        });

        test('compact view switch keeps touch targets and opens the weekly list, paired meals and table', async ({ page }) => {
            await installPlanAsync(page);
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const toggle = page.locator('fd-plan-navigation').getByRole('radiogroup');
            await expect(toggle.getByRole('radio', { name: 'День', exact: true })).toBeChecked();
            const targets = await toggle
                .getByRole('radio')
                .evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().height));
            expect(targets).toEqual([touchSize, touchSize]);
            await toggle.getByRole('radio', { name: 'Неделя', exact: true }).click();
            const week = page.locator('fd-plan-week');
            const rows = week.locator('button.row');
            await expect(rows).toHaveCount(weekLength);
            const contentGap = 17;
            await week.evaluate((host, gap) => {
                host.style.setProperty('--fd-space-card-content-gap', `${gap}px`);
            }, contentGap);
            for (const { width, columns } of weekLayouts) {
                await page.setViewportSize({ width, height });
                await expect(week.locator('.heading')).toBeVisible({ visible: columns === meals.length });
                await expect(week.locator('.fd-ui-card--density-flush')).toHaveCSS('padding', '0px');
                const summaryBottom = await week.locator('.summary').evaluate(element => element.getBoundingClientRect().bottom);
                const tableTop = await week.locator('.table').evaluate(element => element.getBoundingClientRect().top);
                expect(tableTop - summaryBottom, `One content gap above the table at ${width}px`).toBeCloseTo(contentGap);
                const cells = rows.first().locator('.cell');
                await expect(cells).toHaveCount(meals.length);
                const positions = await cells.evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().x)));
                expect(new Set(positions).size, `Meal columns at ${width}px`).toBe(columns);
                const overflow = await week.evaluate(
                    element => element.scrollWidth > element.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth,
                );
                expect(overflow, `Weekly overflow at ${width}px`).toBe(false);
            }
            await week.evaluate(host => {
                host.style.removeProperty('--fd-space-card-content-gap');
            });
            await rows.first().click();
            await expect(toggle.getByRole('radio', { name: 'День', exact: true })).toBeChecked();
            await expect(page.locator('fd-meal-plan-detail-days')).toBeVisible();
        });
    });
}
