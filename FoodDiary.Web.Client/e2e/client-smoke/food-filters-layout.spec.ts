import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse, createOwnedRecipe } from '../support/client-api-fixtures';
import { installRecipePickerAsync } from '../support/ingredient-picker';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const narrow = 320;
const phone = 390;
const tablet = 820;
const desktop = 1440;
const height = 844;

async function installFiltersApiAsync(page: Page): Promise<void> {
    await page.route(/\/api\/v1\/(?:goals|meal-plans(?:\/active)?|products(?:\/overview)?)(?:\?|$)/u, async route =>
        route.fulfill(createClientApiResponse(api, 'GET', new URL(route.request().url()).pathname)),
    );
    await installRecipePickerAsync(page, api, createOwnedRecipe());
}

async function expectLayoutAsync(page: Page, dialog: Locator): Promise<void> {
    const groups = dialog.getByRole('radiogroup');
    await expect(groups).toHaveCount(2);
    const bounds = dialog.locator('fd-ui-input').filter({ hasText: /(?:От|До), ккал/u });
    await expect(bounds).toHaveCount(2);
    for (const width of [narrow, phone, tablet, desktop]) {
        await page.setViewportSize({ width, height });
        const rows = await groups.evaluateAll(elements =>
            elements.map(group => new Set(Array.from(group.querySelectorAll('button'), button => button.getBoundingClientRect().top)).size),
        );
        expect(rows, `Toggle rows at ${width}px`).toEqual([1, 1]);
        const [from, to, panel] = await Promise.all([bounds.first().boundingBox(), bounds.last().boundingBox(), dialog.boundingBox()]);
        if (from === null || to === null || panel === null) {
            throw new Error(`Missing calorie bounds at ${width}px`);
        }
        expect(from.y).toBeCloseTo(to.y, 0);
        expect(from.x + from.width).toBeLessThan(to.x);
        const labels = bounds.locator('label');
        await expect(labels).toHaveCount(2);
        const clipped = await labels.evaluateAll(elements => elements.some(label => label.scrollWidth > label.clientWidth + 1));
        expect(clipped, `Clipped calorie labels at ${width}px`).toBe(false);
        if (width >= phone) {
            expect(from.x - panel.x).toBeCloseTo(panel.x + panel.width - to.x - to.width, 0);
        }
    }
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: { width: phone, height } });

for (const uiStyle of ['modern', 'classic'] as const) {
    for (const kind of ['product', 'recipe'] as const) {
        test(`${kind} picker filters fit, validate and retain the applied range in ${uiStyle}`, async ({ page }) => {
            const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
            session.authenticated = true;
            await installFiltersApiAsync(page);
            await page.goto('/meal-plans/new');
            const slot = page.locator('fd-builder-slot').first();
            await slot.getByRole('button', { name: kind === 'product' ? 'Продукт' : 'Рецепт', exact: true }).click();
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const filters = page.locator('fd-item-select-dialog').getByRole('button', { name: /Фильтры/u });
            await filters.click();
            const dialog = page.locator(`fd-${kind}-list-filters-dialog .fd-ui-dialog`);
            const title = dialog.getByRole('heading', { name: kind === 'recipe' ? 'Калорийность порции' : 'Калорийность', exact: true });
            await expect(title).toBeVisible();
            await expectLayoutAsync(page, dialog);
            await page.setViewportSize({ width: phone, height });
            const from = dialog.getByLabel('От, ккал', { exact: true });
            const to = dialog.getByLabel('До, ккал', { exact: true });
            const apply = dialog.getByRole('button', { name: 'Применить' });
            await expect(from).toHaveAttribute('min', '0');
            await expect(to).toHaveAttribute('min', '0');
            const initialHeight = await dialog.evaluate(element => element.clientHeight);
            await from.fill('500');
            await to.fill('100');
            expect(await dialog.evaluate(element => element.clientHeight)).toBe(initialHeight);
            await apply.click();
            await expect(dialog.getByRole('alert')).toHaveCount(1);
            await expect(to).toHaveAttribute('aria-invalid', 'true');
            await from.fill('50');
            const applied = page.waitForRequest(request => {
                const url = new URL(request.url());
                return (
                    url.pathname === `/api/v1/${kind}s/overview` &&
                    url.searchParams.get('caloriesFrom') === '50' &&
                    url.searchParams.get('caloriesTo') === '100'
                );
            });
            await apply.click();
            await applied;
            await expect(dialog).toBeHidden();
            await filters.click();
            await expect(from).toHaveValue('50');
            await expect(to).toHaveValue('100');
            await expect(dialog.getByRole('alert')).toHaveCount(0);
        });
    }
}
