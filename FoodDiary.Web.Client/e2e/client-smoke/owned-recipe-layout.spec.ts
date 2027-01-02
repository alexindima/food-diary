import { expect, type Locator, type Page, test } from '@playwright/test';

import type { RecipeHttpResponse } from '../../src/app/shared/api/sdk/generated/model/recipe-http-response';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createOwnedRecipe, TEST_IMAGE_URLS } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const touchHeight = 44;
const desktop = 1440;
const viewports = [
    { width: 320, height: 680 },
    { width: 390, height: 844 },
    { width: 820, height: 1180 },
    { width: desktop, height: 960 },
];
const cover = { imageAssetId: fixtureUuid('granola-cover'), imageUrl: TEST_IMAGE_URLS[0] };
const serving = { imageAssetId: fixtureUuid('granola-serving'), imageUrl: TEST_IMAGE_URLS[1] };
const recipe = {
    ...createOwnedRecipe(),
    id: fixtureUuid('granola-recipe'),
    name: 'Гранола с йогуртом и ягодами',
    cookedWeightGrams: 560,
    ...cover,
    images: [cover, serving],
    steps: [
        {
            id: fixtureUuid('mix'),
            stepNumber: 1,
            title: 'Подготовьте гранолу',
            instruction: 'Смешайте овсяные хлопья, миндаль, мёд и корицу. Распределите смесь тонким слоем на противне.',
            ...cover,
            ingredients: ['Хлопья', 'Миндаль', 'Мёд', 'Корица'].map(productName => ({
                id: fixtureUuid(`ingredient-${productName}`),
                productId: fixtureUuid(productName),
                productName,
                productBaseUnit: 'G',
                productBaseAmount: 100,
                amount: 20,
            })),
        },
        {
            id: fixtureUuid('bake'),
            stepNumber: 2,
            title: 'Запеките до золотистого цвета',
            instruction: 'Поставьте противень в духовку на 20 минут.',
            ingredients: [],
        },
    ],
} satisfies RecipeHttpResponse;

async function openRecipeAsync(page: Page, style: 'modern' | 'classic'): Promise<Locator> {
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    session.user.uiStyle = style;
    session.user.language = 'ru';
    session.user.dashboardLayout = { setupHintDismissed: true };
    const overview = {
        recentItems: [],
        allRecipes: { data: [recipe], page: 1, limit: 12, totalItems: 1, totalPages: 1 },
        favoriteItems: [],
        mineTotalCount: 1,
        favoriteTotalCount: 0,
    };
    await page.route('**/api/v1/recipes/overview**', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview)),
    );
    await page.route(
        url => url.pathname === `/api/v1/recipes/${recipe.id}`,
        async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), recipe)),
    );
    for (const { imageAssetId, imageUrl } of recipe.images) {
        await page.route(
            url => url.pathname === `/api/v1/images/${imageAssetId}/content`,
            async route => route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { dataUrl: imageUrl })),
        );
    }
    await page.goto('/recipes', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
    await page.locator('fd-recipe-library-card button.title').click();
    const detail = page.locator('fd-recipe-detail');
    await expect(detail.locator('h2')).toHaveText(recipe.name);
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    return detail;
}

async function checkWidthAsync(detail: Locator): Promise<void> {
    const regions = detail.locator('.fd-ui-dialog__body, .portion-control:visible, .recipe-detail__header, .recipe-detail__actions');
    const overflow = await regions.evaluateAll(elements =>
        elements.filter(element => element.scrollWidth > element.clientWidth + 1).map(element => element.getAttribute('class')),
    );
    expect(overflow).toEqual([]);
    expect(await detail.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

async function checkIngredientsAsync(page: Page, detail: Locator): Promise<void> {
    await checkWidthAsync(detail);
    await detail.getByRole('radio', { name: 'Ингредиенты' }).click();
    const ingredients = detail.getByRole('region', { name: 'Ингредиенты' });
    const gallery = ingredients.locator('.gallery-cover');
    await expect(gallery.locator('.gallery-counter')).toHaveText('1 / 2');
    await expect(ingredients.locator('.gallery-thumbs')).toHaveCount(0);
    await gallery.click();
    const viewer = page.locator('fd-ui-image-preview-dialog');
    await expect(viewer).toContainText('1 / 2');
    await viewer.press('ArrowRight');
    await expect(viewer).toContainText('2 / 2');
    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);

    const first = ingredients.locator('.recipe-detail__list-row').first();
    const label = first.locator('label');
    await expect(label).toBeVisible();
    const target = await label.boundingBox();
    const row = await first.boundingBox();
    expect(target?.height).toBeGreaterThanOrEqual(touchHeight);
    expect(row?.height).toBeLessThanOrEqual(touchHeight + 1);
    await checkWidthAsync(detail);
    await ingredients.locator('.portion-control button').last().click();
    await expect(first.locator('strong')).toContainText('30');
    await label.click();
    await expect(first.locator('input')).toBeChecked();
}

async function checkStepAsync(detail: Locator, withPhoto: boolean): Promise<void> {
    const step = detail.locator('.recipe-cook-mode');
    if (withPhoto) {
        await expect(step.locator('.recipe-cook-mode__image')).toBeVisible();
    } else {
        await expect(step.locator('.recipe-cook-mode__photos')).toBeHidden();
    }
    const layout = await step.evaluate(el => {
        const bounds = (selector: string): DOMRect => {
            const child = el.querySelector(selector);
            if (child === null) {
                throw new Error(`Missing cooking element ${selector}`);
            }
            return child.getBoundingClientRect();
        };
        const text = bounds('.recipe-cook-mode__step');
        const image = el.querySelector('.recipe-cook-mode__image')?.getBoundingClientRect();
        const controls = el.querySelectorAll('.recipe-cook-mode__actions button');
        const [back, next] = [...controls].map(button => button.getBoundingClientRect());
        return {
            beside: image !== undefined && image.left >= text.right && Math.abs(image.top - text.top) <= 1,
            square: image !== undefined && Math.abs(image.height - image.width) <= 1,
            full: Math.abs(text.width - el.getBoundingClientRect().width) <= 1,
            oneGap:
                Math.abs(text.top - bounds('.recipe-cook-mode__progress-row').bottom - Number.parseFloat(getComputedStyle(el).rowGap)) <= 1,
            oneRow: back !== undefined && next !== undefined && back.right <= next.left && Math.abs(back.top - next.top) <= 1,
        };
    });
    expect(layout).toEqual({ beside: withPhoto, square: withPhoto, full: !withPhoto, oneGap: true, oneRow: true });
    await checkWidthAsync(detail);
}

for (const style of ['modern', 'classic'] as const) {
    for (const viewport of viewports) {
        test.describe(`Owned recipe in ${style} at ${viewport.width}px`, () => {
            test.use({ viewport, hasTouch: viewport.width < desktop, locale: 'ru', serviceWorkers: 'block' });

            test('keeps gallery, ingredients and cooking controls usable with and without step photos', async ({ page }) => {
                const detail = await openRecipeAsync(page, style);
                await checkIngredientsAsync(page, detail);
                await detail.getByRole('radio', { name: 'Готовка' }).click();
                const first = detail.locator('fd-recipe-cooking-checklist li').first();
                await expect(first.locator('label')).toContainText('Подготовьте гранолу');
                await expect(first.locator('label')).toBeVisible();
                const target = await first.locator('label').boundingBox();
                expect(target?.height).toBeGreaterThanOrEqual(touchHeight);
                await first.locator('label').click();
                await expect(first.locator('input')).toBeChecked();
                await detail.getByRole('button', { name: 'Пошаговый режим' }).click();
                await expect(detail.locator('.recipe-cook-mode__progress-row input')).toBeChecked();
                await checkStepAsync(detail, true);
                await detail.locator('.recipe-cook-mode__photo').click();
                const viewer = page.locator('fd-ui-image-preview-dialog');
                await expect(viewer).toBeVisible();
                await page.keyboard.press('Escape');
                await expect(viewer).toHaveCount(0);
                await detail.getByRole('button', { name: 'Далее', exact: true }).click();
                await expect(detail.locator('.recipe-cook-mode__title')).toHaveText('Запеките до золотистого цвета');
                await checkStepAsync(detail, false);
                await detail.getByRole('button', { name: 'Назад', exact: true }).click();
                await expect(detail.locator('.recipe-cook-mode__title')).toHaveText('Подготовьте гранолу');
            });
        });
    }
}
