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
    id: fixtureUuid('detail-yogurt'),
    name: 'Йогурт греческий 2%',
    brand: 'Молочная ферма',
    defaultPortionAmount: 200,
    caloriesPerBase: 74,
    fatsPerBase: 2,
    carbsPerBase: 4,
    isFavorite: true,
    favoriteProductId: fixtureUuid('yogurt-favorite'),
    preferredPortionAmount: 150,
    lastPortionAmount: 170,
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
    await expect(dialog.locator('fd-public-product-gallery:visible .cover img')).toBeVisible();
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
        const photo = bounds((root.querySelector('.compact-cover')?.clientWidth ?? 0) > 0 ? '.compact-cover .cover' : '.chooser .cover');
        const amount = bounds('.portion__adjust');
        const macros = bounds('.portion__macros');
        return {
            titleFits: title.right <= favorite.left + 1 && favorite.right <= close.left + 1,
            controlsInside: favorite.left >= panel.left - 1 && close.right <= panel.right + 1,
            target: Math.min(close.height, close.width, favorite.height, favorite.width),
            compactPhoto: photo.bottom <= amount.top + 1,
            fullPhoto: photo.right <= amount.left + 1 && photo.bottom > amount.top,
            macrosBelow: macros.top >= photo.bottom - 1,
            fits:
                root.scrollWidth <= panel.width + 1 &&
                root.querySelector('.fd-ui-dialog__body')?.scrollWidth === root.querySelector('.fd-ui-dialog__body')?.clientWidth,
        };
    });
    expect(geometry, `Detail at ${viewport.width}px`).toMatchObject({
        titleFits: true,
        controlsInside: true,
        compactPhoto: mobile,
        fullPhoto: !mobile,
        macrosBelow: true,
        fits: true,
    });
    expect(geometry.target).toBeGreaterThanOrEqual(mobile ? minMobileTarget : minDesktopTarget);
}

const DATE_LENGTH = 10;
async function openCatalogAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    const session = await installClientAuthApiAsync(page, userFixture({ theme: 'light', language: 'ru', timeZoneId: 'UTC', uiStyle }));
    session.authenticated = true;
    const data = [yogurt, salad, apple];
    for (const item of data) {
        await page.route(`**/api/v1/products/${item.id}`, async route => {
            await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), item));
        });
    }
    await page.route('**/api/v1/statistics/summary**', async route => {
        const date =
            new URL(route.request().url()).searchParams.get('dateFrom')?.slice(0, DATE_LENGTH) ??
            new Date().toISOString().slice(0, DATE_LENGTH);
        const day = {
            date,
            calorieGoal: 2000,
            proteinGoal: 110,
            fatGoal: 70,
            carbGoal: 230,
            fiberGoal: 25,
            totalCalories: 1360,
            totalProteins: 64,
            totalFats: 49,
            totalCarbs: 163,
            totalFiber: 16,
            mealCount: 2,
            meals: [],
            waterByTimeMl: [],
            averageProteins: 64,
            averageFats: 49,
            averageCarbs: 163,
            averageFiber: 16,
        };
        await route.fulfill({
            json: {
                nutrition: [{ ...day, dateFrom: `${date}T00:00:00Z`, dateTo: `${date}T23:59:59Z` }],
                weight: [],
                waist: [],
                days: [day],
            },
        });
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
}

async function checkEditInDraftAsync(page: Page, detail: Locator): Promise<void> {
    const input = detail.locator('input').first();
    const submit = detail.locator('button[type=submit]');
    await page.locator('.draft-panel__open').click();
    await expect(page.locator('.quick-meal__item')).toHaveCount(1);
    await expect(page.locator('.quick-meal__meta')).toContainText('150');
    await page.locator('.quick-meal__portion button').click();
    await expect(detail.getByRole('radio', { name: 'Изменить итог' })).toBeChecked();
    await expect(input).toHaveValue('150');
    await expect(submit).toBeDisabled();
    await input.fill('120');
    await expect(detail.locator('.portion__draft strong')).toContainText('120');
    await submit.click();
    await expect(page.locator('.quick-meal__meta')).toContainText('120');
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: phone });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Product details in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => {
            await openCatalogAsync(page, uiStyle);
        });

        test('an editable product fits the phone with or without a photo', async ({ page }) => {
            const detail = await openDetailAsync(page, yogurt.name);
            await checkPhotoLayoutAsync(detail, phone);
            const body = detail.locator('.fd-ui-dialog__body');
            expect(await body.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
            await detail.locator('.product-detail__more button').click();
            await expect(page.getByRole('menuitem', { name: 'Редактировать', exact: true })).toBeInViewport();
            await page.keyboard.press('Escape');
            await detail.getByRole('button', { name: 'Закрыть' }).click();
            await expect(detail).toHaveCount(0);
            const plain = await openDetailAsync(page, apple.name);
            await expect(plain.locator('fd-public-product-gallery')).toHaveCount(0);
            await expect(plain.locator('.portion__macros')).toBeInViewport();
            await expect(plain.locator('button[type=submit]')).toBeInViewport();
        });

        test('a detail and a plus change one draft portion with the right remaining totals', async ({ page }, testInfo) => {
            const detail = await openDetailAsync(page, yogurt.name);
            const input = detail.locator('input').first();
            const submit = detail.locator('button[type=submit]');
            await expect(input).toHaveValue('150');
            await input.fill('100');
            await submit.click();
            await expect(detail).toHaveCount(0);
            for (const viewport of [narrow, phone, ...wide.slice(-1)]) {
                await page.setViewportSize(viewport);
                await page.locator('.product-catalog__add button').first().click();
                await expect(input).toHaveValue('150');
                await expect(detail.locator('.portion__draft strong')).toContainText('250');
                await expect(detail.locator('.forecast strong')).toContainText('455');
                await checkPhotoLayoutAsync(detail, viewport);
                await page.screenshot({ path: testInfo.outputPath(`draft-${viewport.width}.png`) });
                if (viewport.width <= phone.width) {
                    await detail.getByRole('button', { name: 'Закрыть' }).click();
                    await expect(detail).toHaveCount(0);
                }
            }
            await detail.getByRole('radio', { name: 'Изменить итог' }).click();
            await expect(detail.locator('.portion__draft strong')).toContainText('150');
            await expect(detail.locator('.forecast strong')).toContainText('529');
            await detail.locator('.forecast').click();
            await expect(detail.locator('.bars .proteins')).toContainText('31');
            await submit.click();
            await expect(detail).toHaveCount(0);
            await checkEditInDraftAsync(page, detail);
        });

        test('a long title leaves room for both controls and the meal action stays visible while scrolling', async ({ page }) => {
            for (const viewport of [narrow, phone, ...wide]) {
                await page.setViewportSize(viewport);
                const detail = await openDetailAsync(page, salad.name);
                await checkPhotoLayoutAsync(detail, viewport);
                const footer = detail.locator('.fd-ui-dialog__footer');
                const add = footer.getByRole('button', { name: /^Добавить /u });
                await expect(add).toBeInViewport();
                if (viewport.width <= phone.width) {
                    await detail.locator('summary').click();
                    await expect(detail.locator('fd-product-detail-summary')).toBeVisible();
                    const y = await add.evaluate(el => el.getBoundingClientRect().top);
                    const offset = await detail.locator('.fd-ui-dialog__body').evaluate(el => {
                        el.scrollTop = el.scrollHeight;
                        return el.scrollTop;
                    });
                    expect(offset).toBeGreaterThan(0);
                    expect(await add.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(y);
                }
                await detail.locator('.product-detail__more button').click();
                await expect(page.getByRole('menuitem', { name: 'Скопировать и редактировать', exact: true })).toBeInViewport();
                await page.keyboard.press('Escape');
                await add.click({ trial: true });
                await detail.getByRole('button', { name: 'Закрыть' }).click();
                await expect(detail).toHaveCount(0);
            }
        });
    });
}
