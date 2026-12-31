import { expect, type Locator, type Page, test } from '@playwright/test';

import type { CreateWeightEntryHttpRequest } from '../../src/app/shared/api/sdk/generated/model/create-weight-entry-http-request';
import type { UpdateGoalsHttpRequest } from '../../src/app/shared/api/sdk/generated/model/update-goals-http-request';
import type { UpdateUserHttpRequest } from '../../src/app/shared/api/sdk/generated/model/update-user-http-request';
import type { UserHttpResponse } from '../../src/app/shared/api/sdk/generated/model/user-http-response';
import type { WeightEntryHttpResponse } from '../../src/app/shared/api/sdk/generated/model/weight-entry-http-response';
import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createDashboardSnapshot } from '../support/client-api-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const day = '2026-04-19';
const defaults = { dailyCalorieTarget: 2000, proteinTarget: 150, fatTarget: 65, carbTarget: 200 };
const calculated = { dailyCalorieTarget: 2122, proteinTarget: 159.15, fatTarget: 70.73, carbTarget: 212.2 };
const manual = { dailyCalorieTarget: 1800, proteinTarget: 135, fatTarget: 60, carbTarget: 180 };
const profile = { birthDate: '1994-02-18T00:00:00.000Z', gender: 'F', heightCm: 168, activityLevel: 'Moderate' };
const viewports = [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 390, height: 844 },
    { width: 320, height: 640 },
] as const;
const uiStyles = ['classic', 'modern'] as const;
const desktopStart = 768;
const created = 201;
const maxButtonHeight = 48;
const touchTargetHeight = 44;
const compactHeight = 32;
const swipeStep = 16;
const swipeDistance = 128;

function dashboardSnapshot(user: UserHttpResponse, weight: WeightEntryHttpResponse | null): Record<string, unknown> {
    return {
        ...createDashboardSnapshot(),
        dailyGoal: user.dailyCalorieTarget,
        statistics: {
            totalCalories: 0,
            averageProteins: 0,
            averageFats: 0,
            averageCarbs: 0,
            averageFiber: 0,
            proteinGoal: user.proteinTarget,
            fatGoal: user.fatTarget,
            carbGoal: user.carbTarget,
            fiberGoal: 28,
        },
        weight: {
            latest: weight === null ? null : { date: weight.date, weightKg: weight.weightKg },
            previous: null,
            desiredWeightKg: null,
        },
        dashboardLayout: user.dashboardLayout,
    };
}

async function setupAccountAsync(page: Page, mode: 'calculated' | 'manual', uiStyle: 'classic' | 'modern' = 'classic'): Promise<string[]> {
    await page.clock.setFixedTime(new Date(`${day}T12:00:00Z`));
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const auth = await installClientAuthApiAsync(
        page,
        userFixture({ language: 'ru', timeZoneId: 'Europe/Moscow', theme: 'blue', uiStyle, goalsRevision: '1', ...defaults }),
    );
    auth.authenticated = true;
    const writes: string[] = [];
    let weight: WeightEntryHttpResponse | null = null;
    await page.route('**/api/v1/dashboard?**', async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), dashboardSnapshot(auth.user, weight)));
    });
    await page.route(/\/api\/v1\/goals(?:\?|$)/u, async route => {
        const request = route.request();
        if (request.method() === 'PATCH') {
            const changes = request.postDataJSON() as UpdateGoalsHttpRequest;
            expect(new URL(request.url()).searchParams.get('expectedRevision')).toBe('1');
            const expected = mode === 'calculated' ? calculated : manual;
            expect(changes).toEqual(expected);
            writes.push('goals');
            auth.user = { ...auth.user, ...expected, goalsRevision: '2' };
        }
        const { dailyCalorieTarget, proteinTarget, fatTarget, carbTarget, goalsRevision } = auth.user;
        await route.fulfill(
            jsonFixture(contract, request.method(), request.url(), {
                dailyCalorieTarget,
                proteinTarget,
                fatTarget,
                carbTarget,
                revision: goalsRevision,
                calorieCyclingEnabled: false,
            }),
        );
    });
    await page.route(/\/api\/v1\/weight-entries(?:\?|$)/u, async route => {
        const request = route.request();
        if (request.method() === 'GET') {
            await route.fulfill(jsonFixture(contract, 'GET', request.url(), weight === null ? [] : [weight]));
            return;
        }
        const body = request.postDataJSON() as CreateWeightEntryHttpRequest;
        expect(body).toEqual({ date: `${day}T00:00:00.000Z`, weightKg: 64 });
        writes.push('weight');
        weight = { ...body, id: fixtureUuid('setup-weight'), userId: auth.user.id, revision: '1' };
        await route.fulfill(jsonFixture(contract, 'POST', request.url(), weight, created));
    });
    await page.route('**/api/v1/users/info', async route => {
        const request = route.request();
        if (request.method() === 'PATCH') {
            const update = request.postDataJSON() as UpdateUserHttpRequest;
            const expected = { ...(mode === 'calculated' ? profile : {}), dashboardLayout: { setupHintDismissed: true } };
            expect(update).toEqual(expected);
            writes.push(mode === 'calculated' ? 'profile' : 'dismiss');
            auth.user = { ...auth.user, ...expected };
        }
        await route.fulfill(jsonFixture(contract, request.method(), request.url(), auth.user));
    });
    return writes;
}

async function enterProfileAsync(page: Page): Promise<void> {
    const birth = page.locator('input#setup-birth');
    await birth.fill((await birth.getAttribute('type')) === 'date' ? '1994-02-18' : '18.02.1994');
    await page.locator('button#setup-gender').click();
    await page.getByRole('option', { name: 'Женский' }).click();
    await page.locator('input#setup-height').fill('168');
    await page.locator('button#setup-activity').click();
    await page.getByRole('option', { name: 'Умеренная' }).click();
    await expect(page.locator('button#setup-activity')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('listbox')).toBeHidden();
}

const phoneInsets = { classic: 8, modern: 6 } as const;
const cardEdges = [
    'fd-dashboard-quick-add .ai-input-bar__row',
    'fd-dashboard-setup-card .fd-ui-card',
    '.day-summary',
    '.nutrition-trend',
    '.hydration-card',
    '.weight-trend-card',
    '.tdee-card',
];

async function expectCardInsetsAsync(page: Page, inset: number): Promise<void> {
    for (const selector of cardEdges) {
        const card = page.locator(selector).first();
        await expect(card).toHaveCSS('padding-left', `${inset}px`);
        await expect(card).toHaveCSS('padding-right', `${inset}px`);
    }
    await expect(page.locator('.meal-timeline__list')).toHaveCSS('padding-left', `${inset}px`);
}

for (const uiStyle of uiStyles) {
    test(`shares the ${uiStyle} dashboard inset across cards and viewport changes`, async ({ page }) => {
        await setupAccountAsync(page, 'manual', uiStyle);
        await page.goto('/dashboard');
        const desktopInset = 12;
        for (const width of [desktopStart - 1, desktopStart, viewports[0].width]) {
            await page.setViewportSize({ width, height: viewports[0].height });
            await expectCardInsetsAsync(page, width < desktopStart ? phoneInsets[uiStyle] : desktopInset);
        }

        // Equal defaults can hide a widget that still uses an unrelated spacing token.
        const customInset = 17;
        await page.locator('.dashboard__body').evaluate((body, value) => {
            body.style.setProperty('--fd-space-dashboard-card-inset', `${value}px`);
        }, customInset);
        await expectCardInsetsAsync(page, customInset);
    });
}

test.describe('first visit on a phone', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('scrolls the dashboard when a swipe starts inside the empty energy card', async ({ page }) => {
        await setupAccountAsync(page, 'manual');
        await page.goto('/dashboard');
        const body = page.locator('fd-tdee-insight-card .tdee-card__empty');
        await expect(body).toBeVisible();
        const { x, y, top } = await body.evaluate(element => {
            element.scrollIntoView({ block: 'center', behavior: 'instant' });
            const rect = element.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, top: rect.top };
        });
        // Use a native gesture so the browser, including its scroll chaining rules, handles the swipe.
        const session = await page.context().newCDPSession(page);
        try {
            await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
            for (let dy = swipeStep; dy <= swipeDistance; dy += swipeStep) {
                await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] });
            }
            await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        } finally {
            await session.detach();
        }
        await expect.poll(async () => body.evaluate(element => element.getBoundingClientRect().top)).toBeGreaterThan(top + swipeStep);
        await expect(page).toHaveURL(/\/dashboard/u);
    });

    test('keeps a full touch target around the compact setup action', async ({ page }) => {
        await setupAccountAsync(page, 'manual');
        await page.goto('/dashboard');
        const card = page.locator('fd-dashboard-setup-card');
        const start = card.getByRole('button', { name: 'Настроить дневник' });
        await expect(start).toBeInViewport({ ratio: 1 });
        await expect(start.locator('fd-ui-icon')).toHaveCount(0);
        await expect(start).toHaveAttribute('aria-haspopup', 'dialog');
        const surface = await start.locator('.fd-ui-button__content').boundingBox();
        const frame = await card.locator('.fd-ui-card').boundingBox();
        if (surface === null || frame === null) {
            throw new Error('Setup card and button must be visible');
        }
        expect(await start.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(touchTargetHeight);
        expect(surface.height).toBe(compactHeight);
        expect(surface.x - frame.x).toBeCloseTo(frame.y + frame.height - surface.y - surface.height, 0);
        await start.tap({ position: { x: touchTargetHeight / 2, y: 2 } });
        await expect(page.locator('fd-dashboard-setup-dialog')).toBeVisible();
    });
});

async function expectSetupLayoutAsync(dialog: Locator, width: number): Promise<void> {
    const body = dialog.locator('.fd-ui-dialog__body');
    const layout = await body.evaluate((scroll: HTMLElement) => {
        const panel = scroll.closest('.fd-ui-dialog');
        const form = scroll.querySelector('.guide');
        if (panel === null || form === null) {
            throw new Error('Missing diary setup form or panel');
        }
        const frame = panel.getBoundingClientRect();
        const content = form.getBoundingClientRect();
        const scrollbar = scroll.offsetWidth - scroll.clientWidth;
        return {
            left: content.left - frame.left,
            right: frame.right - content.right - scrollbar,
            overflow: scroll.scrollWidth - scroll.clientWidth,
            scroll: scroll.scrollHeight - scroll.clientHeight,
        };
    });
    expect(Math.abs(layout.left - layout.right)).toBeLessThanOrEqual(1);
    expect(layout.overflow).toBeLessThanOrEqual(1);
    const shortPhone = 320;
    if (width > shortPhone) {
        expect(layout.scroll).toBeLessThanOrEqual(1);
    }
}

const setupCases = viewports.flatMap(viewport => uiStyles.map(uiStyle => ({ viewport, uiStyle })));
for (const { viewport, uiStyle } of setupCases) {
    test(`reviews starter goals before saving the dashboard setup at ${viewport.width}px in ${uiStyle}`, async ({ page }, testInfo) => {
        await page.setViewportSize(viewport);
        const writes = await setupAccountAsync(page, 'calculated', uiStyle);
        await page.goto('/dashboard');
        const card = page.locator('fd-dashboard-setup-card');
        const start = card.getByRole('button', { name: 'Настроить дневник' });
        const dialog = page.locator('fd-dashboard-setup-dialog');
        await expect(start).toBeInViewport({ ratio: 1 });
        const button = await start.evaluate(element => {
            const { width, height } = element.getBoundingClientRect();
            return { width, height };
        });
        expect(button.height).toBeLessThanOrEqual(maxButtonHeight);
        await testInfo.attach('setup-button-size', { body: JSON.stringify(button), contentType: 'application/json' });
        await page.screenshot({ path: testInfo.outputPath('diary-setup-card.png') });
        await start.click();
        await expect(dialog).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        const phone = viewport.width < desktopStart;
        await expect(dialog.locator('.guide')).toHaveCSS('row-gap', phone ? '8px' : '12px');
        await dialog.getByRole('button', { name: 'Далее' }).click();
        await expect(dialog.locator('input#setup-birth')).toBeVisible();
        await enterProfileAsync(page);
        await expectSetupLayoutAsync(dialog, viewport.width);
        await page.screenshot({ path: testInfo.outputPath('diary-setup-profile.png') });
        await dialog.getByRole('button', { name: 'Далее' }).click();
        const weight = dialog.locator('input#setup-weight');
        await weight.fill('64');
        await weight.blur();
        await expect(weight).not.toHaveAttribute('aria-invalid', 'true');
        await expect(dialog.locator('.guide__weight')).toHaveCSS('margin-block', '0px');
        await expectSetupLayoutAsync(dialog, viewport.width);
        await page.screenshot({ path: testInfo.outputPath('diary-setup-weight.png'), animations: 'disabled' });
        await dialog.locator('.fd-ui-dialog__close-button').click();
        await expect(dialog).toBeHidden();
        await expect(card).toContainText('1 из 3');
        expect(writes).toEqual([]);
        await card.getByRole('button', { name: 'Продолжить' }).click();
        await expect(weight).toHaveValue('64');
        await dialog.getByRole('button', { name: 'Рассчитать цели' }).click();
        await expect(dialog).toContainText(/2\s?122/u);
        const switcher = dialog.locator('fd-ui-segmented-toggle');
        await switcher.getByText('Своя цель').click();
        await dialog.locator('input#setup-calories').fill('1800');
        await expect(dialog).toContainText(/135\s?г/u);
        await expectSetupLayoutAsync(dialog, viewport.width);
        await switcher.getByText('По расчёту').click();
        await expect(dialog).toContainText(/2\s?122/u);
        await expect(dialog.getByText(/159,15\s?г/u)).toBeInViewport({ ratio: 1 });
        const desktopInsets = { modern: 16, classic: 24 };
        const inset = (phone ? phoneInsets : desktopInsets)[uiStyle];
        await expect(dialog.locator('.estimate')).toHaveCSS('padding-inline', `${inset}px`);
        await expectSetupLayoutAsync(dialog, viewport.width);
        const apply = dialog.getByRole('button', { name: 'Применить цели' });
        await expect(apply).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: testInfo.outputPath('diary-setup-goals.png') });
        await dialog.locator('details summary').click();
        await dialog.locator('.fd-ui-dialog__body').evaluate(body => {
            body.scrollTo(0, body.scrollHeight);
        });
        await dialog.getByRole('button', { name: 'Назад' }).click();
        await expect(weight).toHaveValue('64');
        await expect(dialog.locator('.guide__steps')).toBeInViewport({ ratio: 1 });
        await dialog.getByRole('button', { name: 'Рассчитать цели' }).click();
        expect(writes).toEqual([]);
        await apply.click();
        await expect(dialog).toBeHidden();
        await expect(card).toBeHidden();
        await expect(page.locator('fd-day-nutrition-summary')).toContainText(/2\s?122/u);
        expect(writes).toEqual(['goals', 'weight', 'profile']);
    });
}

test('manual starter calories do not require or save a profile and weight', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const writes = await setupAccountAsync(page, 'manual');
    await page.goto('/dashboard');
    const card = page.locator('fd-dashboard-setup-card');
    await card.getByRole('button', { name: 'Настроить дневник' }).click();
    const dialog = page.locator('fd-dashboard-setup-dialog');
    await dialog.locator('input#setup-height').fill('168');
    await dialog.getByRole('button', { name: 'Задать вручную' }).click();
    await dialog.locator('input#setup-calories').fill('12,5');
    await dialog.getByRole('button', { name: 'Применить цели' }).click();
    await expect(dialog).toContainText('Введите целое число калорий.');
    await dialog.locator('input#setup-calories').fill('1800');
    await expect(dialog).toContainText(/135\s?г/u);
    await page.screenshot({ path: testInfo.outputPath('diary-setup-manual.png') });
    expect(writes).toEqual([]);
    await dialog.getByRole('button', { name: 'Применить цели' }).click();
    await expect(dialog).toBeHidden();
    await expect(card).toBeHidden();
    await expect(page.locator('fd-day-nutrition-summary')).toContainText(/1\s?800/u);
    expect(writes).toEqual(['goals', 'dismiss']);
});
