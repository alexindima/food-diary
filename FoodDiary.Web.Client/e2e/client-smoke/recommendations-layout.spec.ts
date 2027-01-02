import { expect, type Page, test } from '@playwright/test';

import { FIXTURE_USER_ID, userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const phone = { width: 390, height: 844 };
const tablet = { width: 820, height: 1180 };
const desktop = { width: 1440, height: 960 };
const narrowWidth = 320;
const lastPhoneWidth = 767;
const tabletStart = lastPhoneWidth + 1;
const lastSingleColumnWidth = 960;
const discussionWidths = [
    narrowWidth,
    phone.width,
    lastPhoneWidth,
    tabletStart,
    tabletStart + 1,
    tablet.width,
    lastSingleColumnWidth,
    lastSingleColumnWidth + 1,
    desktop.width,
];
const calendarDays = 7;
const touchSize = 40;
const author = {
    dietologistUserId: 'f08a06d9-18ee-54ab-b5a1-a8a56a50c061',
    dietologistFirstName: 'Екатерина',
    dietologistLastName: 'Соколова',
    createdAtUtc: '2026-12-26T08:00:00Z',
};
const advice = {
    ...author,
    id: 'bbc948ab-4f01-5f7b-bc57-ad66195674ef',
    text: 'Завтраки на рабочую неделю\nВыберите два любимых завтрака, которые удобно приготовить заранее.',
    isRead: true,
    readAtUtc: '2026-12-26T09:00:00Z',
    canComment: true,
};
const task = {
    ...author,
    clientUserId: FIXTURE_USER_ID,
    id: '578aa22d-6134-4d47-883a-000000000930',
    recommendationId: advice.id,
    title: 'Составить список продуктов',
    details: 'Добавьте в список покупок продукты для двух завтраков на следующую неделю.',
    dueAtUtc: '2026-12-26T19:00:00Z',
    status: 'Open',
    isOverdue: false,
    canChangeStatus: true,
};

async function setupAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-12-26T18:00:00Z'));
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle }));
    session.authenticated = true;
    await page.route('**/api/v1/dietologist/relationship', async route => {
        await route.fulfill(
            jsonFixture(api, 'GET', route.request().url(), {
                invitationId: '822dbe9e-71d7-5da5-b6f0-40ac2dc168bf',
                status: 'Accepted',
                createdAtUtc: '2026-12-12T10:00:00Z',
                expiresAtUtc: '2026-12-22T10:00:00Z',
                acceptedAtUtc: '2026-12-14T10:00:00Z',
                dietologistUserId: author.dietologistUserId,
                permissions: {
                    shareProfile: true,
                    shareMeals: true,
                    shareStatistics: true,
                    shareWeight: true,
                    shareWaist: true,
                    shareGoals: true,
                    shareHydration: true,
                    shareFasting: true,
                },
            }),
        );
    });
    await page.route('**/api/v1/client-tasks**', async route => {
        const url = new URL(route.request().url());
        const plan = { nearest: task, undated: [], scheduled: [task], hasTasks: true };
        await route.fulfill(jsonFixture(api, 'GET', url.pathname, url.pathname.endsWith('/plan') ? plan : [task]));
    });
    await page.route('**/api/v1/recommendations**', async route => {
        const url = new URL(route.request().url());
        const comments = { data: [], page: 1, limit: 20, totalPages: 0, totalItems: 0 };
        await route.fulfill(jsonFixture(api, 'GET', url.pathname, url.pathname.endsWith('/comments') ? comments : [advice]));
    });
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: phone });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Recommendations layout in ${uiStyle}`, () => {
        test.beforeEach(async ({ page }) => setupAsync(page, uiStyle));

        test('reserves the banner, aligns the cards and keeps task text clear of the illustration', async ({ page }) => {
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await page.route('**/api/v1/client-tasks**', async route => {
                await pending;
                await route.fallback();
            });
            await page.goto('/recommendations');
            const layout = page.locator('.recommendations-page .layout');
            const skeleton = page.locator('fd-page-skeleton .fd-ui-card').first();
            try {
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(skeleton).toHaveCSS('height', '186px');
                await page.setViewportSize(tablet);
                await expect(skeleton).toHaveCSS('height', '218px');
            } finally {
                release();
            }

            const hero = layout.locator('.hero');
            await expect(hero).toContainText(task.title);
            const banner = layout.locator('fd-plan-hero .fd-ui-card--density-flush');
            await expect(banner).toHaveCSS('padding', '0px');
            await page.setViewportSize(phone);
            await expect(banner).toHaveCSS('padding', '0px');
            const inset = uiStyle === 'modern' ? '6px' : '8px';
            await expect(hero).toHaveCSS('padding', inset);
            await expect(layout.locator('[data-tour-id="recommendations-list"] .fd-ui-card')).toHaveCSS('padding-left', inset);
            await expect(layout).toHaveCSS('gap', uiStyle === 'modern' ? '8px' : '10px');
            await expect(layout.locator('fd-task-week .days button')).toHaveCount(calendarDays);
            const taskAction = layout.locator('fd-task-week button[aria-pressed]:has(.check)');
            await expect(taskAction).toBeEnabled();
            expect(await taskAction.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(touchSize);

            await page.setViewportSize({ width: lastPhoneWidth, height: phone.height });
            const textRight = await hero.locator('p').evaluate(async element => {
                await document.fonts.ready;
                const range = document.createRange();
                range.selectNodeContents(element);
                return range.getBoundingClientRect().right;
            });
            expect(textRight).toBeLessThan(await hero.locator('.art').evaluate(element => element.getBoundingClientRect().left));
            await page.setViewportSize(desktop);
            await expect(layout).toHaveCSS('gap', uiStyle === 'modern' ? '16px' : '24px');
            await expect(banner).toHaveCSS('padding', '0px');
            await expect(banner).toHaveCSS('height', '218px');
        });

        test('keeps the reply visible and its draft intact across the discussion breakpoint', async ({ page }) => {
            await page.goto('/recommendations');
            const adviceButton = page.locator('fd-advice-list .advice');
            await adviceButton.click();
            const discussion = page.locator('.discussion');
            const reply = discussion.locator('textarea');
            const draft = 'Добавила оба рецепта';
            await reply.fill(draft);
            for (const width of discussionWidths) {
                await page.setViewportSize({ width, height: phone.height });
                await expect(page.locator('fd-plan-detail .fd-ui-card--density-flush')).toHaveCSS('padding', '0px');
                await expect(discussion.locator('aside')).toBeVisible({ visible: width > lastSingleColumnWidth });
                await expect(reply).toHaveValue(draft);
                await expect(reply).toBeInViewport({ ratio: 1 });
                const overflow = await discussion.evaluate(element => element.scrollWidth - element.clientWidth);
                expect(overflow, `Discussion at ${width}px`).toBeLessThanOrEqual(1);
            }
            await page.setViewportSize(tablet);
            await page.locator('fd-page-header').getByRole('button', { name: 'Назад' }).click();
            await expect(page.locator('fd-task-week')).toBeVisible();
            await expect(adviceButton).toBeVisible();
        });
    });
}
