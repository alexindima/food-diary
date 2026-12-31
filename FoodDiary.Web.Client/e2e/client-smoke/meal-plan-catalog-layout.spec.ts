import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const endpoint = '/api/v1/meal-plans';
const activeEndpoint = `${endpoint}/active`;
const height = 900;
const desktop = 1440;
const touchSize = 44;
const catalogSize = 3;
const heightTolerance = 5;
const layouts = [
    { width: 320, columns: 1 },
    { width: 390, columns: 1 },
    { width: 767, columns: 1 },
    { width: 768, columns: 2 },
    { width: 769, columns: 1 },
    { width: 820, columns: 2 },
    { width: 901, columns: 2 },
    { width: 1024, columns: 3 },
    { width: desktop, columns: 3 },
];
const balanced = {
    id: fixtureUuid('catalog-balanced'),
    name: 'Сбалансированная неделя',
    isCurated: true,
    dietType: 'Balanced',
    durationDays: 7,
    mealsPerDay: 4,
    totalRecipes: 28,
    averageCaloriesPerDay: 1850,
};
const saved = { ...balanced, id: fixtureUuid('catalog-saved'), sourcePlanId: balanced.id, isCurated: false, isActive: true };
const longPlan = {
    ...balanced,
    id: fixtureUuid('catalog-mediterranean'),
    name: 'Средиземноморское меню на неделю',
    dietType: 'Mediterranean',
};

async function mockPlansAsync(page: Page, active: boolean, pending?: Promise<void>): Promise<void> {
    const catalog = [
        { ...balanced, isActive: active, savedPlanId: active ? saved.id : null },
        longPlan,
        { ...balanced, id: fixtureUuid('catalog-protein'), name: 'Больше белка', dietType: 'HighProtein' },
    ];
    const personal = active ? [saved] : [];
    const { id, name, durationDays, dietType, isCurated, isActive, sourcePlanId } = saved;
    const detail = { id, name, durationDays, dietType, isCurated, isActive, sourcePlanId, days: [] };
    await page.route(`**${activeEndpoint}`, async route =>
        route.fulfill(
            active ? jsonFixture(contract, 'GET', activeEndpoint, detail) : createClientApiResponse(contract, 'GET', activeEndpoint),
        ),
    );
    await page.route(
        url => url.pathname === endpoint,
        async route => {
            const query = new URL(route.request().url()).searchParams;
            const mine = query.get('isCurated') === 'false';
            if (!mine) {
                await pending;
            }
            const data = mine ? personal : catalog;
            await route.fulfill(
                jsonFixture(contract, 'GET', endpoint, {
                    page: 1,
                    limit: Number(query.get('limit')),
                    totalPages: data.length > 0 ? 1 : 0,
                    totalItems: data.length,
                    data,
                }),
            );
        },
    );
}

async function checkHeaderAsync(page: Page): Promise<void> {
    const heading = page.getByRole('heading', { name: 'Планы питания', exact: true });
    await expect(heading).toBeVisible();
    const lines = await heading.evaluate(element => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
    });
    expect(lines).toBe(1);
    const create = page.getByRole('button', { name: 'Создать план', exact: true });
    await expect(create).toBeVisible();
    const options = page.locator('.meal-plans-list__filters').getByRole('radio');
    await expect(options).toHaveCount(2);
    for (const control of [create, options.first(), options.last()]) {
        const size = await control.evaluate(element => {
            const rect = element.getBoundingClientRect();
            return Math.min(rect.width, rect.height);
        });
        expect(size).toBeGreaterThanOrEqual(touchSize);
    }
}

async function checkCardsAsync(page: Page, cards: Locator): Promise<Map<number, number>> {
    const heights = new Map<number, number>();
    const grid = page.locator('.meal-plans-list__grid');
    for (const { width, columns } of layouts) {
        await page.setViewportSize({ width, height });
        await expect
            .poll(
                async () =>
                    grid.evaluate(root => {
                        const body = root.querySelector('.meal-plan-card__body');
                        if (body === null) {
                            throw new Error('Catalog must contain a plan card');
                        }
                        return {
                            columns: getComputedStyle(root).gridTemplateColumns.split(' ').length,
                            horizontal: getComputedStyle(body).gridTemplateColumns.split(' ').length === 2,
                            fits: root.scrollWidth <= root.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth,
                        };
                    }),
                { message: `Meal plan cards at ${width}px` },
            )
            .toEqual({ columns, horizontal: columns < catalogSize, fits: true });
        heights.set(width, await cards.first().evaluate(element => element.getBoundingClientRect().height));
    }
    return heights;
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: 320, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Meal plan catalog layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
        });

        test('skeletons and plans use the same columns, cover orientation and first row height across the sidebar breakpoint', async ({
            page,
        }) => {
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await mockPlansAsync(page, false, pending);
            const skeletons = page.locator('[data-skeleton="meal-plan-card"]');
            let loading: Map<number, number>;
            try {
                await page.goto('/meal-plans', { waitUntil: 'domcontentloaded' });
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(skeletons.first()).toBeVisible();
                await page.evaluate(async () => {
                    await document.fonts.ready;
                });
                loading = await checkCardsAsync(page, skeletons);
            } finally {
                release();
            }
            const cards = page.locator('article.meal-plan-card');
            await expect(cards).toHaveCount(catalogSize);
            await expect(skeletons).toHaveCount(0);
            await expect(page.getByRole('heading', { name: 'Что будем готовить?' })).toBeVisible();
            await expect(cards.getByRole('heading', { name: longPlan.name })).toBeVisible();
            const ready = await checkCardsAsync(page, cards);
            for (const [width, actual] of ready) {
                expect(Math.abs(actual - (loading.get(width) ?? 0)), `First row height at ${width}px`).toBeLessThanOrEqual(heightTolerance);
            }
        });

        test('active plan retains its destination and a single-line header with usable touch targets on the narrowest phone', async ({
            page,
        }) => {
            await mockPlansAsync(page, true);
            await page.goto('/meal-plans?catalog=1', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const first = page.locator('article.meal-plan-card').first();
            await expect(first.locator('.meal-plan-card__category--active')).toContainText('Мой план');
            await expect(first.getByRole('link')).toHaveAttribute('href', `/meal-plans/${saved.id}?catalog=1`);
            await expect(page.locator('.meal-plans-list__welcome')).toHaveCount(0);
            await checkHeaderAsync(page);
        });
    });
}
