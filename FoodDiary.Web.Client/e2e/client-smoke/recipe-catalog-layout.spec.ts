import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const date = '2026-12-26';
const narrowPhone = 320;
const phone = 390;
const widePhone = 521;
const sidebarStart = 769;
const tablet = 820;
const wideTablet = 861;
const desktop = 1440;
const desktopColumns = 3;
const height = 850;
const touchWidth = 40;
const touchHeight = 44;
const summary = {
    nutrition: [
        {
            dateFrom: `${date}T00:00:00Z`,
            dateTo: `${date}T23:59:59Z`,
            totalCalories: 1342,
            totalProteins: 84,
            totalFats: 45,
            totalCarbs: 142,
            totalFiber: 12,
            averageProteins: 84,
            averageFats: 45,
            averageCarbs: 142,
            averageFiber: 12,
        },
    ],
    days: [{ date, calorieGoal: 2200, proteinGoal: 140, fatGoal: 78, carbGoal: 240, waterByTimeMl: [], meals: [] }],
    weight: [],
    waist: [],
};

function recipePage(matched: boolean): object {
    const names = ['Боул с лососем и авокадо', 'Салат с курицей, авокадо и помидорами черри', 'Запеканка', 'Омлет', 'Паста', 'Сырники'];
    const data = names.map(name => ({
        id: fixtureUuid(name),
        name,
        category: 'main_courses',
        prepTime: 15,
        images: [],
        steps: [],
        servings: 1,
        totalCalories: 490,
        totalProteins: 24,
        totalFats: 18,
        totalCarbs: 58,
        missingIngredientCount: 0,
        ...(matched ? { recommendedPortions: 1, portionGroup: 'balanced' } : {}),
    }));
    return { data, page: 1, limit: 20, totalItems: data.length, totalPages: 1 };
}

async function openCatalogAsync(page: Page, uiStyle: 'modern' | 'classic', pending?: Promise<void>): Promise<void> {
    await page.clock.setFixedTime(new Date(`${date}T18:00:00Z`));
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
    session.authenticated = true;
    // Use the client shell so public SSR cannot fetch the catalog before Playwright's API fixtures.
    await page.route('**/explore?*', async route => {
        const response = await route.fetch({ url: new URL('/recipes', route.request().url()).href });
        await route.fulfill({ response });
    });
    const categories = '/api/v1/recipes/public/categories';
    await page.route(`**${categories}**`, async route => route.fulfill(createClientApiResponse(contract, 'GET', categories)));
    await page.route('**/api/v1/favorite-recipes/lookup**', async route => {
        const url = new URL(route.request().url());
        expect(url.searchParams.getAll('recipeIds')).toContain(fixtureUuid('Омлет'));
        await route.fulfill(jsonFixture(contract, 'GET', url.href, []));
    });
    await page.route('**/api/v1/statistics/summary**', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), summary)),
    );
    await page.route(
        url => url.pathname === '/api/v1/recipes/public',
        async route => {
            await pending;
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), recipePage(false)));
        },
    );
    await page.route('**/api/v1/recipes/public/search', async route =>
        route.fulfill(jsonFixture(contract, 'POST', route.request().url(), recipePage(true))),
    );
    await page.goto(pending !== undefined ? '/explore?match=0' : '/explore?meal=DINNER', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
    await expect(page.locator('.balance-values')).toBeVisible();
}

async function gridLayoutAsync(grid: Locator, width: number): Promise<{ top: number; rowHeight: number }> {
    // Angular moves the search template between slots after the viewport media query changes.
    const slot = width < sidebarStart ? 'fd-page-body' : 'fd-page-header';
    await expect(grid.page().locator(`${slot} .catalog-search`)).toBeVisible();
    return grid.evaluate(async element => {
        await document.fonts.ready;
        const card = element.querySelector('.catalog-card');
        if (card === null) {
            throw new Error('Catalog grid has no first row');
        }
        return { top: element.getBoundingClientRect().top, rowHeight: card.getBoundingClientRect().height };
    });
}

for (const style of ['modern', 'classic'] as const) {
    test.describe(`Recipe catalog layout ${style}`, () => {
        test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: desktop, height } });

        test('shows the selected favorites color and restores it when toggled by keyboard', async ({ page }) => {
            await openCatalogAsync(page, style);
            const favorites = page.locator('fd-page-header button[aria-pressed]');
            await expect(favorites).toHaveAttribute('aria-pressed', 'false');
            const color = await favorites.evaluate(element => getComputedStyle(element).color);
            await favorites.focus();
            await page.keyboard.press('Space');
            await expect(favorites).toHaveAttribute('aria-pressed', 'true');
            await expect(favorites).not.toHaveCSS('color', color);
            await expect(favorites).toBeFocused();
            await page.keyboard.press('Enter');
            await expect(favorites).toHaveAttribute('aria-pressed', 'false');
            await expect(favorites).toHaveCSS('color', color);
        });

        test('keeps the top and first row stable while loading without smart portions', async ({ page }) => {
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            const grid = page.locator('.catalog-grid');
            const before = new Map<number, Awaited<ReturnType<typeof gridLayoutAsync>>>();
            try {
                await openCatalogAsync(page, style, pending);
                await expect(grid.locator('fd-public-recipe-card-skeleton').first()).toBeVisible();
                for (const width of [narrowPhone, phone, sidebarStart, tablet, desktop]) {
                    await page.setViewportSize({ width, height });
                    before.set(width, await gridLayoutAsync(grid, width));
                }
            } finally {
                release();
            }
            await expect(grid.locator('fd-public-recipe-card .catalog-result').first()).toBeVisible();
            for (const [width, loading] of before) {
                await page.setViewportSize({ width, height });
                const loaded = await gridLayoutAsync(grid, width);
                expect(Math.abs(loading.top - loaded.top), `Grid position at ${width}px`).toBeLessThanOrEqual(1);
                expect(Math.abs(loading.rowHeight - loaded.rowHeight), `First row at ${width}px`).toBeLessThanOrEqual(1);
            }
        });

        test('keeps cards and touch actions usable across phone, tablet and desktop widths', async ({ page }) => {
            await openCatalogAsync(page, style);
            const grid = page.locator('.catalog-grid');
            const card = grid.locator('fd-public-recipe-card').first();
            await expect(page.locator('.meal-picker')).toBeVisible();
            await expect(card.locator('.catalog-portion')).toBeVisible();
            for (const [width, columns] of [
                [phone, 1],
                [widePhone, 1],
                [tablet, 2],
                [wideTablet, 2],
                [desktop, desktopColumns],
            ] as const) {
                await page.setViewportSize({ width, height });
                await expect
                    .poll(async () => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length))
                    .toBe(columns);
                const target = await page.locator('.catalog-balance').evaluate(element => getComputedStyle(element).backgroundImage);
                expect(target.includes('recipe-target.svg')).toBe(width === desktop);
                if (columns === 1) {
                    const horizontal = await card.evaluate(element => {
                        const photo = element.querySelector('.catalog-cover')?.getBoundingClientRect();
                        const title = element.querySelector('.catalog-card-link')?.getBoundingClientRect();
                        return photo !== undefined && title !== undefined && photo.right <= title.left;
                    });
                    expect(horizontal).toBe(true);
                }
                for (const selector of ['.catalog-favorite button', '.catalog-add button']) {
                    const box = await card.locator(selector).boundingBox();
                    expect(box?.width).toBeGreaterThanOrEqual(touchWidth);
                    expect(box?.height).toBeGreaterThanOrEqual(touchHeight);
                }
            }
        });
    });
}
