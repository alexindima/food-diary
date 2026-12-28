import { expect, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

type SessionFixture = Record<string, unknown> & { startedAtUtc: string };

const MODE_COUNT = 3;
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
        session('fasting-previous', '2026-11-18T02:00:00Z', '2026-11-18T18:00:00Z'),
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
    await timer.click();
    await expect(timer).toContainText('11:40');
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
