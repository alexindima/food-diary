import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedProduct } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const minMobileTarget = 40;
const minDesktopTarget = 36;
const phone = { width: 390, height: 844 };
const narrow = { width: 320, height: 680 };
const wide = [
    { width: 768, height: 1024 },
    { width: 769, height: 1024 },
    { width: 820, height: 1180 },
    { width: 1024, height: 768 },
    { width: 1440, height: 960 },
];
const yogurt = {
    ...createOwnedProduct(),
    name: 'Йогурт греческий 2%',
    brand: 'Молочная ферма',
    imageUrl: '/assets/images/stubs/products/greek-yogurt-photo.webp',
    description: 'Натуральный йогурт без добавленного сахара.',
    barcode: '4601234567893',
};
const salad = {
    ...createOwnedProduct(),
    id: fixtureUuid('detail-salad'),
    name: 'Салат с курицей, помидорами черри и авокадо в медово-горчичной заправке',
    imageUrl: '/assets/images/stubs/products/chicken-avocado-salad-photo.webp',
    description: 'Куриное филе, авокадо, черри, листья салата и лёгкая заправка с мёдом и горчицей.',
    comment: 'Порция указана с учётом заправки.',
    usageCount: 1,
};
const apple = { ...createOwnedProduct(), id: fixtureUuid('detail-apple'), name: 'Яблоко зелёное', brand: null };

async function openDetailAsync(page: Page, name: string): Promise<Locator> {
    await page.locator('.product-catalog__open').filter({ hasText: name }).click();
    const dialog = page.locator('fd-product-detail');
    await expect(dialog.getByRole('heading', { name, exact: true })).toBeVisible();
    return dialog;
}

async function checkPhotoLayoutAsync(dialog: Locator, viewport: typeof phone): Promise<void> {
    const mobile = viewport.width <= phone.width;
    await expect(dialog.locator('fd-public-product-gallery .cover img')).toBeVisible();
    const geometry = await dialog.evaluate(async root => {
        await document.fonts.ready;
        const bounds = (selector: string): DOMRect => {
            const element = root.querySelector(selector);
            if (element === null) {
                throw new Error(`Missing detail element ${selector}`);
            }
            return element.getBoundingClientRect();
        };
        const panel = bounds('.fd-ui-dialog');
        const title = bounds('.product-detail__title');
        const close = bounds('.product-detail__header-row > fd-ui-button button');
        const favorite = bounds('.product-detail__favorite-btn button');
        const photo = bounds('fd-public-product-gallery .cover');
        const calories = bounds('.product-detail__hero-value');
        const macros = bounds('.product-detail__macro-summary');
        return {
            titleFits: favorite.right <= title.left + 1 && title.right <= close.left + 1,
            controlsInside: favorite.left >= panel.left - 1 && close.right <= panel.right + 1,
            target: Math.min(close.height, close.width, favorite.height, favorite.width),
            photoBesideCalories: photo.right <= calories.left + 1 && calories.top < photo.bottom && calories.bottom > photo.top,
            macrosBelowPhoto: macros.top >= photo.bottom - 1,
            macrosBesidePhoto: macros.left >= photo.right - 1,
        };
    });
    expect(geometry, `Detail at ${viewport.width}px`).toMatchObject({
        titleFits: true,
        controlsInside: true,
        photoBesideCalories: true,
        macrosBelowPhoto: mobile,
        macrosBesidePhoto: !mobile,
    });
    expect(geometry.target).toBeGreaterThanOrEqual(mobile ? minMobileTarget : minDesktopTarget);
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: phone });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Product details in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
            const data = [yogurt, salad, apple];
            await page.route('**/api/v1/favorite-products/check/*', async route => {
                await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), false));
            });
            const overview = {
                allProducts: { data, page: 1, limit: 10, totalItems: data.length, totalPages: 1 },
                recentItems: [],
                favoriteItems: [],
                favoriteTotalCount: 0,
            };
            await page.route(
                url => url.pathname === '/api/v1/products/overview',
                async route => {
                    await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview));
                },
            );
            await page.goto('/products?onlyMine=true', { waitUntil: 'domcontentloaded' });
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(page.getByRole('radio', { name: 'Мои', exact: true })).toBeChecked();
        });

        test('an editable product fits the phone with or without a photo', async ({ page }) => {
            const detail = await openDetailAsync(page, yogurt.name);
            await checkPhotoLayoutAsync(detail, phone);
            const body = detail.locator('.fd-ui-dialog__body');
            expect(await body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
            await expect(detail.getByRole('button', { name: 'Редактировать', exact: true })).toBeInViewport();
            await detail.getByRole('button', { name: 'Закрыть' }).click();
            await expect(detail).toHaveCount(0);
            const plain = await openDetailAsync(page, apple.name);
            await expect(plain.locator('fd-public-product-gallery')).toHaveCount(0);
            await expect(plain.locator('.product-detail__macro-summary')).toBeInViewport();
            await expect(plain.getByRole('button', { name: 'Добавить к приёму' })).toBeInViewport();
        });

        test('a long title leaves room for both controls and the meal action stays visible while scrolling', async ({ page }) => {
            for (const viewport of [narrow, phone, ...wide]) {
                await page.setViewportSize(viewport);
                const detail = await openDetailAsync(page, salad.name);
                await checkPhotoLayoutAsync(detail, viewport);
                const footer = detail.locator('.fd-ui-dialog__footer');
                const add = footer.getByRole('button', { name: 'Добавить к приёму' });
                await expect(add).toBeInViewport();
                if (viewport.width <= phone.width) {
                    const y = await add.evaluate(el => el.getBoundingClientRect().top);
                    const offset = await detail.locator('.fd-ui-dialog__body').evaluate(el => {
                        el.scrollTop = el.scrollHeight;
                        return el.scrollTop;
                    });
                    expect(offset).toBeGreaterThan(0);
                    await expect(detail.getByRole('button', { name: 'Скопировать и редактировать' })).toBeInViewport();
                    expect(await add.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(y);
                } else {
                    await expect(footer.getByRole('button', { name: 'Скопировать и редактировать' })).toBeInViewport();
                }
                await add.click({ trial: true });
                await detail.getByRole('button', { name: 'Закрыть' }).click();
                await expect(detail).toHaveCount(0);
            }
        });
    });
}
