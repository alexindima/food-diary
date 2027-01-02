import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const api = new OpenApiFixtures();
const clientId = 'df5c8427-d6a2-5bf0-94cf-de5001707c03';
const invitationId = '822dbe9e-71d7-5da5-b6f0-40ac2dc168bf';
const narrow = { width: 320, height: 680 };
const metricCount = 4;
const touchSize = 44;
const layouts = [
    { width: narrow.width, columns: 1 },
    { width: 390, columns: 1 },
    { width: 767, columns: 1 },
    { width: 768, columns: 1 },
    // At 769px the sidebar takes space away from the cards.
    { width: 769, columns: 1 },
    { width: 820, columns: 1 },
    { width: 960, columns: 1 },
    { width: 961, columns: 2 },
    { width: 1440, columns: 2 },
];
const signal = {
    id: 'ac528092-46df-4832-954f-000000000030',
    clientUserId: clientId,
    clientDisplayName: 'Екатерина Рождественская',
    type: 'DiaryInactivity',
    severity: 'Medium',
    reason: 'NoRecentDiaryEntries',
    detectedAtUtc: '2026-07-01T12:00:00Z',
    snoozedUntilUtc: null,
};

async function setupAsync(page: Page, uiStyle: 'modern' | 'classic', role: 'Dietologist' | 'User'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-07-02T12:00:00Z'));
    const user = userFixture({ language: 'ru', timeZoneId: 'UTC', uiStyle });
    const session = await installClientAuthApiAsync(page, user);
    session.authenticated = true;
    if (role === 'Dietologist') {
        await page.route('**/api/v1/auth/session', async route => {
            await route.fulfill(
                jsonFixture(api, 'POST', route.request().url(), {
                    sessionId: '00000000-0000-4000-8000-000000000002',
                    roles: [role],
                    user,
                }),
            );
        });
    }
    await page.route('**/api/v1/dietologist/**', async route => {
        const { pathname } = new URL(route.request().url());
        const method = route.request().method();
        await route.fulfill(
            pathname.endsWith('/attention') ? jsonFixture(api, method, pathname, [signal]) : createClientApiResponse(api, method, pathname),
        );
    });
}

async function checkCardInsetsAsync(content: Locator): Promise<void> {
    await expect(content.first()).toBeVisible();
    const offsets = await content.evaluateAll(elements =>
        elements.map(element => {
            const card = element.closest('.fd-ui-card');
            if (card === null) {
                throw new Error('Expected card content');
            }
            const style = getComputedStyle(card);
            const left =
                card.getBoundingClientRect().left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
            const innerLeft = element.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(element).paddingLeft);
            return Math.abs(innerLeft - left);
        }),
    );
    expect(Math.max(...offsets)).toBeLessThan(1);
}

async function checkButtonWidthsAsync(buttons: Locator): Promise<void> {
    await expect(buttons.first()).toBeVisible();
    const differences = await buttons.evaluateAll(controls =>
        controls.map(control => {
            const host = control.parentElement;
            if (host === null) {
                throw new Error('Expected button host');
            }
            return Math.abs(host.getBoundingClientRect().width - control.getBoundingClientRect().width);
        }),
    );
    expect(Math.max(...differences)).toBeLessThan(1);
}

test.use({ locale: 'ru', timezoneId: 'UTC', serviceWorkers: 'block', hasTouch: true, viewport: narrow });

for (const uiStyle of ['modern', 'classic'] as const) {
    test.describe(`Dietologist layout in ${uiStyle}`, () => {
        test('opens signal details and preserves the bulk draft across the dialog', async ({ page }) => {
            await setupAsync(page, uiStyle, 'Dietologist');
            await page.goto('/dietologist');
            const list = page.locator('.dietologist-clients__card-content');
            await expect(list.first()).toBeVisible();
            await list.first().click();
            await page.locator('.dietologist-clients__signal').first().click();
            await expect(page.locator('[data-testid=ack] button')).toBeVisible();
            await expect(page.locator('[data-testid=snooze] button')).toBeVisible();
            await page.keyboard.press('Escape');
            await page.locator('fd-dietologist-client-card .back button').click();
            const summary = page.locator('[data-testid=clients-bulk] button');
            const draft = page.locator('fd-bulk-recommendation-dialog textarea');
            await summary.click();
            await page.locator('fd-ui-checkbox label').first().click();
            await draft.fill('Запишите завтрак в дневник.');
            await page.keyboard.press('Escape');
            await expect(draft).toBeHidden();
            await summary.click();
            await expect(draft).toHaveValue('Запишите завтрак в дневник.');
            await expect(page.getByRole('checkbox').first()).toBeChecked();
            await page.locator('fd-bulk-recommendation-dialog button[type="submit"]').click();
            await expect(page.locator('#bulk-review-text')).toBeVisible();
            await expect(page.locator('.bulk-review__text')).toHaveText('Запишите завтрак в дневник.');
        });

        test('fits the overview, nutrient rows and date dialog as the sidebar changes the available width', async ({ page }) => {
            await setupAsync(page, uiStyle, 'Dietologist');
            await page.goto(`/dietologist/clients/${clientId}`);
            const overview = page.locator('fd-client-overview .overview');
            const summary = overview.locator('fd-client-dashboard-summary-card');
            await expect(summary.locator('.nutrients .track')).toHaveCount(metricCount);
            await expect(overview.locator('.last-reply')).toBeVisible();
            await expect(overview.locator('.preview')).toBeVisible();
            const tabs = page.locator('[data-tour-id="client-dashboard-period"] button');
            await expect(tabs.first()).toBeVisible();
            await checkButtonWidthsAsync(page.locator('[data-tour-id="client-dashboard-recommendations"] button'));
            for (const { width, columns: expectedColumns } of layouts) {
                await page.setViewportSize({ width, height: 960 });
                const heights = await tabs.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().height));
                expect(Math.min(...heights), `Tab touch target at ${width}px`).toBeGreaterThanOrEqual(touchSize);
                await checkCardInsetsAsync(overview.locator('.fd-ui-card__content > :first-child'));
                const columns = await overview.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
                expect(columns, `Overview at ${width}px`).toBe(expectedColumns);
                const overflow = await overview.evaluate(element => element.scrollWidth - element.clientWidth);
                expect(overflow, `Overview at ${width}px`).toBeLessThanOrEqual(1);
            }

            await summary.locator('fd-client-nutrition-period').getByRole('button').click();
            const dates = page.locator('.client-dashboard__date-field input');
            await expect(dates).toHaveCount(2);
            await expect(dates.last()).toBeVisible();
            for (const { width } of layouts) {
                await page.setViewportSize({ width, height: 960 });
                await checkButtonWidthsAsync(page.locator('.client-dashboard__date-actions button'));
                const overflow = await dates.evaluateAll(inputs => inputs.map(input => input.scrollWidth - input.clientWidth));
                expect(Math.max(...overflow), `Date field at ${width}px`).toBeLessThanOrEqual(1);
            }
        });

        test('centers the invitation in the available space above navigation', async ({ page }) => {
            await setupAsync(page, uiStyle, 'User');
            await page.goto(`/dietologist-invitations/${invitationId}`);
            const actions = page.locator('.dietologist-invitation__actions button');
            await expect(actions).toHaveCount(2);
            const viewport = page.locator('.fd-root__viewport');
            for (const { width } of layouts) {
                await page.setViewportSize({ width, height: narrow.height });
                expect(await viewport.evaluate(element => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
                await expect(actions.last()).toBeInViewport({ ratio: 1 });
            }
        });
    });
}
