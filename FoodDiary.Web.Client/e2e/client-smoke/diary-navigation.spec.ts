import { expect, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import {
    createClientApiResponse,
    createMeal,
    createMealItem,
    createMealsOverview,
    createUser,
    TEST_IMAGE_URLS,
} from '../support/client-api-fixtures';
import { fixtureUuid, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const today = '2026-05-07';
const earlier = '2026-04-29';
const id = fixtureUuid('diary-dinner');
const dinner = {
    ...createMeal(id, `${earlier}T11:00:00Z`, [createMealItem(fixtureUuid('rice'), id, 'Rice', TEST_IMAGE_URLS[0])]),
    revision: id,
};
const narrowWidth = 320;
const desktopWidth = 1440;
const phoneHeight = 800;
const phoneWidth = 360;
const widths = [narrowWidth, phoneWidth, desktopWidth];
const conflict = 409;
const calories = 905;

async function prepareDiaryAsync(page: Page, language = 'en'): Promise<void> {
    await page.clock.setFixedTime(new Date(`${today}T12:00:00Z`));
    await page.addInitScript(lang => {
        localStorage.setItem('fd_language', lang);
    }, language);
    const auth = await installClientAuthApiAsync(page, { ...createUser(), timeZoneId: 'UTC', language });
    auth.authenticated = true;
    await page.route('**/api/v1/**', async route => {
        const request = route.request();
        const { pathname, searchParams } = new URL(request.url());
        if (pathname.includes('/auth/') || pathname.startsWith('/api/v1/users/')) {
            await route.fallback();
            return;
        }
        if (pathname === '/api/v1/meals/overview') {
            const date = searchParams.get('diaryDate') ?? earlier;
            const data = date === earlier ? [dinner] : [];
            const summary = { date, mealCount: data.length, totalCalories: data.length * calories, calorieGoal: 2200 };
            await route.fulfill({
                json: {
                    ...createMealsOverview(),
                    datesWithMeals: data.length > 0 ? [date] : [],
                    daySummaries: [summary],
                    allMeals: { data, totalItems: data.length, totalPages: 1, page: 1, limit: 1 },
                },
            });
            return;
        }
        if (pathname === `/api/v1/favorite-meals/check/${id}`) {
            await route.fulfill({ json: false });
            return;
        }
        if (pathname === `/api/v1/meals/${id}`) {
            await route.fulfill({ json: dinner });
            return;
        }
        await route.fulfill(createClientApiResponse(api, request.method(), pathname));
    });
}

test.use({ timezoneId: 'UTC', viewport: { width: phoneWidth, height: phoneHeight } });

test('Russian diary opens the suggested date from the keyboard', async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepareDiaryAsync(page, 'ru');
    await page.goto('/meals');
    const repeat = page.getByRole('button', { name: /Повторить 29 апр/u });
    await expect(repeat).toBeVisible();
    await repeat.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('previous.png') });
    await repeat.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('Rice');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(repeat).toBeFocused();
    expect(errors).toEqual([]);
});

test('empty diary offers the previous recorded day across weeks and opens it for preview', async ({ page }, testInfo) => {
    await prepareDiaryAsync(page);
    await page.goto('/meals');
    const repeat = page.getByRole('button', { name: 'Repeat Apr 29' });
    await expect(repeat).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('empty.png'), fullPage: true });
    const source = page.waitForRequest(request => new URL(request.url()).searchParams.get('diaryDate') === earlier);
    await repeat.click();
    await source;
    await expect(page.getByRole('dialog')).toContainText('Rice');
});

test('the filtered history survives a detour through a day and the manual editor', async ({ page }) => {
    await prepareDiaryAsync(page);
    await page.goto('/meals?view=history&dateFrom=2026-04-01&search=Rice');
    await page.getByRole('button', { name: 'Open day' }).click();
    await page.getByRole('button', { name: 'Manually', exact: true }).click();
    await expect(page).toHaveURL(url => url.pathname === '/meals/add' && url.searchParams.get('manual') === '1');
    await page.locator('fd-meal-picker').getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
    await expect(page).toHaveURL(`/meals?dateFrom=${earlier}&dateTo=${earlier}`);
    await page.getByRole('radio', { name: 'History', exact: true }).click();
    await expect(page.locator('fd-diary-search input').first()).toHaveValue('Rice');
    await expect(page).toHaveURL(url => url.searchParams.get('dateFrom') === '2026-04-01');
    await expect(page.locator('fd-meal-list-history-day')).toContainText('Rice');
});

test('a late delete conflict never replaces the selected diary day', async ({ page }) => {
    await prepareDiaryAsync(page);
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    const blocked = page.waitForRequest(
        request => request.method() === 'DELETE' && new URL(request.url()).pathname === `/api/v1/meals/${id}`,
    );
    await page.route(`**/api/v1/meals/${id}**`, async route => {
        if (route.request().method() !== 'DELETE') {
            await route.fallback();
            return;
        }
        await pending;
        await route.fulfill({ status: conflict, json: { error: 'Meal.Changed' } });
    });
    await page.goto(`/meals?dateFrom=${earlier}&dateTo=${earlier}`);
    await page.locator('fd-meal-card button').first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Delete meal?', exact: true });
    await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
    await blocked;
    const dates: Array<string | null> = [];
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.pathname === '/api/v1/meals/overview') {
            dates.push(url.searchParams.get('diaryDate'));
        }
    });
    const nextDay = '2026-04-30';
    await page.locator('fd-diary-week .day').filter({ hasText: '30' }).click();
    const empty = page.locator('fd-meal-list-day .meal-list__empty-state');
    await expect(empty).toBeVisible();
    release();
    await expect(page.getByText(/changed or was deleted/iu).first()).toBeVisible();
    await expect(empty).toBeVisible();
    expect(dates).toEqual([nextDay]);
});

for (const width of widths) {
    test(`Russian diary history keeps all actions in one row at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: phoneHeight });
        await prepareDiaryAsync(page, 'ru');
        await page.goto('/meals?view=history&search=Rice');
        const history = page.locator('fd-meal-list-history-day');
        const footer = history.locator('.footer');
        await expect(footer.getByRole('button', { name: 'Повторить день' })).toBeVisible();
        const filters = page.locator('fd-diary-search .fd-ui-select__value');
        await expect(filters).toHaveText(['За всё время', 'Все приёмы']);
        await page.evaluate(async () => document.fonts.ready.then(() => undefined));
        expect(await filters.evaluateAll(labels => labels.every(label => label.scrollWidth <= label.clientWidth))).toBe(true);
        await page.screenshot({ path: testInfo.outputPath('history.png'), fullPage: true });
        const positions = await footer
            .getByRole('button')
            .evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
        expect(new Set(positions).size).toBe(1);
        expect(await footer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        expect(await page.locator('body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    });
}
