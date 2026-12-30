import { expect, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedRecipe } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const touchWidth = 40;
const touchHeight = 44;
const tablet = 820;
const sidebarStart = 769;
const desktop = 1440;
const desktopColumns = 3;
const narrow = 520;
const wide = 521;
const phone = 390;
const height = 960;

async function openLibraryAsync(page: Page, style: 'classic' | 'modern'): Promise<void> {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    session.user.uiStyle = style;
    session.user.language = 'ru';
    session.user.dashboardLayout = { setupHintDismissed: true };
    const recipe = { ...createOwnedRecipe(), name: 'Боул с лососем и авокадо' };
    const overview = {
        recentItems: [recipe],
        allRecipes: { data: [recipe], page: 1, limit: 12, totalItems: 1, totalPages: 1 },
        favoriteItems: [],
        mineTotalCount: 1,
        favoriteTotalCount: 0,
    };
    await page.route('**/api/v1/recipes/overview**', async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview));
    });
    await page.goto('/recipes', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
    await expect(page.locator('fd-recipe-library-card .title')).toHaveText(recipe.name);
}

for (const style of ['modern', 'classic'] as const) {
    test.describe(`My recipes layout ${style}`, () => {
        test.use({ hasTouch: true, viewport: { width: phone, height } });

        test('adapts the grid and keeps one cooking time in the compact list', async ({ page }) => {
            await openLibraryAsync(page, style);
            const library = page.locator('fd-recipe-list-results');
            const grid = library.locator('.recipe-grid');
            const card = grid.locator('.cookbook-card');
            for (const [width, columns] of [
                [desktop, desktopColumns],
                [tablet, 2],
                [sidebarStart, 2],
                [narrow, 1],
                [wide, 1],
            ] as const) {
                await page.setViewportSize({ width, height });
                await expect
                    .poll(async () => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length))
                    .toBe(columns);
                await expect(page.locator('.recipe-search-row')).toHaveCount(width <= wide ? 1 : 0);
                const header = page.locator('.fd-page-header');
                expect(await header.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
                expect(await card.locator('.add-caption').evaluate(element => element.getClientRects().length)).toBe(1);
                if (width <= wide) {
                    const horizontal = await card.evaluate(element => {
                        const photo = element.querySelector('.cover')?.getBoundingClientRect();
                        const title = element.querySelector('.title')?.getBoundingClientRect();
                        return photo !== undefined && title !== undefined && photo.right <= title.left;
                    });
                    expect(horizontal).toBe(true);
                }
            }
            await page.locator('.recipe-views button:visible').click();
            await expect(card).toHaveClass(/compact/u);
            for (const width of [wide, phone, tablet, desktop]) {
                await page.setViewportSize({ width, height });
                await expect(card.locator('.time:visible,.inline-time:visible')).toHaveCount(1);
                await expect(card.locator('.inline-time')).toBeVisible();
            }
        });

        test('icon buttons have room for touch in both layouts', async ({ page }) => {
            await openLibraryAsync(page, style);
            for (const compact of [false, true]) {
                if (compact) {
                    await page.locator('.recipe-views button:visible').click();
                    await expect(page.locator('.cookbook-card.compact')).toBeVisible();
                }
                const targets = page.locator(
                    '.recipe-views button:visible, .recent-recipes__item fd-ui-button button, .cookbook-card .star button, .cookbook-card .actions button',
                );
                const expectedButtons = 5;
                await expect(targets).toHaveCount(expectedButtons);
                for (const target of await targets.all()) {
                    const box = await target.boundingBox();
                    expect(box?.width).toBeGreaterThanOrEqual(touchWidth);
                    expect(box?.height).toBeGreaterThanOrEqual(touchHeight);
                }
            }
        });
    });
}
