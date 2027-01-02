import { expect, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedRecipe } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const touchWidth = 40;
const touchHeight = 44;
const tablet = 820;
const groupedListStart = 768;
const sidebarStart = 769;
const desktop = 1440;
const desktopColumns = 3;
const narrow = 520;
const wide = 521;
const phone = 390;
const smallPhone = 320;
const labelStart = 360;
const railEnd = 1024;
const mobileNavHeight = 64;
const mobileNavItems = 5;
const sheetGutter = 8;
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
    test.describe(`Navigation and page header ${style}`, () => {
        test.use({ hasTouch: true, viewport: { width: phone, height } });

        test('keeps a single-line title and marks the current food page in the mobile menu', async ({ page }) => {
            await openLibraryAsync(page, style);
            const nav = page.locator('.sidebar-mobile');
            const food = nav.locator('[data-mobile-sheet="food"]');
            const create = page.getByRole('button', { name: 'Создать', exact: true });
            for (const width of [smallPhone, labelStart, phone]) {
                await page.setViewportSize({ width, height });
                await expect(nav).toHaveCSS('height', `${mobileNavHeight}px`);
                await expect(food).toHaveAttribute('aria-current', 'true');
                await expect(create).toBeVisible();
                await expect(create.locator('.fd-ui-button__label')).toBeVisible({ visible: width >= labelStart });
                if (width < labelStart) {
                    await expect(create).toHaveCSS('width', `${touchHeight}px`);
                }
                const title = page.locator('.fd-page-title');
                expect(
                    await title.evaluate(
                        element => element.clientHeight <= Math.ceil(Number.parseFloat(getComputedStyle(element).lineHeight)),
                    ),
                ).toBe(true);
                const targets = nav.locator('.sidebar-mobile__item');
                await expect(targets).toHaveCount(mobileNavItems);
                for (const item of await targets.all()) {
                    const box = await item.boundingBox();
                    expect(box?.width).toBeGreaterThanOrEqual(touchHeight);
                    expect(box?.height).toBeGreaterThanOrEqual(touchHeight);
                }
                await food.click();
                const sheet = page.locator('.sidebar-mobile__sheet');
                const selected = sheet.locator('a[aria-current="page"]');
                await expect(selected).toHaveAttribute('href', '/recipes');
                await expect(sheet).toHaveCSS('left', `${sheetGutter}px`);
                await expect(sheet).toHaveCSS('right', `${sheetGutter}px`);
                await page.keyboard.press('Escape');
                await expect(sheet).toBeHidden();
                await expect(food).toBeFocused();
            }
        });

        test('fits search beside the title with the rail and keeps tablet and desktop choices independent', async ({ page }) => {
            await openLibraryAsync(page, style);
            const panel = page.locator('aside.fd-ui-sidebar');
            const toggle = panel.locator('.fd-ui-sidebar__collapse-toggle button');
            const header = page.locator('.fd-page-header');
            for (const width of [sidebarStart, tablet, railEnd]) {
                await page.setViewportSize({ width, height });
                await expect(panel).toHaveCSS('width', '72px');
                await expect(header).toHaveCSS('display', 'grid');
                await expect(header.locator('.recipe-search')).toBeVisible();
                expect(await header.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
            }
            await page.setViewportSize({ width: railEnd + 1, height });
            await expect(panel).toHaveCSS('width', '260px');
            await toggle.click();
            await expect(panel).toHaveCSS('width', '72px');
            await page.setViewportSize({ width: tablet, height });
            await toggle.click();
            await expect(panel).toHaveCSS('width', '260px');
            await expect(header).toHaveCSS('display', 'flex');
            await page.setViewportSize({ width: desktop, height });
            await expect(panel).toHaveCSS('width', '72px');
            await page.setViewportSize({ width: tablet, height });
            await expect(panel).toHaveCSS('width', '260px');
        });
    });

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
            await page.mouse.move(0, 0);
            for (const width of [wide, phone, groupedListStart - 1, groupedListStart, tablet, desktop]) {
                await page.setViewportSize({ width, height });
                await expect(card.locator('.time:visible,.inline-time:visible')).toHaveCount(1);
                await expect(card.locator('.inline-time')).toBeVisible();
                const grouped = width >= groupedListStart;
                await expect(grouped ? grid : card).toHaveCSS('border-top-style', 'solid');
                await expect(grouped ? card : grid).toHaveCSS('background-image', 'none');
                await expect(grouped ? card : grid).toHaveCSS('box-shadow', 'none');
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
