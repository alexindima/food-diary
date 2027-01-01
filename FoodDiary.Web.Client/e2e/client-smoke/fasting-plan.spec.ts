import { expect, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

type SessionFixture = Record<string, unknown> & { id: string; startedAtUtc: string };

const MODE_COUNT = 3;
const CHECK_IN_SCALE_COUNT = 3;
const LEVELS_PER_SCALE = 5;
const contract = new OpenApiFixtures();
const MOMENT = '2026-11-19T12:00:00Z';
const HOURS = 16;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

function session(id: string, startedAtUtc: string, endedAtUtc: string | null): SessionFixture {
    return {
        id: fixtureUuid(id),
        startedAtUtc,
        endedAtUtc,
        initialPlannedDurationHours: HOURS,
        addedDurationHours: 0,
        durationRevision: 0,
        plannedDurationHours: HOURS,
        protocol: 'Fast16Eat8',
        planType: 'Intermittent',
        occurrenceKind: 'FastingWindow',
        isCompleted: endedAtUtc !== null,
        status: endedAtUtc === null ? 'Active' : 'Completed',
        symptoms: [],
        checkIns: [],
    };
}

test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(MOMENT));
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const auth = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'Europe/Moscow', theme: 'blue' }));
    auth.authenticated = true;
});

function overview(currentSession: SessionFixture | null, data: SessionFixture[] = []): Record<string, unknown> {
    return {
        currentSession,
        stats: {
            totalCompleted: data.length,
            currentStreak: 0,
            averageDurationHours: 0,
            completionRateLast30Days: 0,
            checkInRateLast30Days: 0,
        },
        insights: { alerts: [], insights: [] },
        history: { data, page: 1, limit: 10, totalPages: data.length > 0 ? 1 : 0, totalItems: data.length },
    };
}

test('fasting plan previews all three modes without starting and remembers the saved choice', async ({ page }, testInfo) => {
    let startedAtUtc: string | undefined;
    let active: SessionFixture | null = null;
    await page.route('**/api/v1/fasting/overview*', async route => {
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active)));
    });
    await page.route('**/api/v1/fasting/start*', async route => {
        startedAtUtc = (route.request().postDataJSON() as { startedAtUtc: string }).startedAtUtc;
        active = session('fasting-backdated', startedAtUtc, null);
        await route.fulfill(jsonFixture(contract, 'POST', route.request().url(), active));
    });
    await page.setViewportSize(DESKTOP);
    await page.goto('/fasting');
    await expect(page.locator('[data-mode]')).toHaveCount(MODE_COUNT);
    await page.screenshot({ path: testInfo.outputPath('choose.png') });
    for (const mode of ['extended', 'cyclic', 'intermittent']) {
        await page.locator(`[data-mode="${mode}"]`).click();
        const save = page.getByRole('button', { name: 'Сохранить режим' });
        await expect(save).toBeVisible();
        if (mode === 'cyclic') {
            await expect(page.locator('.wizard__warning')).toBeInViewport({ ratio: 1 });
            await expect(page.getByText('Первое окно по плану', { exact: true })).toHaveCount(1);
        } else {
            await expect(page.locator('fd-fasting-presets [aria-pressed="true"]')).toHaveCount(1);
        }
        await page.screenshot({ path: testInfo.outputPath(`plan-${mode}.png`) });
        await save.click();
        await expect(page.getByRole('button', { name: 'Начать сейчас' })).toBeVisible();
        if (mode !== 'intermittent') {
            await page.getByRole('button', { name: 'Изменить режим' }).click();
        }
        await page.setViewportSize(PHONE);
    }
    await page.reload();
    await expect(page.getByRole('heading', { name: /Каждый день.*16:8/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Настроить напоминания о голодании' })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('idle.png'), fullPage: true });
    await page.getByRole('button', { name: /Изменить время начала/ }).click();
    await page.getByRole('button', { name: '30 мин назад' }).click();
    await page.getByRole('button', { name: 'Применить', exact: true }).click();
    expect(startedAtUtc).toBeUndefined();
    await page.getByRole('button', { name: 'Запустить таймер' }).click();
    await expect(page.getByRole('button', { name: 'Завершить голодание', exact: true })).toBeVisible();
    expect(startedAtUtc).toBe('2026-11-19T11:30:00.000Z');
});

test('fasting timer and recent records fit on desktop and on a phone', async ({ page }, testInfo) => {
    const active = session('fasting-current', '2026-11-19T00:20:00Z', null);
    const records = [
        session('fasting-previous', '2026-11-18T02:00:00Z', '2026-11-18T18:40:00Z'),
        session('fasting-earlier', '2026-11-17T03:00:00Z', '2026-11-17T19:00:00Z'),
        session('fasting-first', '2026-11-16T01:00:00Z', '2026-11-16T17:00:00Z'),
    ];
    await page.route('**/api/v1/fasting/overview*', async route => {
        const week = records.map(record => ({
            date: record.startedAtUtc.split('T')[0],
            sessionCount: 1,
            completedCount: 1,
            withCheckInCount: record === records.at(0) ? 1 : 0,
            durationHours: HOURS,
        }));
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), { ...overview(active, records), week }));
    });
    await page.goto('/fasting');
    const timer = page.getByRole('button', { name: /Переключить прошедшее/ });
    await expect(page.locator('[data-tour-id="fasting-stats"]')).toContainText('1 из 3');
    await expect(timer).toContainText('04:20');
    const caption = page.locator('fd-fasting-heading .caption').first();
    await expect(caption).toContainText('19:20');
    await expect(page.locator('.planned-food')).toContainText('8 ч на питание до 03:20');
    await timer.click();
    await expect(timer).toContainText('11:40');
    await expect(caption).toContainText('Прошло');
    await expect(caption).toContainText('03:20');
    await expect(caption).not.toContainText('19:20');
    const rows = page.locator('.fasting-redesign__history-row');
    await expect(rows.first()).toContainText('11 ч 40 мин');
    await expect(rows.nth(1)).toContainText('16 ч 40 мин');
    await timer.click();
    for (const viewport of [DESKTOP, PHONE, { width: 320, height: 740 }]) {
        await page.setViewportSize(viewport);
        const last = page.locator('.fasting-redesign__history-row').last();
        if (viewport === DESKTOP) {
            await last.hover();
        }
        await expect(last).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath(`timer-${viewport.width}.png`), fullPage: true });
        expect(await page.locator('.fasting-redesign').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    }
});

test('fasting only opens the eating window after explicit completion and remembers it on reload', async ({ page }, info) => {
    const fast = session('daily-at-target', '2026-11-18T20:00:00Z', null);
    const ended = session('daily-at-target', fast.startedAtUtc, MOMENT);
    let done = false;
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), done ? overview(null, [ended]) : overview(fast))),
    );
    await page.route('**/api/v1/fasting/end*', async route => {
        done = true;
        return route.fulfill(jsonFixture(contract, 'PUT', route.request().url(), ended));
    });
    await page.setViewportSize(PHONE);
    await page.goto('/fasting');
    const hero = page.locator('.fasting-redesign__hero');
    await hero.getByRole('button', { name: 'Завершить голодание', exact: true }).click();
    await page.locator('fd-fasting-end-confirm-dialog').getByRole('button', { name: 'Завершить голодание', exact: true }).click();
    await expect(hero).toContainText('08:00');
    await expect(hero.getByRole('button', { name: 'Начать раньше' })).toBeVisible();
    await page.reload();
    await expect(hero).toContainText('08:00');
    await page.screenshot({ path: info.outputPath('food.png') });
    await page.clock.setFixedTime(new Date('2026-11-19T20:00:00Z'));
    await expect(hero.getByRole('button', { name: 'Начать сейчас' })).toBeVisible();
});

test('fasting advances a completed cyclic day to food and leaves stopping in management', async ({ page }, info) => {
    const day = {
        ...session('cyclic-day', '2026-11-18T12:00:00Z', null),
        planType: 'Cyclic',
        occurrenceKind: 'FastDay',
        protocol: 'Cyclic',
        plannedDurationHours: 24,
        initialPlannedDurationHours: 24,
        cyclicPhaseDayNumber: 1,
        cyclicPhaseDayTotal: 1,
        cyclicFastDays: 1,
        cyclicEatDays: 2,
        cyclicEatDayFastHours: 16,
        cyclicEatDayEatingWindowHours: 8,
    };
    const food = {
        ...day,
        id: fixtureUuid('cyclic-food'),
        startedAtUtc: MOMENT,
        occurrenceKind: 'EatDay',
        cyclicPhaseDayTotal: 2,
        plannedDurationHours: 8,
        initialPlannedDurationHours: 8,
    };
    let advanced = false;
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(
            jsonFixture(
                contract,
                'GET',
                route.request().url(),
                advanced ? overview(food, [{ ...day, status: 'Completed', endedAtUtc: MOMENT, isCompleted: true }]) : overview(day),
            ),
        ),
    );
    await page.route('**/api/v1/fasting/current/skip-day*', async route => {
        advanced = true;
        return route.fulfill(jsonFixture(contract, 'PUT', route.request().url(), food));
    });
    await page.setViewportSize(DESKTOP);
    await page.goto('/fasting');
    const hero = page.locator('.fasting-redesign__hero');
    await expect(hero.getByRole('button', { name: 'Перейти к питанию' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Остановить цикл' })).toHaveCount(0);
    const cycle = hero.locator('fd-fasting-cycle');
    await expect(cycle).toContainText('День 1 из 3');
    await expect(cycle.locator('[aria-current="step"]')).toHaveAttribute('aria-label', 'День поста');
    await page.screenshot({ path: info.outputPath('cyclic-desktop.png') });
    await hero.getByRole('button', { name: 'Управлять сессией' }).click();
    const controls = page.locator('fd-fasting-session-management-dialog');
    await expect(controls.getByRole('button', { name: 'Остановить цикл' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('cycle-management.png') });
    await page.keyboard.press('Escape');
    await expect(controls).toBeHidden();
    await page.setViewportSize(PHONE);
    await page.screenshot({ path: info.outputPath('cyclic-mobile.png') });
    await hero.getByRole('button', { name: 'Перейти к питанию' }).click();
    const confirm = page.locator('fd-fasting-end-confirm-dialog');
    await expect(confirm).toContainText('день будет засчитан');
    await confirm.getByRole('button', { name: 'Перейти к питанию' }).click();
    await expect(hero).toContainText('До конца окна питания');
    await expect(cycle).toContainText('День 2 из 3');
    await expect(cycle.locator('[aria-current="step"]')).toHaveAttribute('aria-label', 'День питания');
    await page.screenshot({ path: info.outputPath('cycle-food.png') });
    await expect(hero.locator('.fasting-redesign__next-phase')).toContainText('Пауза после еды');
    await expect(hero.getByRole('button', { name: 'Следующий день' })).toBeVisible();
    await expect(page.locator('.fasting-redesign__history-row').last()).toContainText('День поста');
    await expect(page.locator('.fasting-redesign__day-ring.food')).toHaveCount(1);
    await page.clock.setFixedTime(new Date('2026-11-19T20:00:00Z'));
    await expect(hero.locator('.eyebrow')).toContainText('Пауза после еды');
    await expect(cycle).toContainText('День 2 из 3');
    await expect(hero.locator('.fasting-redesign__next-phase')).toContainText('День питания');
    await expect(hero).toContainText('16:00');
    await page.screenshot({ path: info.outputPath('break.png') });
    await hero.getByRole('button', { name: 'Следующий день' }).click();
    await expect(confirm).toContainText('пауза сократится');
});

test('fasting keeps a long cycle within a narrow phone and highlights the current day', async ({ page }, info) => {
    const daysPerPhase = 30;
    const active = {
        ...session('long-cycle', '2026-11-19T10:00:00Z', null),
        planType: 'Cyclic',
        occurrenceKind: 'EatDay',
        protocol: 'Cyclic',
        plannedDurationHours: 8,
        initialPlannedDurationHours: 8,
        cyclicPhaseDayNumber: daysPerPhase,
        cyclicPhaseDayTotal: daysPerPhase,
        cyclicFastDays: daysPerPhase,
        cyclicEatDays: daysPerPhase,
        cyclicEatDayFastHours: 16,
        cyclicEatDayEatingWindowHours: 8,
    };
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active))),
    );
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/fasting');
    const cycle = page.locator('fd-fasting-cycle');
    await expect(cycle).toContainText('День 60 из 60');
    await expect(cycle.locator('li').last()).toHaveAttribute('aria-current', 'step');
    await expect(cycle.locator('li').last()).toBeInViewport({ ratio: 1 });
    expect(await cycle.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('long-cycle.png') });
});

test('fasting shows a compact cyclic plan before starting and can be cancelled on a small phone', async ({ page }, info) => {
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(null))),
    );
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto('/fasting');
    await page.locator('[data-mode="cyclic"]').click();
    const save = page.getByRole('button', { name: 'Сохранить режим' });
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.wizard__warning')).toBeInViewport({ ratio: 1 });
    await expect(page.getByText('Смену дней подтверждайте вручную.')).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('cycle-settings-small.png') });
    await save.click();
    const start = page.getByRole('button', { name: 'Начать сейчас' });
    await start.click();
    const confirm = page.locator('fd-fasting-safety-dialog');
    await expect(confirm).toContainText('Смену дней подтверждайте вручную');
    await expect(confirm.getByRole('button', { name: 'Начать сейчас' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: info.outputPath('cycle-start-small.png') });
    await confirm.getByRole('button', { name: 'Отмена' }).click();
    await expect(confirm).toBeHidden();
    await page.setViewportSize(DESKTOP);
    await start.click();
    await expect(confirm).toContainText('Первое окно по плану');
    await page.screenshot({ path: info.outputPath('cycle-start.png') });
    await confirm.getByRole('button', { name: 'Отмена' }).click();
    await expect(start).toBeVisible();
});

test('fasting single session confirms the actual date range and switches from interrupt to finish', async ({ page }, info) => {
    let active: SessionFixture | null = null;
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active))),
    );
    await page.route('**/api/v1/fasting/start*', async route => {
        const { startedAtUtc } = route.request().postDataJSON() as { startedAtUtc: string };
        active = {
            ...session('single', startedAtUtc, null),
            protocol: 'Fast24',
            planType: 'Extended',
            plannedDurationHours: 24,
            initialPlannedDurationHours: 24,
        };
        return route.fulfill(jsonFixture(contract, 'POST', route.request().url(), active));
    });
    await page.setViewportSize(PHONE);
    await page.goto('/fasting');
    await page.locator('[data-mode="extended"]').click();
    await page.getByRole('button', { name: 'Сохранить режим' }).click();
    await page.getByRole('button', { name: /Изменить время начала/ }).click();
    await page.getByRole('button', { name: '30 мин назад' }).click();
    await page.getByRole('button', { name: 'Применить', exact: true }).click();
    await page.getByRole('button', { name: 'Запустить таймер' }).click();
    const confirm = page.locator('fd-fasting-safety-dialog');
    await expect(confirm).toContainText(/19 нояб?.*14:30.*20 нояб?.*14:30/);
    await page.screenshot({ path: info.outputPath('single.png') });
    await confirm.getByRole('button', { name: 'Запустить таймер' }).click();
    const hero = page.locator('.fasting-redesign__hero');
    await expect(hero.getByRole('button', { name: 'Прервать голодание' })).toContainText('Прервать');
    await hero.getByRole('button', { name: 'Управлять сессией' }).click();
    const controls = page.locator('fd-fasting-session-management-dialog');
    await controls.getByRole('button', { name: /Продлить сессию/ }).click();
    await expect(controls.locator('#fasting-extend-day')).toHaveText(/48 ч · до 21 нояб?.*14:30/);
    await page.screenshot({ path: info.outputPath('extended-adjust.png') });
    await controls.getByRole('button', { name: 'Сократить цель' }).click();
    await expect(controls.locator('#fasting-reduce-options')).toBeVisible();
    await expect(controls.getByRole('button', { name: 'Прервать голодание' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('extended-reduce.png') });
    await page.keyboard.press('Escape');
    await expect(controls).toBeHidden();
    await page.clock.setFixedTime(new Date('2026-11-20T11:30:00Z'));
    await expect(hero.getByRole('button', { name: 'Завершить голодание' })).toContainText('Завершить');
    await hero.getByRole('button', { name: 'Завершить голодание' }).click();
    await expect(page.locator('fd-fasting-end-confirm-dialog').getByRole('button', { name: 'Завершить голодание' })).toBeVisible();
});

test('fasting history keeps the duration on one line and opens the selected session', async ({ page }, testInfo) => {
    const active = session('active-fast', '2026-11-19T00:20:00Z', null);
    const records = [
        session('recent-fast', '2026-11-18T02:00:00Z', '2026-11-18T18:40:00Z'),
        session('earlier-fast', '2026-10-30T22:00:00Z', '2026-10-31T05:42:00Z'),
    ];
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active, records))),
    );
    await page.goto('/fasting');
    await page.getByRole('button', { name: 'История', exact: true }).click();
    const dialog = page.locator('fd-fasting-history-dialog');
    const recent = dialog.getByRole('button', { name: /18 ноября.*16 ч 40 мин/ });
    await expect(dialog.locator('h3')).toHaveCount(records.length);
    for (const viewport of [DESKTOP, PHONE, { width: 320, height: 740 }]) {
        await page.setViewportSize(viewport);
        await expect(recent).toBeVisible();
        await page.evaluate(async () => {
            await document.fonts.ready;
        });
        const duration = recent.getByText('16 ч 40 мин', { exact: true });
        const lines = await duration.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return range.getClientRects().length;
        });
        expect(lines).toBe(1);
        expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path: testInfo.outputPath(`history-${viewport.width}.png`) });
    }
    await recent.press('Enter');
    await expect(dialog).toBeHidden();
    const details = page.locator('fd-fasting-session-details-dialog');
    await expect(details).toBeVisible();
    await expect(details.getByRole('button', { name: 'Выбрать режим' })).toHaveCount(0);
    await expect(details.locator('.period')).toContainText('05:00');
    await expect(details.locator('.period')).toContainText('21:40');
    await expect(details.locator('.period').getByText(/2026/)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(recent).toBeFocused();
    await expect(details).toBeHidden();
});

test('fasting history restores focus and scroll on a loaded page until a plan is chosen', async ({ page }) => {
    const pageSize = 10;
    const recordCount = 16;
    const firstDay = 18;
    const records = Array.from({ length: recordCount }, (_, index) => {
        const day = `2026-11-${String(firstDay - index).padStart(2, '0')}`;
        return session(day, `${day}T02:00:00Z`, `${day}T18:00:00Z`);
    });
    const pagination = { limit: pageSize, totalPages: 2, totalItems: records.length };
    const first = records.slice(0, pageSize);
    const initial = { ...overview(null, first), history: { ...pagination, page: 1, data: first } };
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), initial)),
    );
    const more = { ...pagination, page: 2, data: records.slice(pageSize) };
    const requests: string[] = [];
    await page.route('**/api/v1/fasting/history*', async route => {
        requests.push(route.request().url());
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), more));
    });
    await page.setViewportSize(PHONE);
    await page.goto('/fasting');
    await page.getByRole('button', { name: 'История', exact: true }).click();
    const history = page.locator('fd-fasting-history-dialog');
    const rows = history.locator('.fasting-history-dialog__row');
    const body = history.locator('.fd-ui-dialog__body');
    const row = rows.last();
    const details = page.locator('fd-fasting-session-details-dialog');
    await history.getByRole('button', { name: /Загрузить ещ/ }).click();
    await expect(rows).toHaveCount(recordCount);
    await row.scrollIntoViewIfNeeded();
    const position = await body.evaluate(node => node.scrollTop);
    expect(position).toBeGreaterThan(0);
    for (const close of ['footer', 'header', 'back']) {
        await row.click();
        await expect(details).toBeVisible();
        await expect(history).toBeHidden();
        if (close === 'back') {
            await page.goBack();
        } else if (close === 'header') {
            await details.locator('.fd-ui-dialog__close-button').click();
        } else {
            await details.locator('.fd-ui-dialog__footer').getByRole('button', { name: 'Закрыть' }).click();
        }
        await expect(details).toBeHidden();
        await expect(row).toBeFocused();
        await expect(rows).toHaveCount(recordCount);
        expect(await body.evaluate(node => node.scrollTop)).toBe(position);
    }
    expect(requests).toHaveLength(1);
    await row.click();
    await details.getByRole('button', { name: 'Выбрать режим' }).click();
    await expect(details).toHaveCount(0);
    await expect(history).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Начать сейчас' })).toBeVisible();
});

test('fasting session details keep ratings and the plan action accessible without starting a fast', async ({ page }, info) => {
    const record = {
        ...session('overnight-fast', '2026-11-17T20:00:00Z', '2026-11-18T12:00:00Z'),
        checkIns: [
            {
                id: fixtureUuid('morning'),
                checkedInAtUtc: '2026-11-18T06:00:00Z',
                hungerLevel: 4,
                energyLevel: 2,
                moodLevel: 3,
                symptoms: ['Headache'],
                notes: 'После прогулки',
            },
            {
                id: fixtureUuid('evening'),
                checkedInAtUtc: '2026-11-17T20:30:00Z',
                hungerLevel: 2,
                energyLevel: 4,
                moodLevel: 4,
                symptoms: [],
            },
        ],
    };
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(null, [record]))),
    );
    await page.goto('/fasting');
    await page.getByRole('button', { name: 'Открыть подробную информацию о сессии' }).click();
    const details = page.locator('fd-fasting-session-details-dialog');
    const action = details.getByRole('button', { name: 'Выбрать режим' });
    await expect(details.locator('fd-fasting-history-check-in-entry time')).toHaveText([/17 нояб.*23:30/, /18 нояб.*09:00/]);
    await expect(details.locator('fd-fasting-check-in-chart')).toContainText(/23:30\s*17 нояб/);
    await expect(details).toContainText('После прогулки');
    for (const viewport of [DESKTOP, PHONE, { width: 320, height: 740 }]) {
        await page.setViewportSize(viewport);
        await expect(action).toBeInViewport({ ratio: 1 });
        const close = details.locator('.fd-ui-dialog__footer').getByRole('button', { name: 'Закрыть' });
        const [closeBox, actionBox] = await Promise.all([close.boundingBox(), action.boundingBox()]);
        expect(closeBox?.y).toBe(actionBox?.y);
        await expect(details.locator('.fd-ui-dialog__body')).toBeVisible();
        expect(await details.locator('.fd-ui-dialog__body').evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath(`details-${viewport.width}.png`) });
    }
    await action.click();
    await expect(details).toBeHidden();
    await expect(page.getByRole('button', { name: 'Начать сейчас' })).toBeVisible();
});

test('fasting check-in shows all three scales and keeps saving reachable on small screens', async ({ page }) => {
    const active = session('fasting-check-in', '2026-11-19T00:20:00Z', null);
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active))),
    );
    await page.goto('/fasting');
    const dialog = page.locator('fd-fasting-check-in-dialog');
    const ratings = dialog.getByRole('radiogroup');
    const save = dialog.getByRole('button', { name: 'Сохранить отметку' });
    for (const viewport of [DESKTOP, PHONE, { width: 320, height: 740 }]) {
        await page.setViewportSize(viewport);
        await page.getByRole('button', { name: 'Отметить самочувствие' }).click();
        await expect(ratings).toHaveCount(CHECK_IN_SCALE_COUNT);
        for (const group of await ratings.all()) {
            const choices = group.getByRole('radio');
            await expect(choices).toHaveCount(LEVELS_PER_SCALE);
            await expect(choices.last()).toBeInViewport({ ratio: 1 });
        }
        await expect(save).toBeInViewport({ ratio: 1 });
        if (viewport.width >= PHONE.width) {
            await expect(dialog.getByRole('textbox')).toBeInViewport({ ratio: 1 });
        }
        const hunger = ratings.first().getByRole('radio');
        await hunger.last().click();
        await hunger.last().press('ArrowLeft');
        await expect(dialog.getByText('Сильный голод', { exact: true })).toBeVisible();
        await dialog.getByRole('textbox').fill('После прогулки');
        await expect(save).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
    }
});

test('fasting push link opens check-in once after the session arrives', async ({ page }) => {
    const active = session('fasting-push', '2026-11-19T00:20:00Z', null);
    await page.route('**/api/v1/fasting/overview*', async route =>
        route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview(active))),
    );
    await page.goto(`/fasting?intent=check-in&sessionId=${active.id}&source=push`);
    await expect(page.locator('fd-fasting-check-in-dialog')).toBeVisible();
    await expect(page).toHaveURL(/fasting\?source=push/);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Завершить голодание' })).toBeVisible();
    await expect(page.locator('fd-fasting-check-in-dialog')).toHaveCount(0);
});
