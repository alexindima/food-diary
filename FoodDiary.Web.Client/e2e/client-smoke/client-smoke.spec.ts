const PRODUCT_NUTRIENT_FIELD_COUNT = 6;
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, type Request, test } from '@playwright/test';

import type { AddFavoriteRecipeHttpRequest } from '../../src/app/shared/api/sdk/generated/model/add-favorite-recipe-http-request';
import type { CreateProductHttpRequest } from '../../src/app/shared/api/sdk/generated/model/create-product-http-request';
import type { FavoriteRecipeHttpResponse } from '../../src/app/shared/api/sdk/generated/model/favorite-recipe-http-response';
import type { GoalsHttpResponse } from '../../src/app/shared/api/sdk/generated/model/goals-http-response';
import type { ProductHttpResponse } from '../../src/app/shared/api/sdk/generated/model/product-http-response';
import type { UserHttpResponse } from '../../src/app/shared/api/sdk/generated/model/user-http-response';
import type { WeeklyAnalysisSummaryHttpResponse } from '../../src/app/shared/api/sdk/generated/model/weekly-analysis-summary-http-response';
import { hydrationEntryFixture } from '../../src/testing/api-fixtures';
import { requiredItem } from '../../src/testing/required-item';
import { installClientAuthApiAsync, installNotificationHubAsync, installVerificationHubAsync } from '../support/auth-flow-fixtures';
import {
    createBillingOverview,
    createClientApiResponse,
    createDashboardSnapshot,
    createFastingOverview,
    createMeal,
    createMealItem,
    createMealsOverview,
    createOwnedProduct,
    createOwnedRecipe,
    createRecommendations,
    createTdeeInsight,
    createUser,
    createUserOverview,
    TEST_IMAGE_URLS,
} from '../support/client-api-fixtures';
import { expectDialogInputFocusRingAsync } from '../support/dialog-assertions';
import { fixtureUuid, jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const fixtureContract = new OpenApiFixtures();

const ACCESSIBILITY_TEST_TIMEOUT_MS = 120_000;
const API_RETRY_EXHAUSTION_TIMEOUT_MS = 15_000;
const NETWORK_AUDIT_TEST_TIMEOUT_MS = 180_000;
const API_ERROR_STATUS_MIN = 400;
const HTTP_CREATED_STATUS = 201;
const HTTP_SERVER_ERROR_STATUS = 500;
const HTTP_NO_CONTENT_STATUS = 204;
const NETWORK_AUDIT_DEFAULT_MAX_REQUESTS = 8;
const NETWORK_AUDIT_QUIET_MS = 500;
const MOBILE_PAGE_TITLE_MAX_SIZE = 22;
const MOBILE_HEADER_MAX_PADDING = 4;
const MOBILE_ACTION_SIZE = 44;
const DESKTOP_TOOLBAR_ACTION_SIZE = 38;
const MOBILE_CARD_CONTENT_MAX_GAP = 12;
const MEAL_DIARY_PHONE_HEIGHT = 40;
const MEAL_DIARY_DESKTOP_HEIGHT = 32;
const MEAL_TIMELINE_HEADER_MAX_GAP = 4;
const MEAL_TIMELINE_MAX_TIME_INSET = 16;
const MINIMUM_MOBILE_WIDTH = 320;
const COMPACT_MEAL_PHOTO_SIZE = 64;
const DESKTOP_CARD_CONTENT_MAX_GAP = 16;
const MOBILE_NAVIGATION_DIALOG_COUNT = 4;
// Five shell requests include the unread count and the feed loaded after the SignalR handshake.
const NETWORK_AUDIT_REQUEST_BUDGETS: Readonly<Record<string, number>> = {
    '/profile': 9,
    '/statistics': 9,
    '/weekly-check-in': 10,
    '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03': 11,
};
const ACCESSIBILITY_STABILITY_CSS = `
    *,
    *::before,
    *::after {
        animation: none !important;
        scroll-behavior: auto !important;
        transition: none !important;
    }
`;
const ACCESSIBILITY_ROUTES = [
    '/dashboard',
    '/products',
    '/products/add',
    '/meals',
    '/meals/add',
    '/recipes',
    '/recipes/add',
    '/explore',
    '/shopping-lists',
    '/goals',
    '/statistics',
    '/weight-history',
    '/waist-history',
    '/cycle-tracking',
    '/meal-plans',
    '/weekly-check-in',
    '/lessons',
    '/gamification',
    '/fasting',
    '/premium',
    '/profile',
    '/dietologist',
    '/recommendations',
] as const;
const NETWORK_AUDIT_ROUTES = [
    ...ACCESSIBILITY_ROUTES,
    '/products/bd8133e3-7167-5e38-9214-f975aac717db/edit',
    '/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d/edit',
    '/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48/edit',
    '/meal-plans/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3',
    '/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966',
    '/dietologist/clients/df5c8427-d6a2-5bf0-94cf-de5001707c03',
    '/dietologist-invitations/822dbe9e-71d7-5da5-b6f0-40ac2dc168bf',
] as const;
test.describe('client smoke', () => {
    test('renders public landing page', async ({ page }) => {
        await page.goto('/');

        await expect(page.locator('fd-hero')).toBeVisible();
        await expect(page.locator('fd-features')).toBeVisible();
    });

    test('opens auth dialog from auth query param', async ({ page }) => {
        await page.goto('/?auth=login');

        await expect(page.locator('fd-auth-dialog fd-auth')).toBeVisible();
        await expect(page.locator('fd-auth input#auth-login-email')).toBeVisible();
    });
});

test.describe('client auth smoke', () => {
    test('renders one standalone sign-in and registration form on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/mobile/login');

        const auth = page.locator('fd-auth');
        await expect(auth).toHaveCount(1);
        await expect(auth.getByText('Food Diary', { exact: true })).toBeVisible();
        await expect(auth.getByRole('heading', { name: 'Sign in or create an account', level: 1, exact: true })).toBeVisible();
        await expect(auth.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(auth.getByTestId('email-code-entry')).toBeVisible();
        await expect(auth.getByTestId('password-entry')).toBeVisible();
        await expect(auth.getByRole('tab')).toHaveCount(0);
        await expect(auth.getByRole('checkbox')).toHaveCount(0);
        await expect(auth.locator('a[href="/terms-of-service"]')).toBeVisible();
        await expect(auth.locator('a[href="/privacy-policy"]')).toBeVisible();
        await expectNoHorizontalOverflowAsync(page);
    });

    test('routes an invalid email verification link back to login', async ({ page }) => {
        await page.goto('/verify-email');

        await expect(page.getByRole('heading', { name: 'Email verification', level: 1 })).toBeVisible();
        await expect(page.getByText('Verification link is invalid or expired.')).toBeVisible();
        await page.getByRole('button', { name: 'Back to login' }).click();

        await expect(page).toHaveURL(/\?auth=login$/);
        await expect(page.locator('fd-auth-dialog fd-auth')).toBeVisible();
    });

    test('keeps email verification request failures retryable', async ({ page }) => {
        let verificationAttempts = 0;
        await page.route('**/api/v1/auth/verify-email', async route => {
            verificationAttempts += 1;
            await route.fulfill({ status: 400, contentType: 'application/json', body: '{}' });
        });

        await page.goto('/verify-email?userId=e6785a80-61a4-5114-a8db-66feada82a8f&token=invalid-token');
        const verification = page.getByRole('region', { name: 'Email verification', exact: true });
        await expect(verification.getByText("We couldn't verify the email. Try again or request a new link.")).toBeVisible();
        await verification.getByRole('button', { name: 'Try again', exact: true }).click();
        await expect(verification.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();

        await expect.poll(() => verificationAttempts).toBe(2);
    });

    test('keeps password reset form available after an API error', async ({ page }) => {
        await page.route('**/api/v1/auth/password-reset/confirm', async route => {
            await route.fulfill({ status: 400, contentType: 'application/json', body: '{}' });
        });

        await page.goto('/reset-password?userId=e6785a80-61a4-5114-a8db-66feada82a8f&token=invalid-token');
        const form = page.getByRole('region', { name: 'New password', exact: true }).locator('form');
        const password = form.getByLabel('New password', { exact: true });
        const confirmation = form.getByLabel('Confirm new password', { exact: true });
        const save = form.getByRole('button', { name: 'Save new password', exact: true });
        await password.fill('reviewPass123');
        await confirmation.fill('reviewPass123');
        await save.click();

        await expect(form.getByText("We couldn't reset the password. Please try again.")).toBeVisible();
        await expect(password).toHaveValue('reviewPass123');
        await expect(confirmation).toHaveValue('reviewPass123');
        await expect(save).toBeEnabled();
    });

    test('renders and updates email verification pending state on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await authenticateUserAsync(page, 'User', false);
        await mockAuthenticatedClientApiAsync(page);
        const verification = await installVerificationHubAsync(page);
        await page.route('**/api/v1/users/info', async route => {
            await route.fulfill(jsonResponse({ ...createUser(), isEmailConfirmed: false }));
        });
        await page.route('**/api/v1/auth/verify-email/resend', async route => {
            await route.fulfill({ status: 204 });
        });

        await page.goto('/verify-pending');
        await expect(page.getByRole('heading', { name: 'Check your email', level: 1 })).toBeVisible();
        await expect.poll(() => verification.handshakes).toBe(1);
        await page.getByRole('button', { name: "I've verified, refresh status" }).click();
        await expect(page.getByText('Still not confirmed. Please check your inbox or spam folder.')).toBeVisible();
        await page.getByRole('button', { name: 'Send again' }).click();
        await expect(page.getByText('Verification email sent.')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Send again' })).toBeDisabled();
        await expectNoHorizontalOverflowAsync(page);
    });
});

function configuredCycle(): Record<string, unknown> {
    return {
        id: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000001',
        mode: 0,
        goal: 0,
        reproductiveState: 0,
        confidence: 1,
        hideFromDashboard: false,
        trackingStartDate: '2026-04-01T00:00:00.000Z',
        averageCycleLength: 28,
        averagePeriodLength: 5,
        lutealLength: 14,
        isRegular: true,
        isOnboardingComplete: true,
        showFertilityEstimates: false,
        discreetNotifications: true,
        bleedingEntries: [],
        symptoms: [],
        factors: [],
        fertilitySignals: [],
        menstrualEpisodes: [],
        predictions: null,
    };
}

async function mockConfiguredCycleAsync(page: Page): Promise<void> {
    await page.route(
        url => url.pathname === '/api/v1/cycles/current/nutrition-summary',
        async route => route.fulfill({ status: 204 }),
    );
    await page.route(
        url => url.pathname === '/api/v1/cycles/current',
        async route => route.fulfill(jsonFixture(fixtureContract, 'GET', '/api/v1/cycles/current', configuredCycle())),
    );
}

test.describe('dashboard cycle navigation', () => {
    for (const viewport of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
    ]) {
        test(`opens the configured cycle card by pointer and keyboard at ${viewport.width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize(viewport);
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await mockConfiguredCycleAsync(page);
            const cycle = configuredCycle();
            await page.route('**/api/v1/dashboard?**', async route =>
                route.fulfill(
                    jsonFixture(fixtureContract, 'GET', '/api/v1/dashboard', {
                        ...createDashboardSnapshot(),
                        currentCycle: cycle,
                    }),
                ),
            );
            await page.goto('/dashboard');
            const card = page.locator('fd-cycle-summary-card');
            await page.locator('fd-dashboard-cycle-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
            const link = card.getByRole('link', { name: 'Journal', exact: true });
            const week = card.getByRole('group', { name: 'Cycle week' });
            await expect(week.getByRole('button')).toHaveCount(DASHBOARD_WEEK_DAYS);
            const monday = week.getByRole('button').first();
            await monday.click();
            await expect(monday).toHaveAttribute('aria-pressed', 'true');
            await expect(link).toHaveAttribute('href', /^\/cycle-tracking\?date=\d{4}-\d{2}-\d{2}$/u);
            const selectedJournal = await link.getAttribute('href');
            await link.click();
            await expect(page).toHaveURL(url => `${url.pathname}${url.search}` === selectedJournal);
            await expect(page.getByRole('heading', { name: 'Cycle', level: 1, exact: true })).toBeVisible();
            await page.goto('/dashboard');
            await page.locator('fd-dashboard-cycle-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
            await expect(link).toBeVisible();
            const edit = card.getByRole('button', { name: 'Log', exact: true });
            await edit.press('Enter');
            const close = card.getByRole('button', { name: 'Close', exact: true });
            await expect(close).toBeFocused();
            await close.press('Escape');
            await expect(edit).toBeFocused();
            await link.focus();
            await expect(link).toBeFocused();
            await page.screenshot({ path: testInfo.outputPath(`cycle-focus-${viewport.width}.png`), fullPage: true });
            await link.press('Enter');
            await expect(page).toHaveURL(/\/cycle-tracking\?date=\d{4}-\d{2}-\d{2}$/u);
            await page.goto('/dashboard');
            await page.locator('fd-dashboard-cycle-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
            await expect(link).toBeVisible();
            await toggleDashboardSettingsAsync(page);
            await page.getByRole('button', { name: 'Cycle', exact: true }).click();
            await expect(page).toHaveURL(/\/dashboard$/u);
        });
    }
});

async function mockWeeklyReportAsync(page: Page): Promise<{ views: number; monday: string }> {
    const state = { views: 0, monday: '' };
    const dayMs = 86_400_000;
    const daysPerWeek = 7;
    const dateLength = 10;
    const id = '00000000-0000-4000-8000-000000000721';
    const base = '**/api/v1/weekly-check-in/analyses';
    const period = (): WeeklyAnalysisSummaryHttpResponse => ({
        id,
        status: 'ready',
        trial: false,
        viewed: state.views > 0,
        localStart: state.monday,
        localEnd: new Date(Date.parse(state.monday) + (daysPerWeek - 1) * dayMs).toISOString().slice(0, dateLength),
        startUtc: `${state.monday}T00:00:00Z`,
        endUtc: new Date(Date.parse(state.monday) + daysPerWeek * dayMs).toISOString(),
        timeZoneId: 'UTC',
    });
    await page.route(`${base}?*`, async route => {
        const params = new URL(route.request().url()).searchParams;
        state.monday = params.get('WeekStart') ?? params.get('weekStart') ?? '';
        await route.fulfill(jsonResponse({ availability: 'available', selected: period(), weeks: [period()] }));
    });
    await page.route(`${base}/${id}`, async route =>
        route.fulfill(
            jsonResponse({
                period: period(),
                diaryChanged: true,
                summary: '<i>Food Diary</i>',
                strengths: [],
                recommendations: [],
                observations: [],
                focus: { title: 'Test focus' },
                loggedDays: 5,
                comparableDays: 3,
                limited: false,
                comparisons: [],
            }),
        ),
    );
    await page.route(`${base}/${id}/viewed`, async route => {
        expect(route.request().method()).toBe('PUT');
        state.views++;
        await route.fulfill({ status: 204 });
    });
    return state;
}

test('weekly AI link survives sign-in and opens the precise trial period', async ({ page }) => {
    const id = '00000000-0000-4000-8000-000000000731';
    const target = `/weekly-check-in?analysisId=${id}`;
    const auth = await installClientAuthApiAsync(page, createUser());
    await page.route('**/api/v1/auth/login', async route => {
        auth.authenticated = true;
        await route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: ['User'], user: auth.user }));
    });
    await page.route('**/api/v1/weekly-**', async route => {
        const request = route.request();
        await route.fulfill(createClientApiResponse(fixtureContract, request.method(), new URL(request.url()).pathname));
    });
    const base = `**/api/v1/weekly-check-in/analyses/${id}`;
    await page.route(base, async route =>
        route.fulfill(
            jsonResponse({
                period: {
                    id,
                    trial: true,
                    status: 'ready',
                    viewed: true,
                    localStart: '2026-03-11',
                    localEnd: '2026-03-18',
                    startUtc: '2026-03-11T13:45:00Z',
                    endUtc: '2026-03-18T13:45:00Z',
                    timeZoneId: 'UTC',
                },
                diaryChanged: false,
                summary: 'Trial report from notification',
                strengths: [],
                recommendations: [],
                observations: [],
                loggedDays: 8,
                comparableDays: 5,
                limited: false,
                comparisons: [],
            }),
        ),
    );
    await page.goto(target);
    await expect(page).toHaveURL(url => url.searchParams.get('returnUrl') === target);
    await page.getByLabel('Email', { exact: true }).fill('weekly@example.test');
    await page.getByTestId('password-entry').click();
    await page.getByLabel('Password', { exact: true }).fill('SyntheticPassword123!');
    await page.getByRole('button', { name: 'Login', exact: true }).click();
    await expect(page).toHaveURL(target);
    const reader = page.locator('fd-analysis-dialog');
    await expect(reader.getByRole('heading', { name: 'Trial review', exact: true })).toBeVisible();
    const report = reader.locator('fd-analysis-report article');
    await expect(report).toContainText('Trial report from notification');
    await expect(report).toContainText(/Mar 11\s*–\s*18, 2026/u, { useInnerText: true });
    await page.reload();
    await expect(report).toContainText('Trial report from notification');
});

test.describe('weekly AI', () => {
    for (const language of ['ru', 'en'] as const) {
        test(`opens last week by keyboard and preserves it on reload in ${language}`, async ({ page }) => {
            await page.setViewportSize({ width: 320, height: 568 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.addInitScript(locale => {
                localStorage.setItem('fd_language', locale);
            }, language);
            const user = { ...createUser(), language };
            await page.route('**/api/v1/auth/session', async route =>
                route.fulfill(
                    jsonResponse({
                        sessionId: '00000000-0000-4000-8000-000000000002',
                        roles: ['User'],
                        user,
                    }),
                ),
            );
            await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
            const state = await mockWeeklyReportAsync(page);
            await page.goto('/weekly-check-in');
            const panel = page.locator('fd-weekly-analysis');
            const read = panel.getByRole('button', {
                name: language === 'ru' ? 'Читать разбор' : 'Read review',
                exact: true,
            });
            const reader = page.locator('fd-analysis-dialog');
            await expect(read).toBeVisible();
            await expect(panel).toContainText('<i>Food Diary</i>');
            await expect(reader).toHaveCount(0);
            expect(state.views).toBe(0);
            await page.getByRole('button', { name: language === 'ru' ? 'История' : 'History', exact: true }).press('Enter');
            await reader.getByRole('button', { name: language === 'ru' ? /Новый ИИ-разбор/u : /New AI review/u }).press('Enter');
            await expect(page).toHaveURL(url => url.searchParams.get('weekStart') === state.monday);
            await expect(reader).toHaveCount(0);
            expect(state.views).toBe(0);
            await read.focus();
            await expect(read).toBeFocused();
            await read.press('Enter');
            const report = reader.locator('fd-analysis-report');
            await expect(report.locator('footer')).toContainText(
                language === 'ru' ? 'не заменяет консультацию врача' : 'does not replace advice',
            );
            await expect(report).toContainText('<i>Food Diary</i>');
            await expect(report).toContainText('Test focus');
            await expect.poll(() => state.views).toBe(1);
            await page.keyboard.press('Escape');
            await expect(reader).toHaveCount(0);
            const monday = state.monday;
            await page.reload();
            await expect(read).toBeVisible();
            await expect(panel).toContainText('<i>Food Diary</i>');
            await expect(reader).toHaveCount(0);
            expect(state.monday).toBe(monday);
            expect(
                await panel.evaluate(
                    node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().right <= window.innerWidth,
                ),
            ).toBe(true);
            expect(state.views).toBe(1);
        });
    }
});

test.describe('authenticated client smoke', () => {
    test('mobile dashboard customization opens from the menu or footer and can close without changes', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.goto('/dashboard');
        const target = page.locator('[data-tour-id="dashboard-layout-settings"]');
        const action = page.getByRole('button', { name: 'Customize home screen', exact: true });
        await expect(action).toBeVisible();
        await expect(target).toHaveCount(1);
        await expect(action).toHaveCSS('height', '44px');
        await expect(action.locator('.fd-ui-button__content')).toHaveCSS('height', '36px');
        await page.getByRole('button', { name: 'More actions', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Customize home screen' }).click();
        const hint = page.locator('fd-dashboard-edit-hint');
        await expect(hint).toBeFocused();
        await hint.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(hint).toHaveCount(0);
        await action.scrollIntoViewIfNeeded();
        await expect(action).toBeInViewport({ ratio: 1 });
        await action.press('Enter');
        await expect(hint).toBeFocused();
        await expect(hint).toBeInViewport({ ratio: 1 });
        await hint.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(hint).toHaveCount(0);
        await expect(action).toBeVisible();
    });
});

async function checkDashboardEditorAsync(page: Page): Promise<void> {
    const summary = page.locator('[data-tour-id="dashboard-summary"]');
    const settings = page.locator('[data-tour-id="dashboard-layout-settings"] button');
    const fasting = page.locator('.dashboard__block--fasting');
    await expect(summary).toBeVisible();
    await expect(fasting).toHaveCount(0);
    const writes: string[] = [];
    page.on('request', request => {
        if (request.method() === 'PATCH' && new URL(request.url()).pathname.endsWith('/users/info')) {
            writes.push(request.url());
        }
    });

    await settings.click();
    await expect(summary).toBeDisabled();
    await expect(summary).toHaveAttribute('aria-pressed', 'true');
    await expect(summary).toHaveAttribute('aria-description', /^(?!DASHBOARD\.)\S/u);
    const locked = await summary.getAttribute('aria-description');
    await expect(summary.getByText(locked ?? '', { exact: true })).toBeVisible();
    await summary.press('Enter');
    await expect(summary).toHaveAttribute('aria-pressed', 'true');

    const hydration = page.locator('[data-tour-id="dashboard-hydration"]');
    await expect(hydration.locator('[inert][aria-hidden="true"] button').first()).toBeAttached();
    await expect(hydration.getByRole('button')).toHaveCount(0);
    await expect(fasting).toHaveRole('button');
    await expect(fasting).toHaveAttribute('aria-pressed', 'true');
    await expect(fasting).toHaveCSS('cursor', 'pointer');
    await expect(fasting.locator('.dashboard-edit-choice')).toBeVisible();
    await fasting.press('Space');
    await expect(fasting).toHaveAttribute('aria-pressed', 'false');
    await expect(fasting).toBeFocused();
    await expect(fasting).toHaveCSS('cursor', 'pointer');
    await fasting.click();
    await expect(fasting).toHaveAttribute('aria-pressed', 'true');
    await settings.click();
    await expect(page.locator('.dashboard--editing')).toHaveCount(0);
    await expect(fasting).toHaveCount(0);
    await expect(summary).not.toHaveAttribute('aria-pressed');
    expect(writes).toEqual([]);
}

test.describe('authenticated dashboard smoke', () => {
    for (const viewport of [
        { width: 1440, height: 900 },
        { width: 390, height: 844 },
    ]) {
        test(`keeps dashboard edit choices accessible at ${viewport.width}px`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.goto('/dashboard');
            await checkDashboardEditorAsync(page);
        });

        test(`persists Dynamics visibility during dashboard customization at ${viewport.width}px`, async ({ page }) => {
            await page.setViewportSize(viewport);
            await authenticateUserAsync(page);
            let user = createUser();
            await mockAuthenticatedClientApiAsync(page, () => user);
            await page.route('**/api/v1/users/info', async route => {
                if (route.request().method() === 'PATCH') {
                    const request = route.request().postDataJSON() as { dashboardLayout: UserHttpResponse['dashboardLayout'] };
                    user = { ...user, dashboardLayout: request.dashboardLayout };
                }
                await route.fulfill(jsonFixture(fixtureContract, route.request().method(), '/api/v1/users/info', user));
            });
            await page.route('**/api/v1/dashboard?**', async route => {
                await route.fulfill(
                    jsonFixture(fixtureContract, 'GET', '/api/v1/dashboard', {
                        ...createDashboardSnapshot(),
                        dashboardLayout: user.dashboardLayout,
                    }),
                );
            });
            await page.goto('/dashboard');
            const card = page.locator('fd-nutrition-weekly-trend-card');
            await expect(card).toBeVisible();
            await toggleDashboardSettingsAsync(page);
            const toggle = page.getByRole('button', { name: 'Dynamics', exact: true });
            await expect(toggle).toHaveAttribute('aria-pressed', 'true');
            await toggle.click();
            await expect(toggle).toHaveAttribute('aria-pressed', 'false');
            await toggle.press('Enter');
            await expect(toggle).toHaveAttribute('aria-pressed', 'true');
            await toggle.press('Space');
            await expect(toggle).toHaveAttribute('aria-pressed', 'false');
            await toggleDashboardSettingsAsync(page);
            await expect(card).toHaveCount(0);
            await page.reload();
            await expect(page.locator('fd-dashboard')).toBeVisible();
            await expect(card).toHaveCount(0);
            await toggleDashboardSettingsAsync(page);
            await page.getByRole('button', { name: 'Dynamics', exact: true }).click();
            await toggleDashboardSettingsAsync(page);
            await expect(card).toBeVisible();
        });
    }

    test('redirects authenticated user from landing to dashboard', async ({ page }) => {
        await authenticateUserAsync(page);
        const notifications = await mockAuthenticatedClientApiAsync(page);

        await page.goto('/');

        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(page.locator('fd-dashboard')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'My day' })).toBeVisible();
        await expect.poll(() => notifications.handshakes).toBe(1);
    });
});

test.describe('dashboard nutrient colors', () => {
    for (const theme of ['ocean', 'leaf', 'dark']) {
        test(`keeps protein turquoise and carbohydrate blue across dashboard visuals in ${theme}`, async ({ page }, testInfo) => {
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.route('**/api/v1/dashboard?**', async route =>
                route.fulfill(
                    jsonFixture(fixtureContract, 'GET', '/api/v1/dashboard', {
                        ...createDashboardSnapshot(),
                        weeklyCalories: [{ date: '2026-04-19T00:00:00.000Z', calories: 820, proteins: 60, fats: 28, carbs: 82, fiber: 14 }],
                    }),
                ),
            );
            await page.goto('/dashboard');
            await expect(page.locator('fd-nutrition-weekly-trend-card')).toBeVisible();
            await page.locator('html').evaluate((root, value) => {
                root.setAttribute('data-theme', value);
            }, theme);
            for (const nutrient of [
                {
                    summary: 'protein',
                    swatch: 'proteins',
                    segment: 0,
                    color: theme === 'dark' ? 'rgb(20, 184, 166)' : 'rgb(15, 118, 110)',
                    plot: theme === 'dark' ? 'rgb(69, 205, 189)' : 'rgb(13, 150, 141)',
                },
                {
                    summary: 'carbs',
                    swatch: 'carbs',
                    segment: 2,
                    color: theme === 'dark' ? 'rgb(59, 130, 246)' : 'rgb(3, 105, 161)',
                    plot: theme === 'dark' ? 'rgb(100, 187, 245)' : 'rgb(48, 150, 223)',
                },
            ]) {
                await expect(page.locator(`.day-summary__nutrient--${nutrient.summary} fd-ui-icon`)).toHaveCSS('color', nutrient.color);
                await expect(page.locator(`.nutrition-trend__metric--${nutrient.swatch} .nutrition-trend__marker`)).toHaveCSS(
                    'background-color',
                    nutrient.plot,
                );
                await expect(page.locator('fd-nutrition-weekly-trend-card .trend__bar > span').nth(nutrient.segment)).toHaveCSS(
                    'background-color',
                    nutrient.plot,
                );
            }
            await page.screenshot({ path: testInfo.outputPath(`nutrients-${theme}.png`), fullPage: true });
        });
    }
});

test.describe('authenticated accessibility', () => {
    for (const viewport of [
        { name: 'desktop', width: 1440, height: 900 },
        { name: 'mobile', width: 390, height: 844 },
    ] as const) {
        test(`has no detectable WCAG A/AA violations on ${viewport.name} routes`, async ({ page }, testInfo) => {
            test.setTimeout(ACCESSIBILITY_TEST_TIMEOUT_MS);
            const runtimeErrors: string[] = [];
            page.on('pageerror', error => runtimeErrors.push(error.message));
            page.on('console', message => {
                if (message.type() === 'error' && message.text().startsWith('ERROR')) {
                    runtimeErrors.push(message.text());
                }
            });
            await page.setViewportSize(viewport);
            await page.addInitScript(
                (tokens: { user: string; dietologist: string }) => {
                    const token = window.location.pathname === '/dietologist' ? tokens.dietologist : tokens.user;
                    window.sessionStorage.setItem('fooddiary.fixture.role', token);
                    window.sessionStorage.setItem('fooddiary.fixture.userId', '00000000-0000-4000-8000-000000000001');
                    window.sessionStorage.setItem('fooddiary.fixture.emailConfirmed', 'true');
                    window.sessionStorage.setItem('fooddiary.fixture.mustChangePassword', 'false');
                },
                { user: 'User', dietologist: 'Dietologist' },
            );
            await mockAuthenticatedClientApiAsync(page);

            for (const route of ACCESSIBILITY_ROUTES) {
                await page.goto(route);
                if (route === '/fasting') {
                    await expect(page.getByRole('heading', { name: 'Choose a mode', level: 2 })).toBeVisible();
                    const modes = page.locator('fd-fasting-mode-cards');
                    for (const name of [/^Every day\b/u, /^One time\b/u, /^By day\b/u]) {
                        await expect(modes.getByRole('button', { name })).toBeVisible();
                    }
                }
                await stabilizeAccessibilityPageAsync(page, route);
                await expect(page).toHaveURL(url => url.pathname === route);
                const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();

                expect(results.violations, `Accessibility violations on ${route} (${viewport.name})`).toEqual([]);
                expect.soft(runtimeErrors, `Runtime errors on ${route} (${viewport.name})`).toEqual([]);
                if (route === '/products') {
                    const favorite = page.getByRole('button', { name: 'Add to favorites, Greek yogurt', exact: true });
                    await favorite.focus();
                    await expect(page.getByRole('tooltip')).toHaveText('Add to favorites');
                    await expect(favorite).toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
                    await favorite.blur();
                    await expect(page.getByRole('tooltip')).toHaveCount(0);
                    await page.screenshot({ path: testInfo.outputPath(`products-${viewport.name}.png`) });
                }
                runtimeErrors.length = 0;
            }
        });

        test(`active fasting timer and history are accessible on ${viewport.name}`, async ({ page }) => {
            const { runtimeErrors } = observeNetworkAudit(page);
            await page.setViewportSize(viewport);
            await page.clock.setFixedTime(new Date('2026-04-19T15:00:00Z'));
            await prepareResponsivePageAsync(page, '/fasting');
            await page.route('**/api/v1/fasting/overview*', async route => {
                const currentSession = { ...createDashboardRegressionFast('Intermittent'), id: fixtureUuid('fasting-accessibility') };
                await route.fulfill(
                    jsonFixture(fixtureContract, 'GET', route.request().url(), { ...createFastingOverview(), currentSession }),
                );
            });

            await page.goto('/fasting');
            const progress = page.getByRole('progressbar', { name: 'Fasting window', exact: true });
            await expect(progress).toBeVisible();
            await expect(progress).toHaveAttribute('aria-valuenow', '25');
            await expect(page.getByRole('button', { name: 'History', exact: true })).toBeVisible();
            const clock = page.getByRole('button', { name: /Switch between elapsed and remaining time/u });
            await expect(clock).toHaveAccessibleName(/^Time left to fast 12:00:00\./u);
            await stabilizeAccessibilityPageAsync(page, '/fasting');
            const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
            expect(results.violations).toEqual([]);
            await clock.press('Enter');
            await expect(clock).toHaveAccessibleName(/^Elapsed 04:00:00\./u);
            expect(runtimeErrors).toEqual([]);
        });
    }
});

async function prepareResponsivePageAsync(page: Page, routePath: string): Promise<void> {
    await authenticateUserAsync(page, routePath.startsWith('/dietologist') ? 'Dietologist' : 'User');
    await mockAuthenticatedClientApiAsync(page);
    if (routePath === '/cycle-tracking') {
        await mockConfiguredCycleAsync(page);
    }
}

test.describe('shared responsive density', () => {
    for (const viewport of [
        { name: 'mobile', width: 393, height: 852, touch: true },
        { name: 'desktop', width: 1440, height: 1000, touch: false },
        { name: 'compact desktop', width: 1000, height: 900, touch: false },
    ] as const) {
        test(`keeps shared headers and actions consistent on ${viewport.name}`, async ({ browser }, testInfo) => {
            test.setTimeout(NETWORK_AUDIT_TEST_TIMEOUT_MS);
            const context = await browser.newContext({ viewport, hasTouch: viewport.touch, isMobile: viewport.touch });
            const observations = [];
            try {
                for (const routePath of NETWORK_AUDIT_ROUTES) {
                    const page = await context.newPage();
                    await prepareResponsivePageAsync(page, routePath);
                    await page.goto(routePath);
                    await expect(page.locator('html')).toHaveAttribute('data-i18n-ready', 'en');
                    await expectAuthenticatedHeadingAsync(page, routePath);
                    await expect(page).toHaveURL(url => url.pathname === routePath);
                    const observation = await page.evaluate(() => {
                        const heading = document.querySelector('main h1');
                        const header = document.querySelector('fd-page-header header');
                        const controls = Array.from(document.querySelectorAll<HTMLButtonElement>('.fd-ui-button--appearance-toolbar'))
                            .filter(node => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden')
                            .map(node => ({
                                name: node.getAttribute('aria-label'),
                                width: node.getBoundingClientRect().width,
                                height: node.getBoundingClientRect().height,
                            }));
                        const frame = document.querySelector('.day-summary .overview');
                        return {
                            route: location.pathname,
                            titleSize: heading === null ? 0 : Number.parseFloat(getComputedStyle(heading).fontSize),
                            headerPadding: header === null ? 0 : Number.parseFloat(getComputedStyle(header).paddingTop),
                            overflow: document.documentElement.scrollWidth > window.innerWidth,
                            controls,
                            summaryGap: frame === null ? null : Number.parseFloat(getComputedStyle(frame).rowGap),
                        };
                    });
                    observations.push(observation);
                    expect.soft(observation.overflow, `Horizontal overflow on ${routePath}`).toBe(false);
                    if (viewport.touch) {
                        expect(observation.titleSize, `Compact mobile title on ${routePath}`).toBeLessThanOrEqual(
                            MOBILE_PAGE_TITLE_MAX_SIZE,
                        );
                        expect
                            .soft(observation.headerPadding, `Compact mobile header on ${routePath}`)
                            .toBeLessThanOrEqual(MOBILE_HEADER_MAX_PADDING);
                    }
                    for (const control of observation.controls) {
                        const expectedSize = viewport.touch ? MOBILE_ACTION_SIZE : DESKTOP_TOOLBAR_ACTION_SIZE;
                        expect.soft(control.width, `Toolbar width on ${routePath}: ${control.name}`).toBeCloseTo(expectedSize, 0);
                        expect.soft(control.height, `Toolbar height on ${routePath}: ${control.name}`).toBeCloseTo(expectedSize, 0);
                    }
                    if (observation.summaryGap !== null) {
                        expect
                            .soft(observation.summaryGap, 'Summary header-to-content spacing')
                            .toBeLessThanOrEqual(viewport.touch ? MOBILE_CARD_CONTENT_MAX_GAP : DESKTOP_CARD_CONTENT_MAX_GAP);
                    }
                    await page.close();
                }
            } finally {
                await testInfo.attach('responsive-density.json', {
                    body: Buffer.from(JSON.stringify(observations, null, 2)),
                    contentType: 'application/json',
                });
                await context.close();
            }
        });
    }
});

test.describe('shared page content spacing', () => {
    for (const uiStyle of ['classic', 'modern'] as const) {
        for (const viewport of [
            { width: 393, height: 852 },
            { width: 768, height: 1024 },
            { width: 1440, height: 1000 },
        ]) {
            test(`${uiStyle}-header-spacing-${viewport.width}px`, async ({ page }, testInfo) => {
                test.setTimeout(NETWORK_AUDIT_TEST_TIMEOUT_MS);
                const runtimeErrors: string[] = [];
                page.on('pageerror', error => runtimeErrors.push(error.message));
                await page.setViewportSize(viewport);
                await authenticateUserAsync(page, 'Dietologist');
                await mockAuthenticatedClientApiAsync(page);
                await mockConfiguredCycleAsync(page);
                const user = { ...createUser(), uiStyle };
                await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
                await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
                await page.route('**/api/v1/auth/session', async route =>
                    route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: ['Dietologist'], user })),
                );
                const observations = [];
                for (const routePath of NETWORK_AUDIT_ROUTES) {
                    await page.goto(routePath);
                    await expect(page.locator('main h1').first(), routePath).toBeVisible();
                    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                    await expect(page).toHaveURL(url => url.pathname === routePath);
                    // The invitation is a standalone card with its heading inside the content.
                    if (routePath.startsWith('/dietologist-invitations/')) {
                        continue;
                    }
                    const header = page.locator('fd-page-header, .dietologist-clients__header, .client-dashboard__header');
                    await expect(header).toBeVisible();
                    const observation = await header.evaluate(readPageSpacing);
                    observations.push(observation);
                    expect.soft(observation.expectedGap, 'The shared page header gap must resolve').toBeGreaterThan(0);
                    expect.soft(observation.bodyGap, `Header-to-content gap on ${routePath}`).toBeCloseTo(observation.expectedGap, 0);
                    expect
                        .soft(observation.contentGap, `First visible content gap on ${routePath}`)
                        .toBeCloseTo(observation.expectedGap, 0);
                    expect.soft(observation.bottomPadding, `Page bottom padding on ${routePath}`).toBeCloseTo(observation.expectedGap, 0);
                    expect.soft(observation.bodyBottomPadding, `Content must not duplicate bottom padding on ${routePath}`).toBe(0);
                    for (const peerGap of observation.peerGaps) {
                        expect.soft(peerGap, `Peer-card gap on ${routePath}`).toBeCloseTo(observation.expectedGap, 0);
                    }
                    if (observation.finalCardGap !== null) {
                        expect
                            .soft(observation.finalCardGap, `Last card to page boundary on ${routePath}`)
                            .toBeCloseTo(observation.expectedGap, 0);
                    }
                    if (['/dashboard', '/weight-history', '/waist-history', '/fasting'].includes(routePath)) {
                        await page.screenshot({ path: testInfo.outputPath(`${routePath.slice(1)}.png`) });
                    }
                }
                await testInfo.attach('page-content-spacing.json', {
                    body: Buffer.from(JSON.stringify(observations, null, 2)),
                    contentType: 'application/json',
                });
                expect(runtimeErrors).toEqual([]);
            });
        }
    }
});

test.describe('authenticated network audit', () => {
    test('@network-audit has no duplicate GET requests or failed API responses on initial route load', async ({ browser }, testInfo) => {
        test.setTimeout(NETWORK_AUDIT_TEST_TIMEOUT_MS);
        const report: NetworkAuditRouteResult[] = [];

        for (const routePath of NETWORK_AUDIT_ROUTES) {
            const page = await browser.newPage();
            const { requests, runtimeErrors, isSettled } = observeNetworkAudit(page);

            await authenticateUserAsync(page, routePath.startsWith('/dietologist') ? 'Dietologist' : 'User');
            const notifications = await mockAuthenticatedClientApiAsync(page);
            await page.goto(routePath);
            await expect(page.locator('body')).toBeVisible();
            await expect(page.locator('html')).toHaveAttribute('data-i18n-ready', /^(?:en|ru)$/u);
            await expect(page.locator('main router-outlet + *').last()).toBeVisible();
            await expect(page).toHaveURL(url => url.pathname === routePath);
            const counterPath = '/api/v1/notifications/unread-count';
            const counterRequests = (): string[] =>
                requests
                    .filter(request => request.method === 'GET' && request.resource.split('?')[0] === counterPath)
                    .map(request => request.resource);
            await expect
                .poll(counterRequests, { message: `Notification count on ${routePath}` })
                .toContain(`${counterPath}?badgeOnly=true`);
            await expect.poll(isSettled).toBe(true);
            const reads = requests.filter(request => request.method === 'GET').map(request => request.resource.split('?')[0]);
            if (routePath === '/goals' || routePath === '/meals' || routePath === '/recommendations' || routePath.startsWith('/meals/')) {
                expect.soft(reads, `Reuse restored profile on ${routePath}`).not.toContain('/api/v1/users/info');
            }
            if (routePath === '/recommendations') {
                expect.soft(reads.filter(path => path?.startsWith('/api/v1/client-tasks') === true)).toEqual(['/api/v1/client-tasks/plan']);
            }
            expect.soft(counterRequests(), `Only the initial badge on ${routePath}`).toEqual([`${counterPath}?badgeOnly=true`]);
            expect.soft(notifications.handshakes, `Notification handshakes on ${routePath}`).toBe(1);
            expect
                .soft(
                    requests.filter(
                        request =>
                            request.method === 'GET' &&
                            ['/api/v1/notifications', '/api/v1/notifications/overview'].includes(request.resource),
                    ),
                    `Separate notification reads on ${routePath}`,
                )
                .toEqual([]);
            expect.soft(runtimeErrors, `Runtime errors on ${routePath}`).toEqual([]);

            const duplicateGets = findDuplicateGetRequests(requests);
            const failedRequests = requests.filter(request => request.status === 0 || request.status >= API_ERROR_STATUS_MIN);
            report.push({
                route: routePath,
                requestCount: requests.length,
                uniqueRequestCount: new Set(requests.map(request => `${request.method} ${request.resource}`)).size,
                duplicateGets,
                failedRequests,
                requests,
            });

            await page.close();
        }

        await testInfo.attach('network-audit.json', {
            body: Buffer.from(JSON.stringify(report, null, 2), 'utf8'),
            contentType: 'application/json',
        });
        const reportTable = formatNetworkAuditTable(report);
        await testInfo.attach('network-audit.md', {
            body: Buffer.from(reportTable, 'utf8'),
            contentType: 'text/markdown',
        });
        process.stdout.write(`\n${reportTable}\n`);

        const routesWithDuplicateGets = report.filter(result => result.duplicateGets.length > 0);
        const routesWithFailedRequests = report.filter(result => result.failedRequests.length > 0);
        const routesOverRequestBudget = report.filter(
            result => result.requestCount > (NETWORK_AUDIT_REQUEST_BUDGETS[result.route] ?? NETWORK_AUDIT_DEFAULT_MAX_REQUESTS),
        );
        expect.soft(routesWithDuplicateGets, formatNetworkAuditFailures('Duplicate GET requests', routesWithDuplicateGets)).toEqual([]);
        expect.soft(routesWithFailedRequests, formatNetworkAuditFailures('Failed API requests', routesWithFailedRequests)).toEqual([]);
        expect
            .soft(routesOverRequestBudget, formatNetworkAuditFailures('API request budget exceeded', routesOverRequestBudget))
            .toEqual([]);
    });
});

function observeNetworkAudit(page: Page): {
    requests: NetworkAuditRequest[];
    runtimeErrors: string[];
    isSettled: () => boolean;
} {
    const requests: NetworkAuditRequest[] = [];
    const runtimeErrors: string[] = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error' && message.text().startsWith('ERROR')) {
            runtimeErrors.push(message.text());
        }
    });
    const pendingRequests = new Set<Request>();
    let lastApiActivity = Date.now();
    page.on('request', request => {
        if (new URL(request.url()).pathname.startsWith('/api/v1/')) {
            pendingRequests.add(request);
            lastApiActivity = Date.now();
        }
    });
    page.on('requestfinished', request => {
        if (pendingRequests.delete(request)) {
            lastApiActivity = Date.now();
        }
    });
    page.on('requestfailed', request => {
        if (pendingRequests.delete(request)) {
            lastApiActivity = Date.now();
            requests.push({ method: request.method(), resource: normalizeAuditResource(new URL(request.url())), status: 0 });
        }
    });
    page.on('response', response => {
        const request = response.request();
        const url = new URL(request.url());
        if (!url.pathname.startsWith('/api/v1/')) {
            return;
        }

        requests.push({
            method: request.method(),
            resource: normalizeAuditResource(url),
            status: response.status(),
        });
    });
    return {
        requests,
        runtimeErrors,
        isSettled: () => pendingRequests.size === 0 && Date.now() - lastApiActivity >= NETWORK_AUDIT_QUIET_MS,
    };
}

async function expectAuthenticatedHeadingAsync(page: Page, route: string): Promise<void> {
    // The catalog first renders a guest heading until the browser restores the session.
    const scope = route === '/explore' ? page.locator('fd-public-recipe-catalog fd-page-header') : page;
    const heading = scope.getByRole('heading', { level: 1 }).first();
    await expect(heading, route).toBeVisible();
    await expect(heading, route).toHaveAccessibleName(/\S+/u);
    if (route === '/explore') {
        await expect(page.locator('fd-public-catalog-intro')).toHaveCount(0);
    }
}

async function stabilizeAccessibilityPageAsync(page: Page, route: (typeof ACCESSIBILITY_ROUTES)[number]): Promise<void> {
    await expect(page.locator('html')).toHaveAttribute('data-i18n-ready', /^(?:en|ru)$/u);
    await expectAuthenticatedHeadingAsync(page, route);
    if (route === '/dashboard' || route === '/meals') {
        const entry = page.locator(route === '/dashboard' ? 'fd-dashboard-quick-add' : 'fd-meal-list fd-ai-input-action-bar');
        await expect(entry.getByRole('button', { name: 'Manually', exact: true })).toBeVisible();
    }
    if (route === '/meals') {
        await expectDiaryModesAsync(page);
        await expect(page.locator('fd-diary-week .day[aria-pressed="true"]')).toHaveCount(1);
        const controls = page.locator('fd-diary-week button:visible, fd-meal-list-day .quick button:visible');
        for (const control of await controls.all()) {
            await expect(control).toHaveAccessibleName(/\S+/u);
        }
    }
    if (route === '/meal-plans') {
        for (const name of ['Create plan', 'Show meal plans tour', 'Diet type']) {
            await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
        }
    }
    if (route === '/goals') {
        await expect(page.getByRole('button', { name: 'Show goals tour', exact: true })).toBeVisible();
    }
    if (route === '/fasting') {
        await expect(page.getByRole('heading', { name: 'Fasting', level: 1, exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Fasting reminder settings', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Show fasting tour', exact: true })).toBeVisible();
    }

    await page.addStyleTag({ content: ACCESSIBILITY_STABILITY_CSS });
    await page.evaluate(async () => {
        await new Promise<void>(resolve => {
            requestAnimationFrame(() => {
                resolve();
            });
        });
        await new Promise<void>(resolve => {
            requestAnimationFrame(() => {
                resolve();
            });
        });
    });
}

function normalizeAuditResource(url: URL): string {
    const sortedSearchParams = [...url.searchParams.entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) =>
        `${leftKey}=${leftValue}`.localeCompare(`${rightKey}=${rightValue}`),
    );
    const query = new URLSearchParams(sortedSearchParams).toString();
    return query.length === 0 ? url.pathname : `${url.pathname}?${query}`;
}

function findDuplicateGetRequests(requests: readonly NetworkAuditRequest[]): string[] {
    const counts = new Map<string, number>();
    for (const request of requests) {
        if (request.method !== 'GET') {
            continue;
        }

        counts.set(request.resource, (counts.get(request.resource) ?? 0) + 1);
    }

    return [...counts.entries()]
        .filter(([, count]) => count > 1)
        .map(([resource, count]) => `${resource} ×${count}`)
        .sort((left, right) => left.localeCompare(right));
}

function formatNetworkAuditFailures(title: string, results: readonly NetworkAuditRouteResult[]): string {
    const details = results.map(result => {
        let issues: string;
        if (title.startsWith('Duplicate')) {
            issues = result.duplicateGets.join(', ');
        } else if (title.startsWith('Failed')) {
            issues = result.failedRequests.map(request => `${request.method} ${request.resource} (${request.status})`).join(', ');
        } else {
            issues = `${result.requestCount} requests (budget ${NETWORK_AUDIT_REQUEST_BUDGETS[result.route] ?? NETWORK_AUDIT_DEFAULT_MAX_REQUESTS})`;
        }
        return `${result.route}: ${issues}`;
    });
    return `${title}\n${details.join('\n')}`;
}

function formatNetworkAuditTable(results: readonly NetworkAuditRouteResult[]): string {
    const header = '| Route | Requests | Unique | Duplicates | API resources |';
    const separator = '| --- | ---: | ---: | --- | --- |';
    const rows = results.map(result => {
        const resources = result.requests.map(request => `${request.method} ${request.resource}`).join('<br>');
        const duplicates = result.duplicateGets.join('<br>');
        return `| ${result.route} | ${result.requestCount} | ${result.uniqueRequestCount} | ${duplicates === '' ? '—' : duplicates} | ${resources === '' ? '—' : resources} |`;
    });
    return [header, separator, ...rows].join('\n');
}

test.describe('session routing smoke', () => {
    test('keeps the recipe catalog hidden until the authenticated shell is ready', async ({ page }) => {
        await openWithPendingSessionAsync(page, '/explore', async () => {
            await expect(page.locator('fd-root')).toBeHidden();
            // Explicit visibility on catalog descendants must not escape the startup veil.
            await expect(page.locator('fd-root')).toHaveCSS('opacity', '0');
        });
        await expect(page.locator('fd-public-recipe-catalog')).toBeVisible();
        await expect(page.locator('fd-root')).toHaveCSS('opacity', '1');
        await expect(page.locator('html')).not.toHaveClass(/fd-session-route-pending/);
        await expect(page.locator('.fd-root')).not.toHaveClass(/fd-root--no-sidebar/);
    });

    test('keeps prerendered landing hidden while an authenticated root route initializes', async ({ page }) => {
        await openWithPendingSessionAsync(page, '/', async () => {
            await expect(page.locator('fd-hero')).toBeHidden();
        });
        await expect(page).toHaveURL(/\/dashboard$/);
        await expect(page.locator('html')).not.toHaveClass(/fd-session-route-pending/);
    });
});

test.describe('mobile navigation keyboard regression', () => {
    test('keeps keyboard focus inside mobile navigation dialogs and restores the trigger', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.goto('/products');
        await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();

        const triggers = page.locator('fd-sidebar-mobile button[aria-haspopup="dialog"]');
        await expect(triggers).toHaveCount(MOBILE_NAVIGATION_DIALOG_COUNT);
        for (const trigger of await triggers.all()) {
            await trigger.click();
            const dialog = page.getByRole('dialog');
            await expect(dialog).toBeVisible();
            const actions = dialog.locator('a[href], button:not([disabled])');
            await expect(actions.first()).toBeFocused();

            await page.keyboard.press('Shift+Tab');
            await expect(actions.last()).toBeFocused();
            await page.keyboard.press('Tab');
            await expect(actions.first()).toBeFocused();

            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
        }
    });
});

test.describe('privacy policy navigation', () => {
    const locales = [
        { path: '/privacy-policy', title: 'Privacy Policy', signIn: 'Sign in', navigation: 'Main navigation' },
        { path: '/ru/privacy-policy', title: 'Политика конфиденциальности', signIn: 'Войти', navigation: 'Основная навигация' },
    ];

    for (const { path, title, signIn, navigation } of locales) {
        test(`renders ${path} with public navigation for a guest`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await mockAuthenticatedClientApiAsync(page);
            await page.goto(path);
            await expect(page).toHaveURL(path);
            await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
            await expect(page.locator('fd-public-site-header').getByText(signIn, { exact: true })).toBeVisible();
            await expect(page.locator('fd-public-site-footer')).toBeAttached();
            await expect(page.locator('fd-sidebar')).toHaveCount(0);
        });

        test(`renders ${path} with app navigation after restoring a session`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.goto(path);
            await expect(page).toHaveURL(path);
            await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
            await expect(page.getByRole('navigation', { name: navigation })).toBeVisible();
            await expect(page.locator('fd-public-site-header, fd-public-site-footer')).toHaveCount(0);
            await page.setViewportSize({ width: 1440, height: 900 });
            await expect(page.locator('fd-sidebar-desktop')).toBeVisible();
        });
    }

    test('keeps app navigation when opening the policy from privacy settings', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.goto('/privacy-settings');
        await page.getByRole('link', { name: 'Privacy Policy' }).click();
        await expect(page).toHaveURL('/privacy-policy');
        await expect(page.getByRole('heading', { level: 1, name: 'Privacy Policy' })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
        await expect(page.locator('fd-public-site-header')).toHaveCount(0);
    });
});

test.describe('authenticated feature smoke', () => {
    test('renders not found page for unknown route', async ({ page }) => {
        await page.goto('/missing-page');

        await expect(page).toHaveURL(/\/missing-page$/);
        await expect(page.getByRole('heading', { level: 1 })).toContainText('Page not found');
        await expect(page.getByText('block', { exact: true })).toHaveCount(0);
        await page.getByRole('link', { name: 'How the food diary works', exact: true }).click();
        await expect(page).toHaveURL(/\/food-diary$/);
    });

    test('renders products page for authenticated user on mobile viewport', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await authenticateUserAsync(page);

        await mockAuthenticatedClientApiAsync(page);

        await page.goto('/products');

        await expect(page).toHaveURL(/\/products$/);
        await expect(page.getByRole('heading', { name: 'Products' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Create', exact: true })).toBeVisible();
        const filters = page.getByRole('button', { name: 'Filters', exact: true });
        await expect(filters).toHaveAttribute('aria-haspopup', 'dialog');
        await filters.click();
        const dialog = page.getByRole('dialog', { name: 'Filters' });
        await expect(dialog.getByRole('button', { name: 'Apply' })).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Create' })).toHaveCount(0);
    });

    test('renders recommendations and marks selected item as read', async ({ page }) => {
        await authenticateUserAsync(page);

        await mockAuthenticatedClientApiAsync(page);

        const recommendationId = 'bbc948ab-4f01-5f7b-bc57-ad66195674ef';
        const reads = observeReadRequests(page);
        const selected = page.getByRole('button', { name: /Add a protein source to breakfast/u });
        const unread = selected.getByRole('img', { name: 'New' });
        await page.route('**/api/v1/recommendations?**', async route => {
            const url = new URL(route.request().url());
            if (reads.length === 0 || url.searchParams.get('recommendationId') !== recommendationId) {
                await route.fallback();
                return;
            }
            await expect(unread).toBeVisible();
            await route.fulfill(jsonFixture(fixtureContract, 'GET', url.pathname, createRecommendations(true)));
        });
        await page.goto(`/recommendations?recommendationId=${recommendationId}`);

        await expect(page).toHaveURL(/\/recommendations\?recommendationId=bbc948ab-4f01-5f7b-bc57-ad66195674ef$/);
        await expect(page.getByRole('heading', { name: 'Discussion' })).toBeVisible();
        const thread = page.locator('fd-recommendation-thread');
        await expect(thread.getByText('Add a protein source to breakfast.')).toBeVisible();
        await expect(thread.getByText('Ada Lovelace')).toBeVisible();
        await expect(selected).toHaveAttribute('aria-current', 'true');
        await expect(unread).toBeHidden();
        expect(reads).toEqual([`PUT /api/v1/recommendations/${recommendationId}/read`]);
    });

    test('keeps meal collage thumbnails inside the media slot', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await authenticateUserAsync(page);

        await mockAuthenticatedClientApiAsync(page);

        await page.goto('/meals');

        await expect(page).toHaveURL(/\/meals$/);
        await expect(page.getByRole('heading', { name: 'Food diary', exact: true })).toBeVisible();
        await expect(page.locator('fd-meal-list-day').getByRole('heading', { name: 'Meals', exact: true })).toBeVisible();
        await expect(page.locator('.entity-card__collage')).toHaveCount(2);

        await expectCollageFitsMediaSlotAsync(page.locator('.entity-card__collage--count-4'));
        await expectCollageFitsMediaSlotAsync(page.locator('.entity-card__collage--count-2'));
    });
});

async function expectDiaryModesAsync(page: Page): Promise<void> {
    const modes = page.locator('fd-meal-list fd-page-header').getByRole('radiogroup', { name: 'Food diary' });
    const day = modes.getByRole('radio', { name: 'Day', exact: true });
    await expect(day).toBeInViewport();
    await expect(day).toBeChecked();
    await expect(modes.getByRole('radio', { name: 'History', exact: true })).toBeInViewport();
}

// The client clock is one minute ahead. Undo should still be available.
const repeatDayResponse = {
    headers: { Date: 'Thu, 07 May 2026 21:59:00 GMT', 'Access-Control-Expose-Headers': 'Date' },
    json: { count: 1, undoToken: 'one-batch', undoUntilUtc: '2026-05-07T21:59:30Z' },
};

test.describe('diary batch repeat', () => {
    test.use({ timezoneId: 'UTC' });
    for (const viewport of [
        { width: 390, height: 844 },
        { width: 1440, height: 920 },
    ]) {
        test(`repeat day skips duplicates, scales a meal and undoes just that batch at ${viewport.width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize(viewport);
            await page.clock.setFixedTime(new Date('2026-05-07T22:00:00Z'));
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const source = '2026-05-06',
                target = '2026-05-07';
            const energy = 905;
            const meal = (date: string, type: string): Record<string, unknown> => {
                const id = fixtureUuid(date + type);
                const item = createMealItem(fixtureUuid(type), id, type === 'Lunch' ? 'Rice' : 'Carrots', TEST_IMAGE_URLS[0]);
                return {
                    ...createMeal(id, date + (type === 'Lunch' ? 'T11:00:00Z' : 'T18:00:00Z'), [item]),
                    id,
                    mealType: type,
                    revision: id,
                };
            };
            let copied = false;
            await page.route('**/api/v1/meals/overview**', async route => {
                const date = new URL(route.request().url()).searchParams.get('diaryDate') ?? target;
                const data = [meal(date, 'Dinner')];
                if (date === source || copied) {
                    data.push(meal(date, 'Lunch'));
                }
                const summary = { date, mealCount: data.length, totalCalories: energy * data.length, calorieGoal: 2200 };
                await route.fulfill({
                    json: {
                        ...createMealsOverview(),
                        allMeals: { data, totalItems: data.length, totalPages: 1, page: 1, limit: 10 },
                        daySummaries: [summary],
                    },
                });
            });
            await page.route('**/api/v1/meals/repeat-day', async route => {
                expect(route.request().postDataJSON()).toMatchObject({
                    sourceDate: source,
                    targetDate: target,
                    items: [{ mealId: fixtureUuid(`${source}Lunch`), servings: 1.25, allowDuplicate: false }],
                    targetMeals: [{ mealId: fixtureUuid(`${target}Dinner`) }],
                });
                copied = true;
                await route.fulfill(repeatDayResponse);
            });
            await page.route('**/api/v1/meals/repeat-day/undo', async route => {
                expect(route.request().postDataJSON()).toEqual({ undoToken: 'one-batch' });
                copied = false;
                await route.fulfill({ json: { count: 1 } });
            });
            await page.goto('/meals');
            const diary = page.locator('fd-meal-list-day');
            const records = diary.locator('fd-meal-card');
            await expect(records).toHaveCount(1);
            await diary.getByRole('button', { name: 'Repeat day' }).click();
            const modal = page.getByRole('dialog');
            await expect(modal.getByRole('heading', { name: 'Repeat day' })).toBeVisible();
            const matched = modal.getByRole('checkbox', { name: /Carrots Already added/u });
            await expect(matched).not.toBeChecked();
            const lunch = modal.locator('fd-meal-repeat-day-item').filter({ hasText: 'Rice' });
            await lunch.locator('.step button').last().click();
            await expect(lunch.locator('output')).toHaveText('1.25');
            const add = modal.getByRole('button', { name: 'Add 1 meal' });
            await expect(add).toBeInViewport();
            expect(await modal.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
            await page.screenshot({ path: testInfo.outputPath('repeat-day.png') });
            await add.click();
            await expect(records).toHaveCount(2);
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            await expect(records).toHaveCount(1);
            await expect(records).toContainText('Carrots');
        });
    }
});

test.describe('diary weekly goal totals', () => {
    test.use({ timezoneId: 'UTC' });
    for (const viewport of [
        { width: 390, height: 844 },
        { width: 1440, height: 920 },
    ]) {
        test(`shows the dated targets beside the full day totals at ${viewport.width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize(viewport);
            await page.clock.setFixedTime(new Date('2026-05-07T22:00:00Z'));
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const summary = {
                date: '2026-05-07',
                mealCount: 2,
                totalCalories: 1810,
                calorieGoal: 2358,
                totalProteins: 116,
                proteinGoal: 258.48,
                totalFats: 90,
                fatGoal: 88.12,
                totalCarbs: 132,
                carbGoal: 132.76,
                totalFiber: 10,
                fiberGoal: 13,
            };
            await page.route('**/api/v1/meals/overview**', async route =>
                route.fulfill({ json: { ...createMealsOverview(), datesWithMeals: [summary.date], daySummaries: [summary] } }),
            );
            await page.goto('/meals');
            await expectDiaryModesAsync(page);
            const header = page.locator('fd-diary-summary');
            await expect(page.locator('fd-diary-week .day[aria-pressed="true"] .has-meals')).toBeVisible();
            await expect(header.locator('.numbers strong')).toHaveText('1,810');
            await expect(header.locator('.numbers')).toContainText('of 2,358 kcal');
            await expect(header.locator('.note')).toContainText('Remaining 548 kcal');
            if (viewport.width === DASHBOARD_MOBILE_WIDTH) {
                await header.getByRole('button', { name: 'Day summary' }).click();
            }
            await expect(header.locator('.nutrient .goal').first()).toBeVisible();
            await expect(header.locator('.nutrient').first()).toContainText(/116\s*\/\s*258\.5/u);
            await expect(header.locator('.nutrient').last()).toContainText(/10\s*\/\s*13/u);
            expect(await header.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
            await page.screenshot({ path: testInfo.outputPath('diary-day.png') });
            await page.getByRole('radio', { name: 'History', exact: true }).click();
            await expect(page).toHaveURL(url => url.searchParams.get('view') === 'history');
            await expect(page.locator('fd-diary-search')).toBeVisible();
            const history = page.locator('fd-meal-list-history-day');
            await expect(history.locator('.meal-list__day-total')).toContainText('1,810 / 2,358');
            await history.getByRole('button', { name: 'Open day' }).click();
            await expectDiaryModesAsync(page);
            await expect(header.locator('.numbers strong')).toHaveText('1,810');
        });
    }
});

test('blocks goal saving while a native number field contains an unfinished weight', async ({ page }) => {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    const savedWeight = 72;
    await page.route(/\/api\/v1\/goals(?:\?|$)/u, async route => {
        if (route.request().method() !== 'GET') {
            await route.fallback();
            return;
        }
        await route.fulfill(
            jsonFixture(fixtureContract, 'GET', route.request().url(), {
                dailyCalorieTarget: 1900,
                revision: '1',
                calorieCyclingEnabled: false,
                desiredWeightKg: savedWeight,
            }),
        );
    });

    await page.goto('/goals');
    const weight = page.getByRole('spinbutton', { name: 'Edit goal · Weight, kg', exact: true });
    await expect(weight).toHaveValue(String(savedWeight));
    await weight.selectText();
    await weight.pressSequentially('-');
    await expect(weight).toHaveAttribute('aria-invalid', 'true');
    await expect.poll(async () => weight.evaluate((field: HTMLInputElement) => field.validity.badInput)).toBe(true);
    await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);
    await weight.press('Escape');
    await expect(weight).toHaveValue(String(savedWeight));
    await expect(weight).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);
});

test.describe('goals native incomplete number', () => {
    test.use({ serviceWorkers: 'block' });

    test.describe('nutrition', () => {
        testIncompleteGoalNumber({ field: 'calories', target: 'dailyCalorieTarget', corrected: 1950.5 });
        testIncompleteGoalNumber({ field: 'protein', target: 'proteinTarget', corrected: 123.5 });
    });

    test.describe('hydration', () => {
        testIncompleteGoalNumber({ field: 'water', target: 'waterGoal', corrected: 2210.5 });
    });
});

async function verifyDisabledScalingAfterReloadAsync(page: Page, writes: unknown[]): Promise<void> {
    const week = page.locator('fd-goals-cycling-row');
    const plan = week.getByRole('switch', { name: 'План на неделю' });
    const scale = week.getByRole('switch', { name: /Пересчитывать БЖУ/u });
    await scale.click();
    await expect.poll(() => writes.at(-1)).toEqual({ scaleMacrosWithCalories: false });
    await plan.click();
    await expect.poll(() => writes.at(-1)).toEqual({ calorieCyclingEnabled: false });
    await page.reload();
    await expect(plan).toHaveAttribute('aria-checked', 'false');
    await plan.click();
    await expect(scale).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => writes.at(-1)).toMatchObject({ calorieCyclingEnabled: true });
}

async function expectGoalsLayoutAsync(page: Page, mobile: boolean): Promise<void> {
    const [nutrition, week, water, body] = await Promise.all([
        dashboardBoundsAsync(page.locator('fd-goals-nutrition-card')),
        dashboardBoundsAsync(page.locator('fd-goals-cycling-row')),
        dashboardBoundsAsync(page.locator('[data-tour-id="goals-water"]')),
        dashboardBoundsAsync(page.locator('[data-tour-id="goals-body"]')),
    ]);
    expect(week.y).toBeGreaterThanOrEqual(nutrition.y + nutrition.height);
    expect(body.y).toBeGreaterThanOrEqual(water.y + water.height);
    if (mobile) {
        expect(water.y).toBeGreaterThanOrEqual(week.y + week.height);
    } else {
        expect(water.y).toBeCloseTo(nutrition.y, 0);
        expect(water.x).toBeGreaterThanOrEqual(nutrition.x + nutrition.width);
        expect(body.x).toBeCloseTo(water.x, 0);
        expect(week.y).toBeGreaterThanOrEqual(body.y + body.height);
        expect(week.x + week.width).toBeCloseTo(water.x + water.width, 0);
    }
}

test.describe('goals native recalculation', () => {
    test.use({ serviceWorkers: 'block' });

    const mobileWidth = 360;
    for (const viewport of [
        { width: 1440, height: 960 },
        { width: mobileWidth, height: 800 },
    ]) {
        test(`previews and saves Russian calorie corrections and enables daily scaling on the first plan at ${viewport.width}px`, async ({
            page,
            baseURL,
        }, testInfo) => {
            await page.setViewportSize(viewport);
            const initial = { proteinTarget: 200, fatTarget: 88.89, carbTarget: 100 };
            const { writes, errors } = await openGoalsEditorAsync(page, baseURL, true, {
                ...INCOMPLETE_GOAL_NUMBER_FIXTURE,
                ...initial,
                dailyCalorieTarget: 2208,
                fiberTarget: 13,
                scaleMacrosWithCalories: false,
            });
            const nutrition = page.locator('fd-goals-nutrition-card');
            const choose = nutrition.getByRole('button', { name: /Пересчитать/u });
            const undo = nutrition.getByRole('button', { name: /Отменить/u });
            const menu = page.getByRole('dialog', { name: /Что изменить/u });
            const carbs = menu.getByRole('button', { name: /Углеводы/u });
            await choose.click();
            await expect(carbs).toContainText('152');
            await expect(menu.getByRole('button', { name: /БЖУ под/u })).toContainText('98,13');
            await expectNoHorizontalOverflowAsync(page);
            expect(await menu.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(false);
            await page.screenshot({ path: testInfo.outputPath(`recalculation-${viewport.width}.png`), animations: 'disabled' });
            expect(writes).toEqual([]);

            await carbs.click();
            await expect(menu).toBeHidden();
            await expect.poll(() => writes).toEqual([{ carbTarget: 152 }]);
            await expect(nutrition.locator('#goals-editor-carbs')).toHaveValue('152');
            await undo.click();
            await expect.poll(() => writes.at(-1)).toEqual({ carbTarget: initial.carbTarget });

            await choose.click();
            await menu.getByRole('button', { name: /БЖУ под/u }).click();
            await expect.poll(() => writes.at(-1)).toEqual({ proteinTarget: 220.8, fatTarget: 98.13, carbTarget: 110.4 });
            await undo.click();
            await expect.poll(() => writes.at(-1)).toEqual(initial);

            await choose.click();
            await menu.getByRole('button', { name: /Цель по калориям/u }).click();
            await expect.poll(() => writes.at(-1)).toEqual({ dailyCalorieTarget: 2000 });
            await expect(nutrition.locator('#goals-editor-fiber')).toHaveValue('13');
            await undo.click();
            await expect.poll(() => writes.at(-1)).toEqual({ dailyCalorieTarget: 2208 });

            const week = page.locator('fd-goals-cycling-row');
            const plan = week.getByRole('switch', { name: 'План на неделю' });
            await expect(plan).toHaveAttribute('aria-checked', 'false');
            await expectGoalsLayoutAsync(page, viewport.width === mobileWidth);
            await plan.click();
            const scale = week.getByRole('switch', { name: /Пересчитывать БЖУ/u });
            await expect(scale).toHaveAttribute('aria-checked', 'true');
            await expect
                .poll(() => writes.at(-1))
                .toMatchObject({ calorieCyclingEnabled: true, scaleMacrosWithCalories: true, mondayCalories: 2208, sundayCalories: 2208 });
            await expect(nutrition.getByRole('switch')).toHaveCount(0);
            await expectGoalsLayoutAsync(page, viewport.width === mobileWidth);
            await expectNoHorizontalOverflowAsync(page);
            await week.screenshot({ path: testInfo.outputPath(`first-week-${viewport.width}.png`), animations: 'disabled' });

            await verifyDisabledScalingAfterReloadAsync(page, writes);
            expect(errors).toEqual([]);
        });
    }
});

test.describe('goals native recalculation keyboard', () => {
    test.use({ serviceWorkers: 'block' });

    test('prevents negative targets and closes without saving on Escape', async ({ page, baseURL }) => {
        const { writes, errors } = await openGoalsEditorAsync(page, baseURL, true, {
            ...INCOMPLETE_GOAL_NUMBER_FIXTURE,
            dailyCalorieTarget: 1500,
            proteinTarget: 200,
            fatTarget: 88.89,
            carbTarget: 100,
        });
        const trigger = page.getByRole('button', { name: /Пересчитать/u });
        const dialog = page.getByRole('dialog', { name: /Что изменить/u });
        await trigger.press('Enter');
        await expect(dialog.getByRole('button', { name: /Углеводы/u })).toBeDisabled();
        await expect(dialog.getByRole('button', { name: /Белки/u })).toContainText('−125');
        await expect(dialog.getByRole('button', { name: /Закрыть/u })).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
        expect(writes).toEqual([]);
        expect(errors).toEqual([]);
    });
});

test.describe('goals native daily nutrition edits', () => {
    test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

    const dailyGoals = {
        revision: '1',
        calorieCyclingEnabled: false,
        dailyCalorieTarget: 2000,
        proteinTarget: 200,
        fatTarget: 88.89,
        carbTarget: 100,
        fiberTarget: 13,
    };

    test('restores cleared calories without losing the original grams on Enter and blur in percent mode', async ({ page, baseURL }) => {
        const { errors, writes } = await openGoalsEditorAsync(page, baseURL, true, dailyGoals);
        const nutrition = page.locator('fd-goals-nutrition-card');
        const calories = nutrition.locator('#goals-editor-calories');
        await nutrition.getByRole('radio', { name: '%' }).click();
        await calories.clear();
        await calories.press('Enter');
        await expect(calories).toHaveValue(String(dailyGoals.dailyCalorieTarget));
        await calories.clear();
        await calories.blur();
        await expect(calories).toHaveValue(String(dailyGoals.dailyCalorieTarget));
        await nutrition.getByRole('radio', { name: 'г', exact: true }).click();
        await expect(nutrition.locator('#goals-editor-protein')).toHaveValue(String(dailyGoals.proteinTarget));
        await expect(nutrition.locator('#goals-editor-fats')).toHaveValue(String(dailyGoals.fatTarget));
        await expect(nutrition.locator('#goals-editor-carbs')).toHaveValue(String(dailyGoals.carbTarget));
        await expect(nutrition.locator('#goals-editor-fiber')).toHaveValue(String(dailyGoals.fiberTarget));
        expect(writes).toEqual([]);
        expect(errors).toEqual([]);
    });

    test('keeps the classic preset active after reload and recalculates all three macros on a calorie edit', async ({ page, baseURL }) => {
        const { errors, writes } = await openGoalsEditorAsync(page, baseURL, true, dailyGoals);
        const preset = page.getByRole('button', { name: 'Предустановки' });
        await preset.click();
        await page.getByRole('option', { name: '30/30/40 · классика' }).click();
        const classic = { proteinTarget: 150, fatTarget: 66.67, carbTarget: 200 };
        await expect.poll(() => writes).toEqual([classic]);
        await page.reload();
        await expect(preset).toContainText('30 / 30 / 40');
        const calories = page.locator('#goals-editor-calories');
        await calories.fill('2400');
        await calories.press('Enter');
        await expect
            .poll(() => writes)
            .toEqual([classic, { dailyCalorieTarget: 2400, proteinTarget: 180, fatTarget: 80, carbTarget: 240 }]);
        await expect(preset).toContainText('30 / 30 / 40');
        expect(errors).toEqual([]);
    });
});

async function expectSelectedDayMacrosAsync(page: Page, grams: { protein: string; fats: string; carbs: string }): Promise<void> {
    for (const [key, value] of Object.entries(grams)) {
        const macro = page.locator(`.day-panel__macros [data-key="${key}"]`);
        await expect(macro.locator('strong')).toBeVisible();
        await expect(macro.locator('strong')).toHaveText(value);
        await expect(macro.locator('small')).toHaveText('g');
        await expect(page.locator(`#goals-editor-${key}`)).toHaveValue(value);
    }
}

test.describe('goals native cycling weekday', () => {
    test.use({ serviceWorkers: 'block' });

    const mobileWidth = 390;
    const desktopWidth = 1440;
    for (const width of [mobileWidth, desktopWidth]) {
        test(`scales the selected day and undoes weekend copying at ${width}px`, async ({ page, baseURL }, testInfo) => {
            await page.setViewportSize({ width, height: 920 });
            const { writes, errors } = await openCyclingWeekdayAsync(page, baseURL);
            const week = page.locator('fd-goals-cycling-row');
            const nutrition = page.locator('fd-goals-nutrition-card');
            const switchMode = week.getByRole('switch', { name: /Scale macros/ });
            const circle = nutrition.locator('#goals-editor-calories');
            const sunday = week.locator('fd-ui-trend-chart button').last();
            const sundayMacros = { protein: '258.48', fats: '88.12', carbs: '132.76' };
            await sunday.click();
            await expect(circle).toHaveValue('2358');
            await expect(nutrition.locator('.balance')).toContainText('351');
            await expectSelectedDayMacrosAsync(page, { protein: '220', fats: '75', carbs: '113' });
            await switchMode.click();
            await expect.poll(() => writes).toEqual([{ scaleMacrosWithCalories: true }]);
            await expect(nutrition.locator('.balance')).toContainText('2,358');
            await expect(circle).toHaveValue('2358');
            await expectSelectedDayMacrosAsync(page, sundayMacros);
            await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
            await page.screenshot({ path: testInfo.outputPath('weekly-plan.png'), fullPage: true });
            await week.getByRole('button', { name: 'Both weekend days' }).click();
            await expect.poll(() => writes[1]).toEqual({ saturdayCalories: 2358 });
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            await expect.poll(() => writes[2]).toEqual({ saturdayCalories: 2308 });
            await nutrition.getByRole('button', { name: /Edit ratios/ }).click();
            await expect(circle).toHaveValue('1900');
            await week.getByRole('button', { name: 'Back to plan' }).click();
            await expect(circle).toHaveValue('2358');
            const saturday = 5;
            await week.locator('fd-ui-trend-chart button').nth(saturday).click();
            await expect(circle).toHaveValue('2308');
            await expectSelectedDayMacrosAsync(page, { protein: '252.99', fats: '86.25', carbs: '129.95' });
            await week.getByRole('button', { name: 'Increase target by 50 kcal' }).click();
            await expect(circle).toHaveValue('2358');
            await expectSelectedDayMacrosAsync(page, sundayMacros);
            await expect.poll(() => writes.at(-1)).toEqual({ saturdayCalories: 2358 });
            expect(errors).toEqual([]);
        });
    }
});

test.describe('goals native plan validation', () => {
    test.use({ serviceWorkers: 'block' });

    test('keeps Russian weekly controls in place across weekdays and weekends', async ({ page, baseURL }, testInfo) => {
        const { errors, writes } = await openCyclingWeekdayAsync(page, baseURL, true);
        const week = page.locator('fd-goals-cycling-row');
        const reset = week.locator('header').getByRole('button', { name: 'Сбросить неделю' });
        const day = week.locator('.day-panel');
        const bars = week.locator('fd-ui-trend-chart button');
        const friday = 4;
        const saturday = 5;
        for (const viewport of [
            { width: 1440, height: 960 },
            { width: 768, height: 940 },
            { width: 360, height: 800 },
        ]) {
            await page.setViewportSize(viewport);
            await bars.nth(friday).click();
            await expect(day.getByRole('button', { name: 'На все будни' })).toBeVisible();
            await expect(reset).toBeVisible();
            const height = await day.evaluate(panel => panel.clientHeight);
            await bars.nth(saturday).click();
            await expect(day.getByRole('button', { name: 'На оба выходных' })).toBeVisible();
            const selected = bars.nth(saturday);
            const plot = await dashboardBoundsAsync(selected.locator('.trend__plot'));
            const label = await dashboardBoundsAsync(selected.locator('.trend__date strong'));
            const gap = label.y - (plot.y + plot.height);
            expect(gap).toBeGreaterThan(0);
            expect(gap).toBeLessThanOrEqual(label.height / 2);
            expect(await day.evaluate(panel => panel.clientHeight)).toBe(height);
            expect(await week.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
            await week.screenshot({ path: testInfo.outputPath(`week-layout-${viewport.width}.png`) });
        }
        expect(writes).toEqual([]);
        expect(errors).toEqual([]);
    });

    test('keeps Russian plan actions visible and discards unfinished input on disable', async ({ page, baseURL }, testInfo) => {
        await page.setViewportSize({ width: 360, height: 800 });
        const { monday, writes, errors } = await openCyclingWeekdayAsync(page, baseURL, true);
        const week = page.locator('fd-goals-cycling-row');
        await monday.fill('1');
        await monday.pressSequentially('e');
        await expect(monday).toHaveAttribute('aria-invalid', 'true');
        const enablePlan = week.getByRole('switch', { name: 'План на неделю' });
        await enablePlan.click();
        await expect.poll(() => writes).toEqual([{ calorieCyclingEnabled: false }]);
        await enablePlan.click();
        await expect(monday).toHaveValue(String(SAVED_MONDAY_CALORIES));
        await expect.poll(() => writes.length).toBe(2);
        await week.locator('fd-ui-trend-chart button').last().click();
        await expect(week.getByRole('button', { name: 'На оба выходных' })).toBeVisible();
        await week.screenshot({ path: testInfo.outputPath('week-ru.png') });
        const nutrition = page.locator('fd-goals-nutrition-card');
        const scale = week.getByRole('switch', { name: /Пересчитывать БЖУ/u });
        await expect(scale).toHaveAttribute('aria-checked', 'false');
        await scale.click();
        await expect(nutrition.getByRole('button', { name: /Изменить пропорции/u })).toBeVisible();
        await nutrition.screenshot({ path: testInfo.outputPath('nutrition-ru.png') });
        expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
        expect(errors).toEqual([]);
    });
});

test.describe('goals native weekly autosave', () => {
    test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });

    test('saves a valid day and copies it to weekdays without submitting or discarding invalid water', async ({ page, baseURL }) => {
        const { monday, writes, errors } = await openCyclingWeekdayAsync(page, baseURL, true);
        const water = page.locator('#goals-editor-water');
        const waterError = page.locator('#goals-editor-water-error');
        await water.fill('-1');
        await water.press('Enter');
        await expect(waterError).toBeVisible();

        const goal = 2050;
        await monday.fill(String(goal));
        await monday.press('Enter');
        await expect.poll(() => writes).toEqual([{ mondayCalories: goal }]);
        await page.getByRole('button', { name: 'На все будни' }).click();
        const weekdays = { tuesdayCalories: goal, wednesdayCalories: goal, thursdayCalories: goal, fridayCalories: goal };
        await expect.poll(() => writes).toEqual([{ mondayCalories: goal }, weekdays]);
        await expect(water).toHaveValue('-1');
        await expect(water).toHaveAttribute('aria-invalid', 'true');
        await expect(waterError).toHaveText('Введите число не меньше 0.');

        await water.fill('2100');
        await water.blur();
        await expect.poll(() => writes).toEqual([{ mondayCalories: goal }, weekdays, { waterGoal: 2100 }]);
        await expect(waterError).toBeHidden();
        expect(errors).toEqual([]);
    });

    test('initializes all seven days from the first base entered after enabling a blank plan', async ({ page, baseURL }) => {
        const { writes, errors } = await openGoalsEditorAsync(page, baseURL, true, { revision: '1', calorieCyclingEnabled: false });
        const week = page.locator('fd-goals-cycling-row');
        await week.getByRole('switch', { name: 'План на неделю' }).click();
        await expect.poll(() => writes).toEqual([{ calorieCyclingEnabled: true }]);
        await page.reload();
        await week.getByRole('button', { name: /База/u }).click();
        const calories = page.locator('#goals-editor-calories');
        const goal = 2000;
        await calories.selectText();
        await calories.pressSequentially(String(goal));
        await calories.press('Enter');
        await expect
            .poll(() => writes.at(-1))
            .toMatchObject({
                dailyCalorieTarget: goal,
                mondayCalories: goal,
                tuesdayCalories: goal,
                wednesdayCalories: goal,
                thursdayCalories: goal,
                fridayCalories: goal,
                saturdayCalories: goal,
                sundayCalories: goal,
            });
        await week.getByRole('button', { name: 'Вернуться к плану' }).click();
        await expect(calories).toHaveValue(String(goal));
        await expect(week.locator('fd-goals-cycling-day:visible input')).toHaveValue(String(goal));
        expect(errors).toEqual([]);
    });
});

test.describe('goals native plan input', () => {
    test.use({ serviceWorkers: 'block' });

    for (const field of ['weekday', 'ring']) {
        test(`rejects negative calories in the ${field} without converting to a zero goal`, async ({ page, baseURL }) => {
            const { monday, writes, errors } = await openCyclingWeekdayAsync(page, baseURL, true);
            const input = field === 'weekday' ? monday : page.locator('#goals-editor-calories');
            const error = page.locator(field === 'weekday' ? '#goals-editor-cycling-error' : '#goals-editor-calories-error');
            await input.fill('-500');
            await input.press('Enter');
            await expect(input).toHaveValue('-500');
            await expect(input).toHaveAttribute('aria-invalid', 'true');
            await expect(error).toBeVisible();
            await expect(error).toContainText('Введите число не меньше 0.');
            expect(writes).toEqual([]);

            await input.fill('2100');
            await input.blur();
            await expect.poll(() => writes).toEqual([{ mondayCalories: 2100 }]);
            await expect(error).toBeHidden();
            expect(errors).toEqual([]);
        });
    }

    test('blocks saving an incomplete weekday and saves rounded and explicit zero values', async ({ page, baseURL }, testInfo) => {
        const { monday, writes, errors } = await openCyclingWeekdayAsync(page, baseURL);
        await monday.selectText();
        await monday.pressSequentially('-');
        await expect(monday).toHaveAttribute('aria-invalid', 'true');
        const nativeDraft = await readCyclingWeekdayAsync(monday);
        await testInfo.attach('incomplete-weekday', { body: JSON.stringify(nativeDraft), contentType: 'application/json' });
        expect(nativeDraft).toEqual({ value: '', badInput: true, ariaInvalid: 'true' });
        await expect(monday).toHaveAccessibleDescription('Monday · Enter a number greater than or equal to 0.');
        const repeat = page.getByRole('button', { name: 'Apply to weekdays' });
        await expect(repeat).toBeDisabled();
        await expect(repeat).toHaveAttribute('title', 'Enter a number greater than or equal to 0.');
        await expect(page.locator('.week-average')).toHaveCount(0);
        expect(writes).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('incomplete-weekday.png') });

        const corrected = '2075.6';
        const normalizedCalories = 2076;
        await monday.fill(corrected);
        await expect(monday).toHaveValue(String(normalizedCalories));
        await expect(monday).toHaveAttribute('aria-invalid', 'false');
        await monday.press('Enter');
        await expect.poll(() => writes).toEqual([{ mondayCalories: normalizedCalories }]);

        await monday.fill('0');
        await monday.blur();
        await expect.poll(() => writes).toEqual([{ mondayCalories: normalizedCalories }, { mondayCalories: 0 }]);
        await expect(monday).toHaveValue('0');
        expect(errors).toEqual([]);
    });
});

test.describe('Academy catalogue', () => {
    test('filters the Academy by imported categories without losing keyboard focus on mobile', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        const category = 'Seasonal-2026';
        const label = 'Seasonal cooking with fruit and vegetables from local markets';
        const categories = ['NutritionBasics', 'Hydration', 'FoodQuality', 'CookingTips', category];
        const progress = categories.map(code => ({
            category: code,
            label: code === category ? label : code,
            icon: 'eco',
            color: 'teal',
            readCount: 0,
            totalCount: 1,
        }));
        const articles = progress.map(topic => ({
            id: fixtureUuid(`academy-${topic.category}`),
            title: `Introduction to ${topic.label}`,
            category: topic.category,
            difficulty: 'Beginner',
            estimatedReadMinutes: 5,
            isRead: false,
        }));
        await page.route('**/api/v1/lessons?**', async route => {
            const url = new URL(route.request().url());
            const selected = url.searchParams.get('categoryKey');
            const matches = articles.filter(
                article => (selected === null || article.category === selected) && !url.searchParams.has('search'),
            );
            const nextLesson = url.searchParams.get('separateNext') === 'true' ? matches.shift() : null;
            await route.fulfill(
                jsonFixture(fixtureContract, 'GET', url.href, {
                    availableCategories: categories,
                    categoryProgress: progress,
                    nextLesson,
                    items: matches,
                    totalLessonCount: articles.length,
                    readLessonCount: 0,
                    totalCount: matches.length,
                    page: 1,
                    pageSize: 10,
                    totalPages: matches.length > 0 ? 1 : 0,
                }),
            );
        });
        await page.goto('/lessons');
        await expect(page.getByRole('heading', { name: 'Introduction to NutritionBasics' })).toBeVisible();
        await expect(page.locator('.lesson-card')).toHaveCount(categories.length - 1);
        await page.setViewportSize({ width: MINIMUM_MOBILE_WIDTH, height: 740 });
        const more = page.getByRole('button', { name: '3 more categories' });
        await more.click();
        const panel = page.getByRole('dialog', { name: 'Other categories' });
        const search = panel.getByRole('textbox', { name: 'Search categories' });
        await expect(search).toBeFocused();
        await search.fill('xxx');
        await expect(panel.getByText('No categories found')).toBeVisible();
        await search.press('Escape');
        await expect(more).toBeFocused();
        await more.click();
        await expect(search).toHaveValue('');
        await search.fill('seasonal');
        await panel.getByRole('button', { name: new RegExp(label) }).click();
        await expect(panel).toBeHidden();
        await expect(page).toHaveURL(/category=Seasonal-2026/);
        await expect(page.getByRole('heading', { name: `Introduction to ${label}` })).toBeVisible();
        await expect(page.locator('.lesson-card')).toHaveCount(0);
        await expect(page.getByText(/No articles found/)).not.toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(MINIMUM_MOBILE_WIDTH);
        await page.getByRole('button', { name: 'Search articles' }).click();
        await page.getByRole('textbox', { name: 'Search articles' }).fill('missing');
        await expect(page.getByText(/No articles found/)).toBeVisible();
        await page.getByRole('button', { name: 'Reset filters' }).click();
        await expect(page.locator('.lesson-card')).toHaveCount(categories.length - 1);
    });
});

test.describe('deterministic authenticated feature fixtures', () => {
    test('renders deterministic meal plan detail data', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);

        await page.goto('/meal-plans/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3');

        await expect(page).toHaveURL(/\/meal-plans\/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3$/);
        await expect(page.getByRole('heading', { name: 'Meal Plans', level: 1 })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Balanced week', level: 2 })).toBeVisible();
        await expect(page.getByText('Greek yogurt breakfast')).toBeVisible();
        const shopping = page.locator('fd-meal-plan-detail-header').getByRole('button', { name: 'Shopping list', exact: true });
        await expect(shopping).toBeVisible();
        const preview = page.waitForRequest('**/api/v1/meal-plans/6f104c24-8a57-5f35-b5d3-63d2c4dc1ba3/shopping-list*');
        await shopping.click();
        const request = await preview;
        expect(request.method()).toBe('GET');
        expect(Object.fromEntries(new URL(request.url()).searchParams)).toEqual({ fromDay: '1', dayCount: '7' });

        const dialog = page.getByRole('dialog', { name: 'Shopping', exact: true });
        await expect(dialog).toBeVisible();
        await expect(dialog.getByText('Balanced week', { exact: true })).toBeVisible();
        await expect(dialog.getByText('Days 1–7', { exact: true })).toBeVisible();
        await expect(dialog.getByText('Greek yogurt', { exact: true })).toBeVisible();
        await expect(dialog.getByText('180 g', { exact: true })).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Create list', exact: true })).toBeEnabled();
    });

    test('renders deterministic lesson detail and marks it read', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);

        const reads = observeReadRequests(page);
        await page.goto('/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966');

        await expect(page).toHaveURL(/\/lessons\/555f41d3-cf0b-5793-8bf0-3aba16050966$/);
        await expect(page.getByRole('heading', { name: 'Build a balanced plate', level: 2 })).toBeVisible();
        await expect(page.getByText('Use vegetables, protein, and whole grains as a practical starting point.')).toBeVisible();
        expect(reads).toEqual([]);
        await page.getByRole('button', { name: /Mark as read/ }).click();
        await expect(page.getByText(/Already read/)).toBeVisible();
        expect(reads).toEqual(['POST /api/v1/lessons/555f41d3-cf0b-5793-8bf0-3aba16050966/read']);
    });

    test('hydrates the owned recipe edit form from a deterministic fixture', async ({ page }) => {
        await mockEditorSessionAsync(page);

        await page.goto('/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48/edit');

        await expect(page).toHaveURL(/\/recipes\/aedb763f-4093-57d4-a1d3-6e7683dfef48\/edit$/);
        await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Roasted vegetable bowl');
        await expect(page.getByLabel('Servings', { exact: true })).toHaveValue('2');
        await expect(page.getByText('Roast the vegetables')).toBeVisible();
    });

    test('renders the dietologist client list with a role-specific fixture', async ({ page }) => {
        await authenticateUserAsync(page, 'Dietologist');
        await mockAuthenticatedClientApiAsync(page);

        // This fixture checks the role-specific list after the authenticated shell is ready.
        await page.goto('/dashboard');
        await expect(page.locator('fd-dashboard')).toBeVisible();
        await page.goto('/dietologist');

        await expect(page).toHaveURL(/\/dietologist$/);
        await expect(page.getByRole('heading', { name: 'My clients', level: 1 })).toBeVisible();
        await expect(page.getByRole('button', { name: /Taylor Example/ })).toBeVisible();
        await expect(page.locator('fd-dietologist-clients-list').getByText('client@example.test')).toBeVisible();
    });
});

const DASHBOARD_NARROW_WIDTH = 360;
const DESKTOP_MEAL_SLOT_HEIGHT = 56;
const DASHBOARD_MOBILE_WIDTH = 390;
// At this width the Classic and Modern columns fall on opposite sides of the 480px container query.
const DASHBOARD_FASTING_COLUMN_TRANSITION_WIDTH = 1120;
const DASHBOARD_DESKTOP_WIDTH = 1440;
const DASHBOARD_TEST_WIDTHS = [DASHBOARD_NARROW_WIDTH, DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH] as const;
const DASHBOARD_WATER_ACTIONS = 2;
const DASHBOARD_WATER_PRESETS = 4;
const DASHBOARD_PHONE_GLASS_HEIGHT = 94;
const DASHBOARD_DESKTOP_START = 768;
const DASHBOARD_WEEK_DAYS = 7;
const DASHBOARD_SHORT_TREND_DAYS = 3;
const DASHBOARD_TABLET_WIDTH = 1024;
const DASHBOARD_TREND_SIDEBAR_BREAKPOINT = 720;
const DASHBOARD_TREND_PHONE_HEIGHT = 221;
const DASHBOARD_TREND_DIVIDER_GAP = 12;
const DASHBOARD_TREND_DATE_INSET = 8;
const DASHBOARD_TREND_MAX_COLUMN_WIDTH = 56;
const DASHBOARD_WEEK_START_DAY = 13;
const DASHBOARD_RECORDED_DAY = { calories: 1800, proteins: 100, fats: 60, carbs: 190, fiber: 20 };
const DASHBOARD_EMPTY_DAY = { calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0 };
const DASHBOARD_PREVIOUS_DAY_INDEX = 5;
const DASHBOARD_WEIGHT_START = 79.2;
const DASHBOARD_WEIGHT_MIDDLE = 78.7;
const DASHBOARD_WEIGHT_END = 78;
const DASHBOARD_WEIGHT_VALUES = [DASHBOARD_WEIGHT_START, DASHBOARD_WEIGHT_MIDDLE, DASHBOARD_WEIGHT_END] as const;
const DASHBOARD_WAIST_START = 82;
const DASHBOARD_WAIST_MIDDLE = 81.5;
const DASHBOARD_WAIST_END = 81;
const DASHBOARD_WAIST_VALUES = [DASHBOARD_WAIST_START, DASHBOARD_WAIST_MIDDLE, DASHBOARD_WAIST_END] as const;
const DASHBOARD_TREND_START_DAY = 17;
const DASHBOARD_FAST_HOURS = 16;
const DASHBOARD_DAY_HOURS = 24;
const DASHBOARD_CYCLE_EAT_DAYS = 3;

const DASHBOARD_PHONE_GUTTER = 8;
const DASHBOARD_CARD_INSET = { modern: 6, classic: 8 } as const;
const DASHBOARD_HEADING_SLACK = 4.5;

async function expectPhoneActionHeadingsAsync(page: Page, inset: number): Promise<void> {
    for (const [selector, title, action] of [
        ['.day-summary', '.overview h2', '.info button'],
        ['.hydration-card', '.fd-ui-card-heading__title', '.hydration-card__history button'],
        ['.nutrition-trend', '.fd-ui-card-heading__title', '.fd-ui-card-heading__help button'],
        ['.weight-trend-card[data-measurement-kind="weight"]', 'h3', '.weight-trend-card__history'],
        ['.weight-trend-card[data-measurement-kind="length"]', 'h3', '.weight-trend-card__history'],
    ] as const) {
        const card = page.locator(selector);
        const control = card.locator(action);
        await expect(control).toHaveCSS('height', '44px');
        // Read all three boxes in the same frame while other dashboard cards finish loading.
        const offsets = await card.evaluate(
            (element, selectors) => {
                const frame = element.getBoundingClientRect();
                const heading = element.querySelector(selectors.title)?.getBoundingClientRect();
                const target = element.querySelector(selectors.action)?.getBoundingClientRect();
                if (heading === undefined || target === undefined || heading.height === 0 || target.height === 0) {
                    throw new Error('Expected a visible dashboard heading and action');
                }
                return { title: heading.top - frame.top, top: target.top - frame.top, bottom: frame.bottom - target.bottom };
            },
            { title, action },
        );
        expect(offsets.title, selector).toBeGreaterThanOrEqual(0);
        expect(offsets.title, selector).toBeLessThanOrEqual(inset + DASHBOARD_HEADING_SLACK);
        expect(offsets.top, action).toBeGreaterThanOrEqual(0);
        expect(offsets.bottom, action).toBeGreaterThanOrEqual(0);
    }
}

async function expectPhoneCardInsetsAsync(page: Page, inset: number): Promise<void> {
    const summary = page.locator('.day-summary');
    const nutrient = summary.locator('.day-summary__nutrient').first();
    for (const card of [summary, nutrient]) {
        await expect(card).toHaveCSS('padding-left', `${inset}px`);
        await expect(card).toHaveCSS('padding-right', `${inset}px`);
        await expect(card).toHaveCSS('padding-bottom', `${inset}px`);
    }
    await expect(nutrient).toHaveCSS('padding-top', `${inset}px`);
    await expect(page.locator('.meal-timeline__list')).toHaveCSS('padding-left', `${inset}px`);
    await expectPhoneActionHeadingsAsync(page, inset);
}

async function expectNoTapFlashAsync(controls: Locator): Promise<void> {
    await expect(controls.first()).toBeAttached();
    for (const control of await controls.all()) {
        await expect(control).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)');
    }
}

async function expectStackedEntryDownToSmallPhoneAsync(bar: Locator): Promise<void> {
    const inlineBreakpoint = 540;
    const dashboardBreakpoint = 620;
    const smallPhone = 320;
    const gutters = DASHBOARD_PHONE_GUTTER + DASHBOARD_PHONE_GUTTER;
    const { height: stackedHeight } = await dashboardBoundsAsync(bar);
    for (const width of [inlineBreakpoint + gutters - 1, inlineBreakpoint + gutters, dashboardBreakpoint + gutters - 1, smallPhone]) {
        await bar.page().setViewportSize({ width, height: 752 });
        await expect(bar.locator('.ai-input-bar__actions')).toHaveCSS('padding-block-start', '0px');
        const { height } = await dashboardBoundsAsync(bar);
        expect(height).toBeCloseTo(stackedHeight);
    }
}

async function expectCompactDashboardInsetsAsync(bar: Locator, inset: number): Promise<void> {
    const row = await dashboardBoundsAsync(bar.locator('.ai-input-bar__row'));
    const capture = await dashboardBoundsAsync(bar.locator('.ai-input-bar__capture button').last());
    const divider = await dashboardBoundsAsync(bar.locator('.ai-input-bar__actions'));
    expect(divider.y - capture.y - capture.height).toBeCloseTo(inset);
    const face = await dashboardBoundsAsync(bar.locator('.ai-input-bar__manual-actions .fd-ui-button__content'));
    const bounds = await dashboardBoundsAsync(bar);
    expect(bounds.x).toBeCloseTo(DASHBOARD_PHONE_GUTTER);
    expect(capture.y - row.y).toBeCloseTo(inset);
    expect(row.x + row.width - capture.x - capture.width).toBeCloseTo(inset);
    expect(face.x - row.x).toBeCloseTo(inset);
    expect(row.y + row.height - face.y - face.height).toBeCloseTo(inset);
    await expectPhoneCardInsetsAsync(bar.page(), inset);
}

async function expectEntryFeedbackAsync(manual: Locator, history: Locator): Promise<void> {
    const page = manual.page();
    for (const action of [manual, history]) {
        await expect(action).toHaveCSS('height', '40px');
        await expect(action).toHaveCSS('font-size', '12.8px');
        expect(
            await action.evaluate(el => {
                const rect = el.getBoundingClientRect();
                return [rect.top + 1, rect.bottom - 1].every(y => el.contains(document.elementFromPoint(rect.left + rect.width / 2, y)));
            }),
        ).toBe(true);
        await expectEntryPressAsync(action);
    }
    await manual.focus();
    await page.keyboard.press('Tab');
    await expect(history).toBeFocused();
    await expect(history).toHaveCSS('outline-style', 'none');
    await expect(history.locator('.fd-ui-button__content')).toHaveCSS('outline-style', 'solid');
    await page.keyboard.press('Escape');
    await history.blur();
}

async function expectEntryPressAsync(action: Locator): Promise<void> {
    const { mouse } = action.page();
    const content = action.locator('.fd-ui-button__content');
    const initial = await action.evaluate(element => {
        const style = getComputedStyle(element);
        return { color: style.color, background: style.backgroundColor, width: style.width, height: style.height };
    });
    const surface = await content.evaluate(element => getComputedStyle(element).backgroundColor);
    await action.hover();
    await mouse.down();
    try {
        await expect(action).not.toHaveCSS('color', initial.color);
        await expect(action).toHaveCSS('background-color', initial.background);
        await expect(content).toHaveCSS('background-color', surface);
        await expect(action).toHaveCSS('width', initial.width);
        await expect(action).toHaveCSS('height', initial.height);
        await expect(action).toHaveCSS('outline-style', 'none');
        await expect(action).toHaveCSS('box-shadow', 'none');
    } finally {
        // Release outside the button so the dashboard stays open.
        await mouse.move(0, 0);
        await mouse.up();
    }
    await expect(action).toHaveCSS('color', initial.color);
}

async function expectTrendGoalPositionAsync(card: Locator, days: number, position: 'line' | 'summary'): Promise<void> {
    const range = card.locator(`.nutrition-trend__range button[value="${days}"]`);
    await expectNoTapFlashAsync(range);
    await range.tap();
    await expect(range).toHaveAttribute('aria-checked', 'true');
    await expect(range).toHaveCSS('height', '44px');
    const chart = card.locator('fd-ui-trend-chart');
    await expect(chart.locator('.trend__column')).toHaveCount(days);
    const goal = 'Goal 1,900 kcal';
    const lineGoal = chart.getByText(goal, { exact: true });
    const summaryGoal = card.locator('.nutrition-trend__summary .nutrition-trend__target');
    const average = card.locator('.nutrition-trend__average-value');
    if (position === 'line') {
        await expect(summaryGoal).toBeHidden();
        await expect(average).toBeHidden();
        await expect(lineGoal).toBeVisible();
        await expect(lineGoal).toHaveCSS('font-style', 'italic');
        const label = await dashboardBoundsAsync(lineGoal);
        const line = await dashboardBoundsAsync(chart.locator('.fd-ui-bar-chart__reference-line'));
        expect(label.y + label.height).toBeLessThanOrEqual(line.y);
    } else {
        await expect(lineGoal).toBeHidden();
        await expect(summaryGoal).toBeVisible();
        await expect(summaryGoal).toHaveText(goal);
        await expect(summaryGoal).toHaveCSS('font-style', 'italic');
        await expect(average).toBeVisible();
        await expect(average).toHaveText('1,800');
        const left = await dashboardBoundsAsync(average);
        const right = await dashboardBoundsAsync(summaryGoal);
        expect(left.x + left.width).toBeLessThan(right.x);
        expect(right.y).toBeLessThan(left.y + left.height);
    }
}

async function expectPhoneTrendDayAsync(card: Locator): Promise<void> {
    const day = card.locator('.nutrition-trend__day');
    const date = day.locator('.nutrition-trend__day-date');
    const link = day.getByRole('link', { name: /Open day, .*18 April/ });
    await expect(day.getByRole('link')).toHaveCount(0);
    await expect(date).toBeVisible();
    const current = await dashboardBoundsAsync(date);
    const empty = await dashboardBoundsAsync(day.locator('.nutrition-trend__no-entries'));
    const metrics = await dashboardBoundsAsync(day.locator('.nutrition-trend__metrics'));
    expect(metrics.y - current.y).toBeCloseTo(current.height);
    expect(empty.x).toBeGreaterThan(current.x + current.width);
    expect(empty.y + empty.height).toBeLessThanOrEqual(current.y + current.height);
    const previous = card.locator('.trend__column').nth(DASHBOARD_PREVIOUS_DAY_INDEX);
    await previous.tap();
    await expect(link).toHaveAttribute('href', '/dashboard?date=2026-04-18');
    await expect(link).toHaveCSS('height', '44px');
    await expect(link.locator('.nutrition-trend__open-date')).toBeVisible();
    await expect(link.locator('.nutrition-trend__open-label')).toBeHidden();
    await expect(date).toBeHidden();
    await expectNoTapFlashAsync(previous);
    await expectNoTapFlashAsync(link);
    await expectNoTapFlashAsync(day.locator('.nutrition-trend__metric'));
    const selected = await dashboardBoundsAsync(link);
    const calories = await dashboardBoundsAsync(day.locator('.nutrition-trend__day-calories'));
    expect(calories.x).toBeGreaterThan(selected.x + selected.width);
    expect(calories.y + calories.height).toBeLessThanOrEqual(selected.y + selected.height);
}

async function expectPhoneTrendNavigationAsync(page: Page, style: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle: style });
    session.authenticated = true;
    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(createDashboardRegressionSnapshot())));
    await page.goto('/dashboard');
    const card = page.locator('fd-nutrition-weekly-trend-card');
    for (const width of [MINIMUM_MOBILE_WIDTH, DASHBOARD_DESKTOP_START - 1]) {
        await page.setViewportSize({ width, height: 900 });
        await card.locator('.trend__column').last().tap();
        await expectPhoneTrendDayAsync(card);
        await expectResponsiveDaySummaryAsync(card);
        await expectNoHorizontalOverflowAsync(page);
    }
    await page.setViewportSize({ width: DASHBOARD_DESKTOP_START, height: 900 });
    await expect(card.locator('.nutrition-trend__open-label')).toBeVisible();
    await expect(card.locator('.nutrition-trend__open-date')).toBeHidden();
    await page.setViewportSize({ width: DASHBOARD_MOBILE_WIDTH, height: 900 });
    await card.getByRole('link', { name: /Open day/ }).tap();
    await expect(page).toHaveURL(/date=2026-04-18/);
}

async function expectMobileTrendGoalsAsync(page: Page, style: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    const user = { ...createUser(), uiStyle: style, dashboardLayout: { setupHintDismissed: true } };
    const session = await installClientAuthApiAsync(page, user);
    session.authenticated = true;
    let snapshot = createDashboardRegressionSnapshot(null);
    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
    await page.goto('/dashboard');
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
    const card = page.locator('fd-nutrition-weekly-trend-card');
    await card.scrollIntoViewIfNeeded();
    await expectTrendGoalPositionAsync(card, DASHBOARD_WEEK_DAYS, 'line');
    await page.setViewportSize({ width: MINIMUM_MOBILE_WIDTH, height: 752 });
    await expectTrendGoalPositionAsync(card, DASHBOARD_SHORT_TREND_DAYS, 'line');
    await expectNoHorizontalOverflowAsync(page);
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(card.locator('.nutrition-trend__line-label')).toBeHidden();
    await expect(card.locator('.nutrition-trend__summary .nutrition-trend__target')).toBeVisible();
    await page.setViewportSize({ width: DASHBOARD_MOBILE_WIDTH, height: 752 });

    snapshot = createDashboardRegressionSnapshot(0);
    await page.reload();
    await card.scrollIntoViewIfNeeded();
    await expectTrendGoalPositionAsync(card, DASHBOARD_WEEK_DAYS, 'summary');
    await expectTrendGoalPositionAsync(card, DASHBOARD_SHORT_TREND_DAYS, 'line');
    await expectTrendGoalPositionAsync(card, DASHBOARD_WEEK_DAYS, 'summary');

    const boundary = DASHBOARD_TREND_SIDEBAR_BREAKPOINT + 2 * DASHBOARD_PHONE_GUTTER;
    for (const width of [boundary, boundary + 1, DASHBOARD_DESKTOP_START - 1, DASHBOARD_DESKTOP_WIDTH]) {
        await page.setViewportSize({ width, height: 1000 });
        if (width < DASHBOARD_DESKTOP_START) {
            const plot = await dashboardBoundsAsync(card.locator('fd-ui-trend-chart'));
            expect(Math.round(plot.height), `Logged trend height at ${width}px`).toBe(DASHBOARD_TREND_PHONE_HEIGHT);
        }
        await expectResponsiveDaySummaryAsync(card);
        await expectNoHorizontalOverflowAsync(page);
    }
}

async function expectCompactEmptyPulseAsync(page: Page): Promise<void> {
    const panel = page.locator('.day-summary__details');
    const empty = panel.locator('fd-day-summary-empty');
    await expect(empty).toBeVisible();
    const heading = await dashboardBoundsAsync(panel.locator('h3'));
    const copy = await dashboardBoundsAsync(empty.locator('.copy'));
    const art = await dashboardBoundsAsync(empty.locator('.welcome-art'));
    const body = await dashboardBoundsAsync(empty);
    expect(body.height).toBeCloseTo(Math.max(art.height, copy.height), 0);
    expect(body.y - heading.y - heading.height).toBeLessThanOrEqual(MOBILE_CARD_CONTENT_MAX_GAP);
}

// Dashboard regressions run with intercepted APIs; no local diary is changed.
test.describe('phone card density', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 386, height: 752 } });

    for (const style of ['modern', 'classic'] as const) {
        test(`places the ${style} nutrition goal above the line only for an empty period`, async ({ page }) =>
            expectMobileTrendGoalsAsync(page, style));

        test(`opens a selected ${style} trend date from the compact phone row`, async ({ page }) =>
            expectPhoneTrendNavigationAsync(page, style));

        test(`keeps touch targets inside compact ${style} cards below 768px`, async ({ page }) => {
            const user = { ...createUser(), uiStyle: style, dashboardLayout: { setupHintDismissed: true } };
            const session = await installClientAuthApiAsync(page, user);
            session.authenticated = true;
            await page.goto('/dashboard');
            const bar = page.locator('fd-dashboard-quick-add');
            const manual = bar.locator('.ai-input-bar__manual-actions button');
            await expect(manual).toBeVisible();
            const face = manual.locator('.fd-ui-button__content');
            await expect(face, 'Manual action has a compact surface').toHaveCSS('min-height', '28px');
            const history = bar.getByRole('button', { name: 'Recognition history' });
            await expect(bar.getByRole('button', { name: 'Recognize from photo' })).toHaveCSS('height', '44px');
            await expectNoTapFlashAsync(bar.locator('.ai-input-bar__controls button'));
            await expect(page.locator('.day-summary')).toHaveCSS('padding-top', style === 'modern' ? '2px' : '4px');
            await expect(page.locator('.dashboard__column').first()).toHaveCSS('row-gap', style === 'modern' ? '8px' : '10px');
            await expect(page.locator('.day-summary .info button')).toHaveCSS('width', '44px');
            const input = bar.getByRole('textbox');
            await expect(input).toBeVisible();
            await expectEntryFeedbackAsync(manual, history);
            const inset = DASHBOARD_CARD_INSET[style];
            await expectCompactDashboardInsetsAsync(bar, inset);
            await expectCompactEmptyPulseAsync(page);
            await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
            await expectStableHydrationPanelsAsync(page);
            await expectStackedEntryDownToSmallPhoneAsync(bar);
            await expectCompactDashboardInsetsAsync(bar, inset);
            await expectNoHorizontalOverflowAsync(page);
            const button = await dashboardBoundsAsync(manual);
            const recent = await dashboardBoundsAsync(history);
            expect(button.x + button.width).toBeLessThanOrEqual(recent.x);
            const top = await dashboardBoundsAsync(input);
            expect(top.y + top.height).toBeLessThanOrEqual(button.y);
            for (const width of [DASHBOARD_DESKTOP_START - 1, DASHBOARD_DESKTOP_START]) {
                await page.setViewportSize({ width, height: 900 });
                await expect(manual).toHaveCSS('height', '44px');
                await expect(history).toHaveCSS('height', '44px');
                const { x: gutter } = await dashboardBoundsAsync(bar);
                const glass = page.locator('.hydration-card__vessel-wrap');
                await expect(glass).toBeVisible();
                if (width === DASHBOARD_DESKTOP_START) {
                    await expect(page.locator('.day-summary')).toHaveCSS('padding-bottom', '12px');
                    expect(gutter).toBeGreaterThan(DASHBOARD_PHONE_GUTTER);
                    const { height } = await dashboardBoundsAsync(glass);
                    expect(height).toBeGreaterThan(DASHBOARD_PHONE_GLASS_HEIGHT);
                } else {
                    await expectPhoneCardInsetsAsync(page, inset);
                    expect(gutter).toBeCloseTo(DASHBOARD_PHONE_GUTTER);
                    await expect(glass).toHaveCSS('height', `${DASHBOARD_PHONE_GLASS_HEIGHT}px`);
                }
                await expect(page.locator('.day-summary')).toHaveCSS(
                    'padding-top',
                    width === DASHBOARD_DESKTOP_START ? '0px' : style === 'modern' ? '2px' : '4px',
                );
                await expectNoHorizontalOverflowAsync(page);
            }
        });
    }

    test('chart mode buttons occupy both touch segments', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.goto('/statistics');
        const buttons = page.locator('.trend-modes button');
        await expect(buttons).toHaveCount(2);
        await expect(page.locator('.fd-root__viewport')).toHaveCSS('--fd-layout-page-horizontal-padding', '8px');
        for (const button of await buttons.all()) {
            const bounds = await dashboardBoundsAsync(button);
            expect(bounds.width).toBeGreaterThanOrEqual(MOBILE_ACTION_SIZE);
            expect(bounds.height).toBeGreaterThanOrEqual(MOBILE_ACTION_SIZE);
            await button.tap({ position: { x: 3, y: bounds.height / 2 } });
            await expect(button).toHaveAttribute('aria-pressed', 'true');
        }
    });
});

test.describe('dashboard quick meal entry', () => {
    for (const role of ['User', 'Premium'] as const) {
        test(`${role} keeps manual entry and history available across widths`, async ({ page }) => {
            const premium = role === 'Premium';
            const uiStyle = premium ? 'modern' : 'classic';
            await authenticateUserAsync(page, role);
            await mockAuthenticatedClientApiAsync(page);
            const user = { ...createUser(), uiStyle };
            await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
            await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
            await page.route('**/api/v1/auth/session', async route =>
                route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: [role], user })),
            );
            await page.route('**/api/v1/ai/food/recognitions/page?*', async route => {
                const url = new URL(route.request().url());
                const limit = Number(url.searchParams.get('limit'));
                await route.fulfill(
                    jsonFixture(fixtureContract, 'GET', url.pathname, { data: [], page: 1, limit, totalItems: 0, totalPages: 0 }),
                );
            });
            await page.goto('/dashboard');

            const bar = page.locator('fd-dashboard-quick-add');
            const manual = bar.getByRole('button', { name: 'Manually', exact: true });
            const history = bar.getByRole('button', { name: 'Recognition history', exact: true });
            const badge = bar.locator('.ai-input-bar__badge:visible');
            const input = bar.getByRole('textbox', { name: /^Describe your meal/u });
            const supportsSpeech = await page.evaluate(() => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
            await expect(manual).toBeVisible();
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expect(history).toBeVisible();
            await expect(badge).toBeVisible({ visible: !premium });
            await expect(input).toBeVisible();
            const photo = bar.getByRole('button', { name: 'Recognize from photo' });
            const microphone = bar.getByRole('button', { name: 'Speak your meal' });
            await expect(photo).toBeVisible();
            await expect(microphone).toBeVisible({ visible: supportsSpeech });

            for (const width of [DASHBOARD_DESKTOP_WIDTH, DASHBOARD_NARROW_WIDTH]) {
                await page.setViewportSize({ width, height: 900 });
                await expectQuickMealStyleAsync(bar);
                const primary = await dashboardBoundsAsync(input);
                const secondary = await dashboardBoundsAsync(manual);
                const recent = await dashboardBoundsAsync(history);
                expect(secondary.y + secondary.height / 2).toBeCloseTo(recent.y + recent.height / 2, 0);
                expect(secondary.x + secondary.width).toBeLessThanOrEqual(recent.x);
                if (width === DASHBOARD_DESKTOP_WIDTH) {
                    expect(primary.y + primary.height / 2).toBeCloseTo(secondary.y + secondary.height / 2, 0);
                    expect(primary.x + primary.width).toBeLessThanOrEqual(secondary.x);
                } else {
                    expect(primary.y + primary.height).toBeLessThanOrEqual(secondary.y);
                }
                await expectNoHorizontalOverflowAsync(page);
            }

            if (!premium) {
                const dialog = page.locator('fd-premium-required-dialog');
                for (const control of supportsSpeech ? [photo, microphone] : [photo]) {
                    await control.click();
                    await expect(dialog).toBeVisible();
                    await page.keyboard.press('Escape');
                    await expect(dialog).toBeHidden();
                }
                await input.fill('Toast');
                await input.press('Enter');
                await expect(dialog).toBeVisible();
                await page.keyboard.press('Escape');
                await expect(input).toHaveValue('Toast');
                await input.clear();
            }
            await history.click();
            await page.getByRole('button', { name: 'Back to recognition', exact: true }).click();
            await manual.click();
            await expect(page.locator('fd-meal-picker')).toBeVisible();
        });
    }
});

async function expectQuickMealStyleAsync(bar: Locator): Promise<void> {
    const composer = bar.locator('.ai-input-bar__composer');
    const summaryShadow = await bar
        .page()
        .locator('fd-day-nutrition-summary .day-summary')
        .evaluate(element => getComputedStyle(element).boxShadow);
    await expect(composer).toHaveCSS('box-shadow', summaryShadow);
    const radii = await composer.evaluate(element => {
        const tokens = getComputedStyle(document.documentElement);
        const buttons = element.querySelectorAll('.ai-input-bar__controls button, .ai-input-bar__actions button');
        return {
            cardRadius: tokens.getPropertyValue('--fd-radius-card').trim(),
            buttonRadius: tokens.getPropertyValue('--fd-radius-button').trim(),
            composer: getComputedStyle(element).borderRadius,
            buttons: Array.from(buttons, button => getComputedStyle(button).borderRadius),
        };
    });
    expect(radii.composer).toBe(radii.cardRadius);
    expect(radii.buttons.length).toBeGreaterThan(0);
    for (const radius of radii.buttons) {
        expect(radius).toBe(radii.buttonRadius);
    }
}

async function expectDashboardFastingTimerAsync(card: Locator, remaining: string, elapsed: string): Promise<void> {
    const scale = card.getByRole('progressbar');
    const timer = card.locator('.dashboard-fasting-card__timer');
    const clock = timer.locator('.dashboard-fasting-card__clock');
    await expect(scale).toHaveAttribute('aria-valuetext', elapsed);
    await expect(clock).toHaveText(remaining);
    const [clockBox, scaleBox] = await Promise.all([dashboardBoundsAsync(clock), dashboardBoundsAsync(scale)]);
    expect(clockBox.y + clockBox.height).toBeLessThanOrEqual(scaleBox.y);
    await timer.click();
    await expect(clock).toHaveText(elapsed);
    await timer.click();
    await expect(clock).toHaveText(remaining);
}

async function expectStableFastingOvertimeLayoutAsync(scene: Locator): Promise<void> {
    const timer = scene.locator('.dashboard-fasting-card__timer');
    const open = scene.locator('.dashboard-fasting-card__open');
    const offsetsAsync = async (caption: Locator): Promise<{ labelTop: number; clockTop: number; rowCenter: number }> => {
        const row = await dashboardBoundsAsync(caption);
        const { y } = await dashboardBoundsAsync(scene);
        const label = await dashboardBoundsAsync(timer.locator(':scope > span'));
        const clock = await dashboardBoundsAsync(timer.getByRole('timer'));
        return { labelTop: label.y - y, clockTop: clock.y - y, rowCenter: row.y + row.height / 2 - y };
    };
    const overtime = await offsetsAsync(open);
    await timer.click();
    const elapsed = await offsetsAsync(scene.locator('.dashboard-fasting-card__mark'));
    expect(elapsed.labelTop).toBeCloseTo(overtime.labelTop, 0);
    expect(elapsed.clockTop).toBeCloseTo(overtime.clockTop, 0);
    expect(elapsed.rowCenter).toBeCloseTo(overtime.rowCenter, 0);
    await timer.click();
    await expect(open).toBeVisible();
}

async function expectDashboardCycleDayAsync(card: Locator, label: string): Promise<void> {
    await card.locator('button.dashboard-fasting-card__plan').click();
    const days = card.locator('ol.dashboard-fasting-card__days');
    // Scroll only the panel. The card must bring the active day into view on its own.
    await days.scrollIntoViewIfNeeded();
    const current = days.locator('li[aria-current="step"]');
    await expect(current).toHaveCount(1);
    await expect(current).toContainText(label);
    await expect(current).toBeInViewport({ ratio: 1 });
}

test.describe('dashboard regression', () => {
    test.use({ timezoneId: 'UTC' });
    test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });

    test('fasting check-in saves three ratings once and returns to the refreshed timer', async ({ page }) => {
        await page.setViewportSize({ width: DASHBOARD_NARROW_WIDTH, height: 844 });
        const snapshot = createDashboardRegressionSnapshot();
        const session = { ...createDashboardRegressionFast('Intermittent'), id: '00000000-0000-4000-8000-000000000031' };
        snapshot['currentFastingSession'] = session;
        const ratings = { hungerLevel: 1, energyLevel: 4, moodLevel: 5, symptoms: [] };
        const checkInAtUtc = '2026-04-19T12:00:00Z';
        const writes: unknown[] = [];
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
        await page.route(/\/api\/v1\/fasting\/current\/check-in\/?(?:\?|$)/u, async route => {
            const request = route.request();
            const body: unknown = request.postDataJSON();
            writes.push({ method: request.method(), params: Object.fromEntries(new URL(request.url()).searchParams), body });
            const saved = {
                ...session,
                ...ratings,
                checkInAtUtc,
                checkIns: [{ ...ratings, id: '00000000-0000-4000-8000-000000000032', checkedInAtUtc: checkInAtUtc, notes: null }],
            };
            snapshot['currentFastingSession'] = saved;
            await route.fulfill(jsonFixture(fixtureContract, 'PUT', request.url(), saved));
        });
        await page.goto('/dashboard');
        const card = page.locator('fd-dashboard-fasting-card');
        const checkIn = card.locator('.dashboard-fasting-card__check-in');
        await checkIn.click();
        const save = card.getByRole('button', { name: 'Save', exact: true });
        await card.getByRole('radiogroup', { name: 'Hunger' }).getByRole('radio', { name: '1 — Not hungry' }).click();
        await card.getByRole('radiogroup', { name: 'Energy' }).getByRole('radio', { name: '4 — Good' }).click();
        await expect(save).toBeDisabled();
        await card.getByRole('radiogroup', { name: 'Mood' }).getByRole('radio', { name: '5 — Great' }).click();
        await expectNoHorizontalOverflowAsync(page);
        await save.click();
        await expect(checkIn).toContainText('Logged · 12:00');
        await expect(card.getByRole('timer')).toHaveText('15:00:00');
        expect(writes).toEqual([
            {
                method: 'PUT',
                params: { expectedSessionId: session.id, expectedCheckInCount: '0' },
                body: { ...ratings, checkInNotes: null },
            },
        ]);
    });

    for (const width of DASHBOARD_TEST_WIDTHS) {
        for (const phase of ['Intermittent', 'Extended', 'Cyclic'] as const) {
            test(`${phase} at ${width}px puts active fasting first and switches the timer above the scale`, async ({ page }) => {
                await page.setViewportSize({ width, height: 900 });
                const snapshot = createDashboardRegressionSnapshot();
                const session = createDashboardRegressionFast(phase);
                snapshot['currentFastingSession'] =
                    phase === 'Cyclic' ? { ...session, cyclicFastDays: 30, cyclicPhaseDayNumber: 30, cyclicPhaseDayTotal: 30 } : session;
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
                await page.goto('/dashboard');
                const card = page.locator('fd-dashboard-fasting-card');
                await card.scrollIntoViewIfNeeded();
                await expectDashboardFastingTimerAsync(card, phase === 'Intermittent' ? '15:00:00' : '23:00:00', '01:00:00');
                await expect(card.locator('.dashboard-fasting-card__check-in')).toBeVisible();
                await expect(page.locator('.dashboard__column > fd-dashboard-fasting-block:first-child')).toHaveCount(1);
                if (phase === 'Cyclic') {
                    await expectDashboardCycleDayAsync(card, 'Day 30');
                }
                await expectNoHorizontalOverflowAsync(page);
            });
        }
    }
});

test.describe('dashboard fasting card spacing', () => {
    test.use({ timezoneId: 'UTC' });
    for (const uiStyle of ['modern', 'classic'] as const) {
        for (const [percent, startedAtUtc] of [
            ['0', '2026-04-19T12:00:00Z'],
            // Go past the target so the Open button replaces the finish date.
            ['100', '2026-04-18T19:00:00Z'],
        ] as const) {
            test(`${uiStyle} keeps the ${percent}% marker inside the time labels`, async ({ page }) => {
                await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
                const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
                session.authenticated = true;
                const snapshot = createDashboardRegressionSnapshot();
                snapshot['currentFastingSession'] = { ...createDashboardRegressionFast('Intermittent'), startedAtUtc };
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
                await page.goto('/dashboard');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                const card = page.locator('.dashboard-fasting-card-shell');
                const track = card.getByRole('progressbar');
                const scene = card.locator('.dashboard-fasting-card__scene');
                const caption = scene.locator(percent === '100' ? '.dashboard-fasting-card__open' : '.dashboard-fasting-card__mark');
                await expect(track).toHaveAttribute('aria-valuenow', percent);
                const { height: desktopHeight } = await dashboardBoundsAsync(card);
                for (const width of [DASHBOARD_DESKTOP_WIDTH, DASHBOARD_FASTING_COLUMN_TRANSITION_WIDTH, DASHBOARD_MOBILE_WIDTH]) {
                    await page.setViewportSize({ width, height: 900 });
                    await card.scrollIntoViewIfNeeded();
                    if (width !== DASHBOARD_MOBILE_WIDTH) {
                        const frame = await dashboardBoundsAsync(card);
                        expect(frame.height).toBe(desktopHeight);
                    }
                    const picture = await dashboardBoundsAsync(scene);
                    const lastRow = await dashboardBoundsAsync(caption);
                    const bottom = picture.y + picture.height - lastRow.y - lastRow.height;
                    const touchButton = width === DASHBOARD_MOBILE_WIDTH && percent === '100';
                    expect(bottom).toBeCloseTo(touchButton ? 0 : lastRow.x - picture.x, 0);
                    const labels = await dashboardBoundsAsync(card.locator('.dashboard-fasting-card__labels'));
                    const marker = await dashboardBoundsAsync(card.locator('.dashboard-fasting-card__marker'));
                    const bar = await dashboardBoundsAsync(track);
                    expect(marker.x).toBeGreaterThanOrEqual(labels.x);
                    expect(marker.x + marker.width).toBeLessThanOrEqual(labels.x + labels.width);
                    expect(bar.x - labels.x).toBeCloseTo(labels.x + labels.width - bar.x - bar.width, 0);
                    const [gap, token] = await card.locator('h3').evaluate(title => {
                        const style = getComputedStyle(title);
                        return [style.columnGap, style.getPropertyValue('--fd-space-card-item-gap').trim()] as const;
                    });
                    expect(gap).toBe(token);
                    expect(Number.parseFloat(gap)).toBeGreaterThan(0);
                    if (percent === '100') {
                        await expectStableFastingOvertimeLayoutAsync(scene);
                    }
                }
            });
        }
    }
});

test.describe('dashboard regression active phases', () => {
    test.use({ timezoneId: 'UTC' });
    for (const phase of ['Intermittent', 'Cyclic'] as const) {
        test(`${phase} keeps the recorded phase and prioritizes the active fast on mobile`, async ({ page }) => {
            await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.setViewportSize({ width: 390, height: 844 });
            const snapshot = createDashboardRegressionSnapshot();
            const session = createDashboardRegressionFast(phase);
            snapshot['currentFastingSession'] =
                phase === 'Cyclic'
                    ? {
                          ...session,
                          startedAtUtc: '2026-04-19T10:00:00Z',
                          occurrenceKind: 'EatDay',
                          initialPlannedDurationHours: 8,
                          plannedDurationHours: 8,
                          cyclicPhaseDayNumber: 2,
                          cyclicPhaseDayTotal: DASHBOARD_CYCLE_EAT_DAYS,
                      }
                    : { ...session, startedAtUtc: '2026-04-18T19:00:00Z' };
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
            await page.goto('/dashboard');
            await page.locator('fd-dashboard-fasting-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
            const card = page.locator('fd-dashboard-fasting-card');
            const eating = card.locator('.dashboard-fasting-card-shell--eating');
            if (phase === 'Cyclic') {
                await expect(eating).toBeVisible();
                await expectDashboardFastingTimerAsync(card, '06:00:00', '02:00:00');
                await expect(page.locator('.dashboard__column > fd-dashboard-summary-block:first-child')).toHaveCount(1);
                await expectDashboardCycleDayAsync(card, 'Day 3');
            } else {
                await expect(eating).toHaveCount(0);
                await expectDashboardFastingTimerAsync(card, '+01:00:00', '17:00:00');
                await expect(page.locator('.dashboard__column > fd-dashboard-fasting-block:first-child')).toHaveCount(1);
            }
            await expectNoHorizontalOverflowAsync(page);
        });
    }
});

async function collapseMealWithKeyboardAsync(favorite: Locator, toggle: Locator): Promise<void> {
    await favorite.press('Shift+Tab');
    await expect(toggle).toBeFocused();
    await toggle.page().keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
}

for (const width of [MINIMUM_MOBILE_WIDTH, DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard meal timeline at ${width}px`, () => {
        const mobile = width !== DASHBOARD_DESKTOP_WIDTH;
        test.use({ timezoneId: 'Asia/Tbilisi', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 1000 } });
        for (const { uiStyle, theme } of [
            { uiStyle: 'classic', theme: width === DASHBOARD_MOBILE_WIDTH ? 'leaf' : 'ocean' },
            { uiStyle: 'modern', theme: 'dark' },
        ]) {
            test(`${uiStyle} ${theme} keeps snacks in chronological order and expands meals inline`, async ({ page }, testInfo) => {
                const runtimeErrors: string[] = [];
                page.on('pageerror', error => runtimeErrors.push(error.message));
                await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
                await authenticateUserAsync(page);
                await mockAuthenticatedClientApiAsync(page);
                const user = { ...createUser(), language: 'ru', uiStyle, theme };
                await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
                await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
                await page.route('**/api/v1/auth/session', async route =>
                    route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: ['User'], user })),
                );
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                    route.fulfill(jsonResponse(createMealTimelineSnapshot())),
                );
                await page.route(`**/api/v1/favorite-meals/${fixtureUuid('timeline-favorite')}`, async route => {
                    expect(route.request().method()).toBe('DELETE');
                    await route.fulfill({ status: HTTP_NO_CONTENT_STATUS });
                });
                await page.goto('/dashboard');
                const timeline = page.locator('fd-dashboard-meals-block fd-meal-timeline');
                const entries = timeline.locator('fd-meal-timeline-entry');
                await expect(entries.locator('.meal-entry__title')).toContainText(['Обед', 'Перекус', 'Обед']);
                await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                const times = timeline.locator(mobile ? '.meal-entry__time:visible' : '.meal-timeline__time:visible');
                await expect(times).toHaveText(['12:53', '13:03', '13:14']);
                const soup = entries.first();
                const toggle = soup.locator('.meal-entry__toggle');
                await expect(toggle).toHaveAttribute('aria-expanded', 'false');
                await timeline.scrollIntoViewIfNeeded();
                await testInfo.attach('webmcp-status', {
                    body: (await page.locator('meta[name="fooddiary-webmcp"]').getAttribute('content')) ?? '{}',
                    contentType: 'application/json',
                });
                await timeline.screenshot({ path: testInfo.outputPath('meal-timeline.png') });
                const contrast = await new AxeBuilder({ page }).include('fd-meal-timeline').withRules(['color-contrast']).analyze();
                expect(contrast.violations).toEqual([]);
                const help = soup.getByRole('button', { name: /Как считается полезность/u });
                await expectMealTimelineLayoutAsync(timeline, soup, help, mobile);
                await expectNoHorizontalOverflowAsync(page);
                await expect(entries.last().locator('fd-meal-thumbnail[aria-hidden="true"] img')).toHaveAttribute('src', /\/lunch\.svg$/u);
                await soup.locator('fd-meal-thumbnail').getByRole('button').press('Enter');
                const gallery = page.locator('fd-ui-image-preview-dialog');
                await expect(gallery).toBeVisible();
                await page.keyboard.press('Escape');
                await expect(gallery).toHaveCount(0);
                await expect(toggle).toHaveAttribute('aria-expanded', 'false');
                await help.click();
                await expect(help).toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
                await help.click();
                await expect(toggle).toHaveAttribute('aria-expanded', 'false');
                await soup.getByRole('button', { name: /^Убрать из избранного/u }).press('Enter');
                const favorite = soup.getByRole('button', { name: /^Добавить в избранное/u });
                await expect(favorite).toBeVisible();
                await expect(favorite).toBeEnabled();
                await expect(toggle).toHaveAttribute('aria-expanded', 'false');
                if (mobile) {
                    await toggle.tap();
                } else {
                    await toggle.press('Enter');
                }
                await expect(toggle).toHaveAttribute('aria-expanded', 'true');
                await expect(soup.locator('.meal-entry__details')).toContainText('Сметана');
                await expect(page.locator('fd-meal-detail')).toHaveCount(0);
                await expect(page).toHaveURL('/dashboard');
                await expectNoHorizontalOverflowAsync(page);
                await collapseMealWithKeyboardAsync(favorite, toggle);
                await expect(soup.locator('.meal-entry__details')).toBeHidden();
                expect(runtimeErrors).toEqual([]);
            });
        }
    });
}

for (const width of [MINIMUM_MOBILE_WIDTH, DASHBOARD_NARROW_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard meal timeline input at ${width}px`, () => {
        const mobile = width !== DASHBOARD_DESKTOP_WIDTH;
        test.use({ timezoneId: 'UTC', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 900 } });
        for (const role of ['User', 'Premium'] as const) {
            test(`${role} replaces the empty slot and restores it on Escape or close`, async ({ page }, testInfo) => {
                await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
                await authenticateUserAsync(page, role);
                await mockAuthenticatedClientApiAsync(page);
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                    route.fulfill(jsonResponse(createMealTimelineSnapshot())),
                );
                await page.goto('/dashboard');
                const timeline = page.locator('fd-dashboard-meals-block fd-meal-timeline');
                const slot = timeline.locator('fd-meals-preview-entry').first();
                const open = slot.getByRole('button', { name: 'Add food: Breakfast', exact: true });
                const trigger = slot.locator('.meals-preview__placeholder-main');
                const triggerBounds = await dashboardBoundsAsync(trigger);
                expect(triggerBounds.height).toBe(mobile ? MOBILE_ACTION_SIZE : DESKTOP_MEAL_SLOT_HEIGHT);
                const panel = slot.locator('.meals-preview__ai-panel');
                const close = panel.getByRole('button', { name: 'Collapse food input: Breakfast', exact: true });
                const premium = role === 'Premium';
                const manual = panel.getByRole('button', { name: 'Manually', exact: true });
                const history = panel.getByRole('button', { name: 'Recognition history', exact: true });
                const input = panel.getByRole('textbox');
                if (mobile) {
                    await open.tap();
                } else {
                    await open.press('Enter');
                }
                await expect(panel.locator('fd-ai-input-action-bar')).toHaveCount(1);
                await expect(slot.locator('.meals-preview__placeholder-main')).toBeHidden();
                await expect(panel.locator('.ai-input-bar__badge')).toBeVisible({ visible: !premium });
                await expect(close).toBeVisible();
                await expect(manual).toBeVisible();
                await expect(history).toBeVisible();
                await expect(premium ? input : manual).toBeFocused();
                await expectNoHorizontalOverflowAsync(page);
                await timeline.screenshot({ path: testInfo.outputPath('inline-breakfast.png') });
                const draft = 'Two eggs and toast';
                await expect(input).toHaveAccessibleName(/breakfast/iu);
                const capture = await mealCaptureControlsAsync(panel);
                const tools = [input, ...capture];
                const actions = [manual, history, close];
                await expectInlineMealRowsAsync(slot, mobile ? [tools, actions] : [[...tools, ...actions]]);
                if (mobile) {
                    await expectInlineEntryInsetsAsync(timeline, panel);
                }
                await input.fill(draft);
                const send = panel.getByRole('button', { name: 'Add', exact: true });
                await expect(send).toBeVisible();
                await expectNoHorizontalOverflowAsync(page);
                if (!premium) {
                    await send.click();
                    const dialog = page.locator('fd-premium-required-dialog');
                    await expect(dialog).toBeVisible();
                    await page.keyboard.press('Escape');
                    await expect(dialog).toBeHidden();
                    await expect(input).toHaveValue(draft);
                }
                await input.press('Escape');
                await expect(panel).toBeHidden();
                await expect(open).toBeFocused();
                await open.click();
                await expect(premium ? input : manual).toBeFocused();
                await expect(input).toHaveValue(draft);
                await close.click();
                await expect(panel).toBeHidden();
                await expect(open).toBeFocused();
                await expect(page).toHaveURL('/dashboard');
                if (!premium) {
                    await open.click();
                    await manual.click();
                    await expect(page).toHaveURL(url => url.pathname === '/meals/add' && url.searchParams.get('mealType') === 'BREAKFAST');
                    await expect(page.locator('fd-meal-picker')).toBeVisible();
                }
            });
        }
    });
}

async function expectInlineEntryInsetsAsync(timeline: Locator, panel: Locator): Promise<void> {
    const list = timeline.locator('.meal-timeline__list');
    const edge = await dashboardBoundsAsync(list);
    const border = await list.evaluate(element => Number.parseFloat(getComputedStyle(element).borderRightWidth));
    const controls = await dashboardBoundsAsync(panel.locator('.ai-input-bar__controls'));
    const divider = await dashboardBoundsAsync(panel.locator('.ai-input-bar__actions'));
    const gap = divider.y - controls.y - controls.height;
    expect(gap).toBeCloseTo(edge.x + edge.width - border - controls.x - controls.width);
    const row = await dashboardBoundsAsync(panel.locator('.ai-input-bar__row'));
    expect(gap).toBeCloseTo(controls.y - row.y);
}

async function mealCaptureControlsAsync(panel: Locator): Promise<Locator[]> {
    const controls = [panel.getByRole('button', { name: 'Recognize from photo', exact: true })];
    if (await panel.page().evaluate(() => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
        controls.push(panel.getByRole('button', { name: 'Speak your meal', exact: true }));
    }
    return controls;
}

async function expectInlineMealRowsAsync(slot: Locator, rows: Locator[][]): Promise<void> {
    const area = await dashboardBoundsAsync(slot);
    let top = area.y;
    for (const row of rows) {
        let left = area.x;
        let bottom = top;
        let center: number | undefined;
        for (const control of row) {
            const box = await dashboardBoundsAsync(control);
            center ??= box.y + box.height / 2;
            expect(box.y + box.height / 2).toBeCloseTo(center, 0);
            expect(box.y).toBeGreaterThanOrEqual(top);
            expect(box.x).toBeGreaterThanOrEqual(left);
            left = box.x + box.width;
            bottom = Math.max(bottom, box.y + box.height);
        }
        expect(left).toBeLessThanOrEqual(area.x + area.width);
        top = bottom;
    }
    expect(top).toBeLessThanOrEqual(area.y + area.height);
}

function createMealTimelineSnapshot(): Record<string, unknown> {
    const soupId = 'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d';
    const toastId = '37cb02e4-3010-59a4-a1fd-0122bf12ada9';
    const snackId = fixtureUuid('timeline-snack');
    return {
        ...createDashboardSnapshot(),
        meals: {
            items: [
                {
                    ...createMeal(soupId, '2026-04-19T08:53:00.000Z', [
                        createMealItem('59eb5058-fad0-5149-9704-7e7189d59a77', soupId, 'Куриный суп с овощами', ''),
                        createMealItem(fixtureUuid('timeline-bread'), soupId, 'Хлеб', ''),
                        createMealItem(fixtureUuid('timeline-cream'), soupId, 'Сметана', ''),
                    ]),
                    mealType: 'Lunch',
                    imageUrl: '/assets/images/stubs/meals/lunch-soup-photo.webp',
                    totalCalories: 551,
                    totalProteins: 14,
                    totalFats: 3,
                    totalCarbs: 132,
                    totalFiber: 15,
                    qualityScore: 21,
                    qualityGrade: 'red',
                    isFavorite: true,
                    favoriteMealId: fixtureUuid('timeline-favorite'),
                },
                {
                    ...createMeal(toastId, '2026-04-19T09:14:00.000Z', [
                        createMealItem('8bd2d9c8-8e63-5be9-96a7-7d27fd4799e0', toastId, 'Тост', ''),
                    ]),
                    mealType: 'Lunch',
                    totalCalories: 159,
                    totalProteins: 5,
                    totalFats: 2,
                    totalCarbs: 29,
                    totalFiber: 2,
                    qualityScore: 46,
                    qualityGrade: 'yellow',
                },
                {
                    ...createMeal(snackId, '2026-04-19T09:03:00.000Z', [
                        createMealItem(fixtureUuid('timeline-apple'), snackId, 'Яблоко', ''),
                    ]),
                    mealType: 'Snack',
                    totalCalories: 110,
                    totalProteins: 1,
                    totalFats: 0,
                    totalCarbs: 27,
                    totalFiber: 5,
                    qualityScore: 85,
                    qualityGrade: 'green',
                },
            ],
            total: 3,
        },
    };
}

test.describe('dashboard compact meal header', () => {
    test.use({ timezoneId: 'Asia/Tbilisi', isMobile: true, hasTouch: true });
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });

    for (const language of ['en', 'ru'] as const) {
        for (const width of [MINIMUM_MOBILE_WIDTH, DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
            test(`${language} title and diary action share a row at ${width}px for today and history`, async ({ page }, testInfo) => {
                const runtimeErrors: string[] = [];
                page.on('pageerror', error => runtimeErrors.push(error.message));
                page.on('console', message => {
                    if (message.type() === 'error' && message.text().startsWith('ERROR')) {
                        runtimeErrors.push(message.text());
                    }
                });
                await page.setViewportSize({ width, height: 900 });
                await page.route('**/api/v1/auth/session', async route =>
                    route.fulfill(
                        jsonResponse({
                            sessionId: '00000000-0000-4000-8000-000000000002',
                            roles: ['User'],
                            user: { ...createUser(), language },
                        }),
                    ),
                );
                await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse({ ...createUser(), language })));
                await page.route('**/api/v1/users/overview', async route =>
                    route.fulfill(jsonResponse({ ...createUserOverview(), user: { ...createUser(), language } })),
                );
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                    route.fulfill(
                        jsonResponse({
                            ...createDashboardSnapshot(),
                            meals: {
                                items: [createMeal('e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', '2026-04-18T08:00:00.000Z', [])],
                                total: 1,
                            },
                        }),
                    ),
                );
                await page.addInitScript(locale => {
                    localStorage.setItem('fd_language', locale);
                }, language);
                for (const path of ['/dashboard', '/dashboard?date=2026-04-18']) {
                    await page.goto(path);
                    const timeline = page.locator('fd-dashboard-meals-block fd-meal-timeline');
                    await timeline.scrollIntoViewIfNeeded();
                    const title = timeline.getByRole('heading', { name: language === 'ru' ? 'Приёмы пищи' : 'Meals', exact: true });
                    const diary = timeline.getByRole('button', { name: language === 'ru' ? 'В дневник' : 'Open diary', exact: true });
                    await expect(title).toBeVisible();
                    await expect(diary).toBeVisible();
                    await expectMealTimelineHeaderAsync(timeline, width < DASHBOARD_DESKTOP_START);
                    await expect(timeline.locator('.meal-timeline__row--empty')).toHaveCount(path.includes('?') ? 0 : 2);
                    await expectNoHorizontalOverflowAsync(page);
                    await testInfo.attach('webmcp-status', {
                        body: (await page.locator('meta[name="fooddiary-webmcp"]').getAttribute('content')) ?? '{}',
                        contentType: 'application/json',
                    });
                    await timeline.screenshot({ path: testInfo.outputPath(`${path.includes('?') ? 'history' : 'today'}.png`) });
                }
                expect(runtimeErrors).toEqual([]);
            });
        }
    }
});

for (const scenario of [
    {
        zone: 'UTC',
        now: '2026-04-19T12:00:00Z',
        today: '2026-04-19',
        todayStart: '2026-04-19T00:00:00.000Z',
        todayEnd: '2026-04-19T23:59:59.999Z',
        historicalStart: '2026-03-08T00:00:00.000Z',
        historicalEnd: '2026-03-08T23:59:59.999Z',
    },
    {
        zone: 'Asia/Tbilisi',
        now: '2026-04-19T20:30:00Z',
        today: '2026-04-20',
        todayStart: '2026-04-19T20:00:00.000Z',
        todayEnd: '2026-04-20T19:59:59.999Z',
        historicalStart: '2026-03-07T20:00:00.000Z',
        historicalEnd: '2026-03-08T19:59:59.999Z',
    },
    {
        zone: 'America/Los_Angeles',
        now: '2026-04-20T06:30:00Z',
        today: '2026-04-19',
        todayStart: '2026-04-19T07:00:00.000Z',
        todayEnd: '2026-04-20T06:59:59.999Z',
        historicalStart: '2026-03-08T08:00:00.000Z',
        historicalEnd: '2026-03-09T06:59:59.999Z',
    },
]) {
    test.describe(`dashboard selected-day meal navigation in ${scenario.zone}`, () => {
        test.use({ timezoneId: scenario.zone, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
        for (const historical of [false, true]) {
            test(`opens ${historical ? 'historical' : 'today'} meals with a persistent day filter`, async ({ page }) => {
                await page.clock.install({ time: new Date(scenario.now) });
                await authenticateUserAsync(page);
                await mockAuthenticatedClientApiAsync(page);
                const day = historical ? '2026-03-08' : scenario.today;
                const start = historical ? scenario.historicalStart : scenario.todayStart;
                const end = historical ? scenario.historicalEnd : scenario.todayEnd;
                const meals = [
                    createMeal('e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', start, []),
                    createMeal('37cb02e4-3010-59a4-a1fd-0122bf12ada9', end, []),
                    createMeal('00000000-0000-4000-8000-000000000099', new Date(Date.parse(end) + 1).toISOString(), []),
                ];
                await page.route('**/api/v1/meals/overview?**', async route => {
                    const params = new URL(route.request().url()).searchParams;
                    const calendar = new Intl.DateTimeFormat('sv-SE', { timeZone: params.get('timeZoneId') ?? scenario.zone });
                    const included = meals.filter(meal => calendar.format(new Date(String(meal['date']))) === params.get('diaryDate'));
                    await route.fulfill(
                        jsonResponse({
                            allMeals: { data: included, page: 1, limit: 20, totalPages: 1, totalItems: included.length },
                            datesWithMeals: [day],
                            daySummaries: [{ date: day, totalCalories: 1810, mealCount: included.length }],
                            favoriteItems: [],
                            favoriteTotalCount: 0,
                        }),
                    );
                });
                const dashboardPath = historical ? `/dashboard?date=${day}` : '/dashboard';
                await page.goto(dashboardPath);
                const diary = page.locator('fd-dashboard-meals-block').getByRole('button', { name: 'Open diary', exact: true });
                await diary.scrollIntoViewIfNeeded();
                const requestPromise = page.waitForRequest(request => new URL(request.url()).pathname.endsWith('/meals/overview'));
                await diary.press('Enter');
                const request = await requestPromise;
                const query = new URL(request.url()).searchParams;
                expect(query.get('diaryDate')).toBe(day);
                expect(query.get('timeZoneId')).toBe(scenario.zone);
                expect(query.get('groupByDay')).toBe('true');
                expect(query.has('dateFrom')).toBe(false);
                expect(query.has('dateTo')).toBe(false);
                await expect(page).toHaveURL(`/meals?dateFrom=${day}&dateTo=${day}`);
                const selected = page.locator('fd-diary-week .day[aria-pressed="true"]');
                const entries = page.locator('fd-meal-list-day fd-meal-card');
                await expectDiaryModesAsync(page);
                await expect(selected.locator('.has-meals')).toBeVisible();
                await expect(entries).toHaveCount(2);
                await expect(entries.first().locator('.title time')).toHaveText('00:00');
                await expect(entries.last().locator('.title time')).toHaveText('23:59');
                await page.reload();
                await expectDiaryModesAsync(page);
                await expect(selected.locator('.has-meals')).toBeVisible();
                await expect(entries).toHaveCount(2);
                await page.goBack();
                await expect(page).toHaveURL(dashboardPath);
                await expect(page.locator('fd-dashboard-meals-block').getByRole('heading', { name: 'Meals', exact: true })).toBeVisible();
            });
        }
    });
}

test.describe('desktop day summary spacing', () => {
    test.use({ timezoneId: 'UTC', viewport: { width: DASHBOARD_DESKTOP_WIDTH, height: 1000 } });

    for (const uiStyle of ['modern', 'classic'] as const) {
        test(`aligns the ${uiStyle} nutrient cards with the day pulse`, async ({ page }) => {
            await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
            const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
            session.authenticated = true;
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(createMealTimelineSnapshot())));
            await page.goto('/dashboard');
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            const card = page.locator('fd-day-nutrition-summary .day-summary');
            const meal = card.locator('fd-day-summary-pulse .meal');
            await expect(meal).toBeVisible();
            await page.evaluate(async () => {
                await document.fonts.ready;
            });

            await expectDesktopDaySummaryInsetsAsync(card, meal);
            await page.setViewportSize({ width: 1920, height: 1000 });
            await expectDesktopDaySummaryInsetsAsync(card, meal);
            const { height } = await dashboardBoundsAsync(card);
            await card.locator('.day-summary__nutrient--carbs').click();
            await expect(card.locator('fd-day-summary-details')).toBeVisible();
            const details = await dashboardBoundsAsync(card);
            expect(details.height).toBeCloseTo(height, 0);
        });
    }
});

async function expectDesktopDaySummaryInsetsAsync(card: Locator, meal: Locator): Promise<void> {
    const frame = await dashboardBoundsAsync(card);
    const carbs = await dashboardBoundsAsync(card.locator('.day-summary__nutrient--carbs'));
    const fiber = await dashboardBoundsAsync(card.locator('.day-summary__nutrient--fiber'));
    const entry = await dashboardBoundsAsync(meal);
    const bottom = carbs.y + carbs.height;
    expect(frame.y + frame.height - bottom).toBeCloseTo(carbs.x - frame.x, 0);
    expect(fiber.y + fiber.height).toBeCloseTo(bottom, 0);
    expect(entry.y + entry.height).toBeCloseTo(bottom, 0);
}

test.describe('dashboard regression interactions', () => {
    test.use({ timezoneId: 'UTC' });
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });

    for (const width of DASHBOARD_TEST_WIDTHS) {
        test(`nutrient labels follow their contour quadrants at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 1000 });
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
            );
            await page.goto('/dashboard');
            const summary = page.locator('fd-day-nutrition-summary');
            await summary.scrollIntoViewIfNeeded();
            const protein = await dashboardBoundsAsync(summary.locator('.day-summary__nutrient--protein'));
            const fats = await dashboardBoundsAsync(summary.locator('.day-summary__nutrient--fats'));
            const carbs = await dashboardBoundsAsync(summary.locator('.day-summary__nutrient--carbs'));
            const fiber = await dashboardBoundsAsync(summary.locator('.day-summary__nutrient--fiber'));
            expect(fats.x).toBeGreaterThan(protein.x);
            expect(fats.y).toBeCloseTo(protein.y, 0);
            expect(carbs.y).toBeGreaterThan(protein.y + protein.height);
            expect(carbs.x).toBeLessThan(fiber.x);
            expect(fiber.y).toBeCloseTo(carbs.y, 0);
            await expectAnchoredDaySummaryHintAsync(page, summary);
            await expectNoHorizontalOverflowAsync(page);
        });
    }
    test('day summary help stays anchored without displacing the pulse', async ({ page }) => expectStableDaySummaryHelpAsync(page));

    test('mobile today has one water card before meals; historical dates disable quick additions', async ({ page }) => {
        await page.setViewportSize({ width: MINIMUM_MOBILE_WIDTH, height: 844 });
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
            route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
        );
        await page.goto('/dashboard');
        await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
        await expect(page.locator('fd-hydration-card')).toHaveCount(1);
        await expect(page.locator('.dashboard__column:not(.dashboard__column--aside) fd-hydration-card')).toBeVisible();
        await expect(page.locator('fd-hydration-card .hydration-card__quick-action')).toHaveCount(DASHBOARD_WATER_ACTIONS);
        await expectStableHydrationPanelsAsync(page);
        await page.goto('/dashboard?date=2026-04-18');
        await expect(page.locator('fd-dashboard-quick-add')).toHaveCount(0);
        await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
        await expect(page.locator('fd-hydration-card')).toHaveCount(1);
        await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
        await expect(page.locator('fd-hydration-card .hydration-card__quick-action')).toHaveCount(0);
        const energy = page.locator('fd-tdee-insight-card');
        await energy.locator('.tdee-balance__goal button').click();
        await expect(energy.locator('.tdee-card__settings')).toContainText('current', { ignoreCase: true });
    });

    test('the weekly chart preserves its plot with a responsive day summary and opens the selected date', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
            route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
        );
        await page.goto('/dashboard');
        const chart = page.locator('fd-nutrition-weekly-trend-card');
        await chart.scrollIntoViewIfNeeded();
        const choices = chart.locator('fd-ui-trend-chart button[aria-pressed]');
        await expect(choices).toHaveCount(DASHBOARD_WEEK_DAYS);
        await expect(chart.locator('.nutrition-trend__open-day')).toBeHidden();
        const plot = await dashboardBoundsAsync(choices.first().locator('.trend__plot'));
        const weekday = await dashboardBoundsAsync(choices.first().locator('.trend__date > span'));
        expect(weekday.y).toBeGreaterThanOrEqual(plot.y + plot.height);
        const original = await dashboardBoundsAsync(chart);
        await choices.nth(DASHBOARD_PREVIOUS_DAY_INDEX).click();
        await expect(chart.locator('.nutrition-trend__day-calories')).toContainText('1,800');
        await expectTrendMetricSwitchAsync(chart, choices.nth(DASHBOARD_PREVIOUS_DAY_INDEX));
        await expectStableEmptyDayAsync(chart, choices.first(), original);
        await expectResponsiveDaySummaryAsync(chart);
        await chart.locator('.nutrition-trend__open-day').click();
        await expect(page).toHaveURL(/date=2026-04-13/);
        await expect(page.locator('fd-dashboard-quick-add')).toHaveCount(0);
        await page.goBack();
        await expect(page.locator('fd-dashboard-quick-add')).toBeVisible();
    });
});

async function expectTrendMetricSwitchAsync(chart: Locator, selectedDay: Locator): Promise<void> {
    const axisUnit = chart.locator('.fd-ui-bar-chart__axis-unit');
    await expect(axisUnit).toHaveText('kcal');
    await expect(axisUnit).toHaveCSS('font-style', 'italic');
    await chart.locator('.nutrition-trend__metric--proteins').click();
    await expect(axisUnit).toHaveText('g');
    await expect(selectedDay).toHaveAttribute('aria-pressed', 'true');
    await chart.locator('.nutrition-trend__reset button').click();
    await expect(axisUnit).toHaveText('kcal');
}

async function expectStableEmptyDayAsync(chart: Locator, day: Locator, original: { width: number; height: number }): Promise<void> {
    const populatedPlot = await dashboardBoundsAsync(chart.locator('.nutrition-trend__chart'));
    await day.click();
    await expect(chart.locator('.nutrition-trend__no-entries')).toHaveText('No entries');
    const empty = await dashboardBoundsAsync(chart);
    const emptyPlot = await dashboardBoundsAsync(chart.locator('.nutrition-trend__chart'));
    expect(Math.abs(populatedPlot.height - emptyPlot.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(populatedPlot.width - emptyPlot.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(original.width - empty.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(original.height - empty.height)).toBeLessThanOrEqual(2);
}

async function expectCompactWaterButtonsAsync(buttons: Locator, count: number): Promise<void> {
    await expect(buttons).toHaveCount(count);
    for (const button of await buttons.all()) {
        await expect(button).toHaveCSS('height', `${MOBILE_ACTION_SIZE}px`);
        await expect(button.locator('.fd-ui-button__content')).toHaveCSS('height', '32px');
    }
}

test.describe('water goal navigation', () => {
    test.use({ timezoneId: 'UTC' });
    for (const [width, goalMl] of [
        [MINIMUM_MOBILE_WIDTH, null],
        [DASHBOARD_DESKTOP_WIDTH, 0],
    ] as const) {
        test(`water without a goal keeps the glass, history controls and goal link at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const entries = ['12', '11', '10', '09'].map(hour =>
                hydrationEntryFixture({ id: fixtureUuid(`water-${hour}`), timestampUtc: `2026-04-19T${hour}:00:00Z` }),
            );
            const snapshot = {
                ...createDashboardRegressionSnapshot(),
                hydration: { dateUtc: MEASUREMENT_DATE, goalMl, totalMl: 1000 },
                hydrationHistory: { entries, hasMore: false },
            };
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
            await page.goto('/dashboard');
            const card = page.locator('.hydration-card');
            await expect(card.locator('.hydration-card__vessel')).toBeVisible();
            await card.getByRole('button', { name: 'History', exact: true }).click();
            const header = card.locator('.hydration-history__header');
            await expect(header.getByRole('button', { name: 'Set water goal' })).toBeVisible();
            await header.locator('.hydration-history__pager').getByRole('button', { name: 'Earlier entries' }).click();
            await expect(card.locator('.hydration-history__entry')).toHaveCount(1);
            await header.getByRole('button', { name: 'Back to water card' }).click();
            await card.locator('.hydration-card__set-goal').getByRole('button', { name: 'Set water goal' }).click();
            await expect(page).toHaveURL(/\/goals$/u);
        });
    }
});

async function expectCompactCardActionAsync(action: Locator): Promise<void> {
    await expect(action).toHaveCSS('height', '44px');
    await expect(action.locator('.fd-ui-button__content')).toHaveCSS('height', '36px');
}

async function dashboardPanelBoundsAsync(card: Locator): Promise<{ height: number; headingTop: number }> {
    return card.locator('h3:visible').evaluate(heading => {
        const frame = heading.closest('.cycle-summary-card, .weight-trend-card')?.getBoundingClientRect();
        if (frame === undefined) {
            throw new Error('Expected a dashboard card around the visible heading');
        }
        return { height: frame.height, headingTop: heading.getBoundingClientRect().top - frame.top };
    });
}

for (const width of [DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard cycle layout at ${width}px`, () => {
        const mobile = width < DASHBOARD_DESKTOP_START;
        test.use({ timezoneId: 'UTC', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 900 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`keeps the ${uiStyle} cycle editor aligned and its fields in view`, async ({ page }) => {
                await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
                const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
                session.authenticated = true;
                await page.goto('/dashboard');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                const block = page.locator('fd-dashboard-cycle-block:not(fd-page-skeleton *)');
                await block.scrollIntoViewIfNeeded();
                const card = block.locator('.cycle-summary-card');
                const setup = card.getByRole('button', { name: 'Set up cycle' });
                await expect(setup).toBeVisible();
                const inset = mobile ? `${DASHBOARD_CARD_INSET[uiStyle]}px` : '12px';
                await expect(card).toHaveCSS('padding-left', inset);
                if (mobile) {
                    await expectCompactCardActionAsync(setup);
                }

                const snapshot = { ...createDashboardSnapshot(), currentCycle: configuredCycle() };
                await page.route('**/api/v1/dashboard?**', async route =>
                    route.fulfill(jsonFixture(fixtureContract, 'GET', '/api/v1/dashboard', snapshot)),
                );
                await page.reload();
                await block.scrollIntoViewIfNeeded();
                const log = card.getByRole('button', { name: 'Log', exact: true });
                await expect(log).toBeVisible();
                await page.evaluate(async () => {
                    await document.fonts.ready;
                });
                await expect(card).toHaveCSS('padding-left', inset);
                await expect(card.locator('.cycle-summary-card__overview')).toHaveCSS('height', '256px');
                if (mobile) {
                    await expectCompactCardActionAsync(log);
                }
                const overview = await dashboardPanelBoundsAsync(card);
                await log.click();
                const editor = card.locator('fd-cycle-quick-check');
                await expect(editor.getByRole('button', { name: 'Period start' })).toBeVisible();
                await expect(editor.locator('fd-ui-chip-select')).toBeVisible();
                const opened = await dashboardPanelBoundsAsync(card);
                expect(opened.height).toBeCloseTo(overview.height, 0);
                expect(Math.abs(opened.headingTop - overview.headingTop)).toBeLessThanOrEqual(1);
                for (const panel of [editor, editor.locator('.cycle-check__fields')]) {
                    expect(await panel.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
                }
                if (mobile) {
                    await expectCompactCardActionAsync(editor.getByRole('button', { name: 'Save', exact: true }));
                }
                await editor.getByRole('button', { name: 'Close' }).click();
                await expect(log).toBeFocused();
                const closed = await dashboardPanelBoundsAsync(card);
                expect(closed.height).toBeCloseTo(overview.height, 0);
                expect(closed.headingTop).toBeCloseTo(overview.headingTop, 0);
            });
        }
    });
}

test.describe('desktop water card spacing', () => {
    test.use({ viewport: { width: DASHBOARD_DESKTOP_WIDTH, height: 900 } });
    for (const uiStyle of ['modern', 'classic'] as const) {
        test(`keeps the ${uiStyle} water heading aligned across panels`, async ({ page }) => {
            const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
            session.authenticated = true;
            await page.goto('/dashboard');
            await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
            await expectStableHydrationPanelsAsync(page);
        });
    }
});

async function expectStableHydrationPanelsAsync(page: Page): Promise<void> {
    const card = page.locator('fd-hydration-card .hydration-card');
    const back = card.getByRole('button', { name: 'Back to water card' });
    await expect(card.locator('.hydration-card__total')).toBeVisible();
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    const { height, y } = await dashboardBoundsAsync(card);
    const title = await dashboardBoundsAsync(card.locator('.fd-ui-card-heading__title'));
    const titleCenter = title.y + title.height / 2 - y;
    const compact = (page.viewportSize()?.width ?? DASHBOARD_DESKTOP_WIDTH) < DASHBOARD_DESKTOP_START;
    if (compact) {
        await expect(card.locator('.hydration-card__vessel-wrap')).toHaveCSS('height', `${DASHBOARD_PHONE_GLASS_HEIGHT}px`);
        await expectCompactWaterButtonsAsync(card.locator('.hydration-card__quick-action button'), DASHBOARD_WATER_ACTIONS);
    }
    for (const name of ['Custom', 'History']) {
        const open = card.getByRole('button', { name, exact: true });
        await open.click();
        await expect(back).toBeVisible();
        const opened = await dashboardBoundsAsync(card);
        expect(opened.height, `Water card height in ${name}`).toBeCloseTo(height, 0);
        const panel = card.locator('fd-hydration-portion, fd-hydration-history');
        const heading = await dashboardBoundsAsync(panel.locator('h3'));
        const panelCenter = heading.y + heading.height / 2 - opened.y;
        expect(Math.abs(panelCenter - titleCenter), `Water heading shift in ${name}`).toBeLessThanOrEqual(2);
        if (compact) {
            expect(await panel.evaluate(el => el.scrollHeight - el.clientHeight), `Internal scroll in ${name}`).toBeLessThanOrEqual(1);
            if (name === 'Custom') {
                await expectCompactWaterButtonsAsync(panel.locator('.hydration-portion__preset button'), DASHBOARD_WATER_PRESETS);
                await expectCompactWaterButtonsAsync(panel.locator('.hydration-portion__save button'), 1);
            }
        }
        await back.click();
        await expect(open).toBeVisible();
        const closed = await dashboardBoundsAsync(card);
        expect(closed.height, `Water card height after closing ${name}`).toBeCloseTo(height, 0);
    }
}

async function expectAnchoredDaySummaryHintAsync(page: Page, summary: Locator): Promise<void> {
    const info = summary.locator('.info button');
    await info.scrollIntoViewIfNeeded();
    const before = await dashboardBoundsAsync(info);
    await info.click();
    const hint = page.getByRole('tooltip');
    await expect(hint).toContainText('The ring shows');
    await expect(hint).toBeInViewport({ ratio: 1 });
    await expect(info).toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
    const opened = await dashboardBoundsAsync(info);
    expect(opened.y).toBeCloseTo(before.y, 0);
    const icon = await dashboardBoundsAsync(info.locator('fd-ui-icon'));
    const title = await dashboardBoundsAsync(summary.locator('.overview h2'));
    const maxTitleGap = 11;
    const maxPointerGap = 8;
    expect(icon.x - title.x - title.width).toBeGreaterThan(0);
    expect(icon.x - title.x - title.width).toBeLessThanOrEqual(maxTitleGap);
    const tip = await hint.evaluate(element => {
        const pointer = getComputedStyle(element, '::before');
        const panel = element.getBoundingClientRect();
        const below = element.parentElement?.dataset['arrowSide'] === 'top';
        const projection = Number.parseFloat(pointer.width) / Math.SQRT2;
        return {
            x: panel.left + element.clientLeft + Number.parseFloat(pointer.left),
            y: below ? panel.top - projection : panel.bottom + projection,
            below,
        };
    });
    expect(Math.abs(tip.x - icon.x - icon.width / 2)).toBeLessThanOrEqual(1);
    const gap = tip.below ? tip.y - icon.y - icon.height : icon.y - tip.y;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(maxPointerGap);
    await info.click();
    await expect(hint).toBeHidden();
}

async function expectStableDaySummaryHelpAsync(page: Page): Promise<void> {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
        route.fulfill(jsonResponse({ ...createMealTimelineSnapshot(), dailyGoal: 800 })),
    );
    await page.goto('/dashboard');
    const summary = page.locator('fd-day-nutrition-summary');
    await summary.scrollIntoViewIfNeeded();
    await page.addStyleTag({ content: 'fd-day-nutrition-summary :is(h2, h3), .fd-ui-hint { font-size: 1.25rem !important; }' });
    await page.evaluate(async () => {
        await document.fonts.ready;
    });
    const { height } = await dashboardBoundsAsync(summary);
    const help = page.getByRole('tooltip');
    const replay = summary.getByRole('button', { name: 'Replay day', exact: true });
    const legend = summary.locator('.legend button');
    const info = summary.locator('.info button');
    await expect(legend.locator('.goal-dash')).toBeVisible();
    await expect(legend.locator('.hatch')).toBeVisible();
    await expect(legend).toHaveText(/Goal\s*Over goal/u, { useInnerText: true });
    for (const trigger of [legend, info]) {
        await trigger.click();
        await expect(help).toContainText(trigger === legend ? 'The dashed line marks' : 'The ring shows');
        await expect(trigger).toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
        await expect(replay).toBeVisible();
        const opened = await dashboardBoundsAsync(summary);
        expect(opened.height).toBeCloseTo(height, 0);
        await page.keyboard.press('Escape');
        await expect(help).toBeHidden();
        await expect(trigger).not.toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
        const closed = await dashboardBoundsAsync(summary);
        expect(closed.height).toBeCloseTo(height, 0);
    }

    await legend.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(info).toBeFocused();
    await expect(info).toHaveCSS('outline-style', 'none');
    await expect(info.locator('fd-ui-icon')).toHaveCSS('outline-style', 'solid');
    await expect(help).toContainText('The ring shows');
    await page.keyboard.press('Escape');
    await expect(help).toBeHidden();

    await page.setViewportSize({ width: MINIMUM_MOBILE_WIDTH, height: 1000 });
    await expect(legend).toBeHidden();
    await expect(legend.locator('.goal-dash')).toBeHidden();
    await expect(legend.locator('.hatch')).toBeHidden();
    await info.click();
    await expect(help).toBeVisible();
    await info.click();
    await expect(help).toBeHidden();
    await expectNoHorizontalOverflowAsync(page);

    await replay.click();
    await expect(legend).toBeVisible();
    await expect(legend).toHaveAccessibleName('Full day');
    await summary.getByRole('button', { name: 'Pause', exact: true }).click();
    await expectNoHorizontalOverflowAsync(page);
    await page.setViewportSize({ width: DASHBOARD_DESKTOP_WIDTH, height: 1000 });
    await expect(legend).toBeVisible();
    await expect(legend).toHaveAccessibleName('Full day');
    await legend.click();
    await expect(replay).toBeVisible();
    await expect(legend.locator('.goal-dash')).toBeVisible();
    await expect(legend.locator('.hatch')).toBeVisible();
}

test.describe('dashboard nutrition trend geometry', () => {
    test.use({ timezoneId: 'UTC' });
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });

    for (const width of [MINIMUM_MOBILE_WIDTH, DASHBOARD_MOBILE_WIDTH, DASHBOARD_TABLET_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
        test(`nutrition trend centers labels beneath bounded columns at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 1000 });
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
            );
            await page.goto('/dashboard');
            const chart = page.locator('fd-nutrition-weekly-trend-card');
            await chart.scrollIntoViewIfNeeded();
            for (const days of [DASHBOARD_WEEK_DAYS, DASHBOARD_SHORT_TREND_DAYS]) {
                await chart.getByRole('radio', { name: `${days} days`, exact: true }).click();
                const bars = chart.locator('.trend__column');
                const labels = chart.locator('.trend__date strong');
                await expect(bars).toHaveCount(days);
                const selected = chart.locator('.trend__column[aria-pressed="true"]');
                const column = await dashboardBoundsAsync(selected);
                const date = await dashboardBoundsAsync(selected.locator('.trend__date strong'));
                expect(column.y + column.height - date.y - date.height, 'Space below the selected date').toBeCloseTo(
                    DASHBOARD_TREND_DATE_INSET,
                    0,
                );
                for (let index = 0; index < days; index++) {
                    const bar = await dashboardBoundsAsync(bars.nth(index));
                    const label = await dashboardBoundsAsync(labels.nth(index));
                    expect(
                        Math.abs(bar.x + bar.width / 2 - label.x - label.width / 2),
                        'date label stays centered on its column',
                    ).toBeLessThanOrEqual(1);
                    const stack = bars.nth(index).locator('.trend__bar');
                    if (await stack.isVisible()) {
                        const visibleBar = await dashboardBoundsAsync(stack);
                        expect(Math.abs(visibleBar.x + visibleBar.width / 2 - label.x - label.width / 2)).toBeLessThanOrEqual(1);
                        expect(visibleBar.width, 'three-day columns retain a readable width').toBeLessThanOrEqual(
                            DASHBOARD_TREND_MAX_COLUMN_WIDTH,
                        );
                    }
                }
                await expect(chart.locator('.trend__bar:visible')).toHaveCount(1);
                await expectResponsiveDaySummaryAsync(chart);
                await expectNoHorizontalOverflowAsync(page);
                await chart.screenshot({ path: testInfo.outputPath(`trend-${days}-days.png`) });
            }
            expect(errors).toEqual([]);
        });
    }
});

test('restores keyboard focus after dismissing the meal time picker', async ({ page }, testInfo) => {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.goto('/meals/add');

    await page.locator('button[aria-controls="meal-date-fields"]:visible').click();
    const timeInput = page.locator('fd-ui-time-input');
    const field = timeInput.getByRole('combobox');
    const trigger = timeInput.getByRole('button');
    await field.focus();
    await page.keyboard.press('Tab');
    await expect(trigger).toBeFocused();
    await expect(field).toHaveAttribute('aria-expanded', 'false');

    await trigger.press('Enter');
    const panel = page.locator('.fd-ui-time-input__panel');
    await expect(panel.getByRole('button', { pressed: true }).first()).toBeFocused();
    await expect(field).toHaveAttribute('aria-expanded', 'true');
    await page.screenshot({ path: testInfo.outputPath('time-picker-keyboard-focus.png') });

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(field).toHaveAttribute('aria-expanded', 'false');
});

const FREE_SUBSCRIPTION_LINK = 'Subscription · Free';
const SAVED_PROFILE_PHOTO = { profileImage: '/assets/pwa/icon-192x192.png', profileImageAssetId: fixtureUuid('saved-profile-photo') };
const UPLOADED_PROFILE_PHOTO_ID = fixtureUuid('profile-avatar-crop');

test('keeps native menu focus and expanded state in sync with its overlay', async ({ page, baseURL }, testInfo) => {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    const { profileUpdates } = await mockProfileAvatarUploadAsync(page, baseURL, { ...createUser(), ...SAVED_PROFILE_PHOTO });
    await page.goto('/profile');

    const trigger = page.getByRole('button', { name: 'Change profile photo' });
    const menu = page.getByRole('menu');
    const replace = menu.getByRole('menuitem', { name: 'Replace' });
    const remove = menu.getByRole('menuitem', { name: 'Remove' });
    await expect(trigger.locator('img')).toHaveAttribute('src', SAVED_PROFILE_PHOTO.profileImage);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await trigger.press('ArrowDown');
    await expect(menu).toBeVisible();
    await expect(replace).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(remove).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.screenshot({ path: testInfo.outputPath('native-menu-keyboard-focus.png') });

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await trigger.press('Space');
    await expect(replace).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(menu).toBeHidden();
    await expect(page.getByRole('link', { name: FREE_SUBSCRIPTION_LINK, exact: true })).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await trigger.click();
    await expect(menu).toBeVisible();
    await page.locator('.cdk-overlay-transparent-backdrop').click({ position: { x: 1, y: 1 } });
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(profileUpdates).toEqual([]);
});

const PROFILE_GOALS = { desiredWeightKg: 60, desiredWaistCm: 70, dailyCalorieTarget: 1850, waterGoal: 2000 };
const UPDATED_PROFILE_GOALS = { desiredWeightKg: 61.5, desiredWaistCm: 71, dailyCalorieTarget: 1900, waterGoal: 2100 };

async function mockProfileGoalsAsync(page: Page): Promise<unknown[]> {
    await authenticateUserAsync(page);
    const writes: unknown[] = [];
    let user = { ...createUser(), ...PROFILE_GOALS, heightCm: 168, goalsRevision: 'goals-v1' };
    await mockAuthenticatedClientApiAsync(page, () => user);
    await page.route('**/api/v1/users/info', async route => {
        expect(route.request().method()).toBe('GET');
        await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), user));
    });
    await page.route('**/api/v1/users/overview', async route => {
        await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), { ...createUserOverview(), user }));
    });
    await page.route(/\/api\/v1\/goals(?:\?|$)/u, async route => {
        const request = route.request();
        expect(request.method()).toBe('PATCH');
        const patch: unknown = request.postDataJSON();
        writes.push({ revision: new URL(request.url()).searchParams.get('expectedRevision'), patch });
        user = { ...user, ...UPDATED_PROFILE_GOALS, goalsRevision: 'goals-v2' };
        await route.fulfill(
            jsonFixture(fixtureContract, 'PATCH', request.url(), {
                ...UPDATED_PROFILE_GOALS,
                calorieCyclingEnabled: false,
                revision: user.goalsRevision,
            }),
        );
    });
    return writes;
}

const PROFILE_VIEWPORTS = [
    { width: 320, height: 720 },
    { width: 390, height: 844 },
    { width: 1440, height: 1000 },
] as const;
const PROFILE_DESKTOP_MIN_WIDTH = 768;
const PRIVACY_CONSENT_AND_DATA_TITLES = 7;

for (const viewport of PROFILE_VIEWPORTS) {
    test(`keeps the profile metrics card stable while cancelling and saving goals at ${viewport.width}px`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const writes = await mockProfileGoalsAsync(page);
        await page.goto('/profile');
        const card = page.locator('[data-tour-id="user-manage-body"]');
        const edit = card.locator('[data-profile-edit] button');
        const save = card.locator('[data-profile-save] button');
        const weight = card.locator('[data-profile-goal="desiredWeightKg"] input');
        const readHeightAsync = async (): Promise<number> => card.evaluate(element => element.getBoundingClientRect().height);
        await expect(edit).toBeEnabled();
        await page.evaluate(async () => document.fonts.ready.then(() => {}));
        const initialHeight = await readHeightAsync();
        await edit.click();
        await expect(weight).toHaveValue(String(PROFILE_GOALS.desiredWeightKg));
        await expect(save).toBeDisabled();
        await expect(card.locator('[data-profile-goal] .fd-ui-input__unit')).toHaveText(['kg', 'cm', 'kcal', 'ml']);
        await expect(card.locator('.fd-ui-select__prefix')).toBeVisible();
        await expect(card.locator('[data-profile-goal] .fd-ui-input__prefix:visible')).toHaveCount(Object.keys(PROFILE_GOALS).length);
        const inputs = card.locator('[data-profile-goal] input');
        expect(await inputs.evaluateAll(fields => fields.every(field => field.scrollWidth <= field.clientWidth))).toBe(true);
        const offsets = await card.locator('.fd-ui-input__control-wrap, .fd-ui-select__control-wrap').evaluateAll(fields => {
            const center = (element: Element): number => {
                const box = element.getBoundingClientRect();
                return box.top + box.height / 2;
            };
            return fields.flatMap(field => {
                const parts = field.querySelectorAll('input, .fd-ui-input__unit, .fd-ui-select__value');
                return Array.from(parts, part => center(part) - center(field));
            });
        });
        for (const offset of offsets) {
            expect(offset).toBeCloseTo(0, 0);
        }
        const activitySelect = card.locator('fd-ui-select button[aria-haspopup="listbox"]');
        await activitySelect.click();
        const options = page.getByRole('listbox');
        await expect(options).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await expect(options).toBeHidden();
        await weight.fill('');
        await weight.blur();
        await expect(weight).toHaveAttribute('placeholder', '—');
        await expect(weight).toHaveValue('');
        await expect.poll(readHeightAsync).toBe(initialHeight);
        await card.locator('[data-profile-cancel] button').click();
        await expect(edit).toBeFocused();
        expect(writes).toEqual([]);

        await card.locator('button.metrics__activity').click();
        await expect(options).toBeFocused();
        await expect(options).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await expect(options).toBeHidden();
        await expect(activitySelect).toBeFocused();
        await card.locator('[data-profile-cancel] button').click();
        await expect(edit).toBeVisible();
        expect(writes).toEqual([]);

        await edit.click();
        await expect(weight).toHaveValue(String(PROFILE_GOALS.desiredWeightKg));
        for (const [key, value] of Object.entries(UPDATED_PROFILE_GOALS)) {
            await card.locator(`[data-profile-goal="${key}"] input`).fill(String(value).replace('.', ','));
        }
        await expect(page.locator('fd-unsaved-changes-bar')).toBeHidden();
        await save.click();
        await expect(edit).toBeVisible();
        expect(writes).toEqual([{ revision: 'goals-v1', patch: UPDATED_PROFILE_GOALS }]);
        await expect.poll(readHeightAsync).toBe(initialHeight);
        await expectNoHorizontalOverflowAsync(page);
        await page.reload();
        await edit.click();
        for (const [key, value] of Object.entries(UPDATED_PROFILE_GOALS)) {
            await expect(card.locator(`[data-profile-goal="${key}"] input`)).toHaveValue(String(value));
        }
    });
}

test.describe('profile height native draft', () => {
    test.use({ serviceWorkers: 'block' });

    test('does not save an unfinished metric height and saves the corrected height', async ({ page, baseURL }, testInfo) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        const writes = await mockMetricHeightProfileAsync(page, baseURL, errors);
        const { firstName, height, save } = await openMetricHeightProfileAsync(page);

        await firstName.fill(PROFILE_HEIGHT_FIRST_NAME);
        await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);
        expect(writes).toEqual([]);
        await firstName.press('Enter');
        const namePatch = { firstName: PROFILE_HEIGHT_FIRST_NAME };
        await expect.poll(() => writes).toEqual([namePatch]);
        await expect(save).toBeDisabled();
        await observeMetricHeightDraftAsync(height);
        await height.selectText();
        await height.pressSequentially('-');

        await expect(height).toHaveAttribute('data-profile-height-native-draft', PROFILE_HEIGHT_BAD_INPUT);
        if (await save.isEnabled()) {
            await save.click();
        }
        await expect(height).toHaveAttribute('aria-invalid', 'true');
        await testInfo.attach('native-height-draft-and-patches', {
            body: JSON.stringify({ draft: await height.getAttribute('data-profile-height-native-draft'), writes }),
            contentType: 'application/json',
        });
        expect(writes).toEqual([namePatch]);

        await height.fill(String(PROFILE_HEIGHT_CORRECTED_CM));
        await expect(height).not.toHaveAttribute('aria-invalid', 'true');
        await save.click();
        await expect(save).toBeHidden();
        expect(writes).toEqual([namePatch, expect.objectContaining({ heightCm: PROFILE_HEIGHT_CORRECTED_CM })]);
        for (const key of ['firstName', 'lastName', 'gender', 'birthDate']) {
            expect(writes.at(-1)).not.toHaveProperty(key);
        }
        await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);

        await page.reload();
        await openProfileFieldsAsync(page);
        await expect(height).toHaveValue(String(PROFILE_HEIGHT_CORRECTED_CM));
        await expect(firstName).toHaveValue(PROFILE_HEIGHT_FIRST_NAME);
        expect(errors).toEqual([]);
    });
});

const PROFILE_HEIGHT_ORIGINAL_CM = 170;
const PROFILE_HEIGHT_CORRECTED_CM = 180;
const PROFILE_HEIGHT_FIRST_NAME = 'Height draft';
const PROFILE_HEIGHT_BAD_INPUT = JSON.stringify({ value: '', badInput: true, trusted: true });

type MetricHeightPatch = Pick<UserHttpResponse, 'heightCm' | 'firstName'>;
type MetricHeightProfile = { firstName: Locator; height: Locator; save: Locator };
async function mockMetricHeightProfileAsync(page: Page, baseURL: string | undefined, errors: string[]): Promise<MetricHeightPatch[]> {
    if (baseURL === undefined) {
        throw new Error('Missing loopback profile origin');
    }
    const localOrigin = new URL(baseURL).origin;
    await page.route('**/*', async route => {
        if (new URL(route.request().url()).origin === localOrigin) {
            await route.continue();
        } else {
            await route.abort('blockedbyclient');
        }
    });
    page.on('console', message => {
        if (message.type() === 'error' && message.text().startsWith('ERROR ')) {
            errors.push(message.text());
        }
    });
    await authenticateUserAsync(page);
    let user: UserHttpResponse = { ...createUser(), language: 'en', heightCm: PROFILE_HEIGHT_ORIGINAL_CM };
    await mockAuthenticatedClientApiAsync(page, () => user);
    await page.route('**/api/v1/logs', async route => {
        await route.fulfill({ status: HTTP_NO_CONTENT_STATUS });
    });
    const writes: MetricHeightPatch[] = [];
    await page.route('**/api/v1/users/info', async route => {
        const request = route.request();
        if (request.method() === 'PATCH') {
            const patch = request.postDataJSON() as MetricHeightPatch;
            writes.push(patch);
            user = { ...user, ...patch };
        }
        await route.fulfill(jsonFixture(fixtureContract, request.method(), request.url(), user));
    });
    await page.route('**/api/v1/users/overview', async route => {
        await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), { ...createUserOverview(), user }));
    });
    return writes;
}

async function openProfileFieldsAsync(page: Page): Promise<void> {
    await page.locator('details[data-profile-settings="personal"] > summary').click();
    await page.locator('[data-profile-edit] button').click();
}

async function openMetricHeightProfileAsync(page: Page): Promise<MetricHeightProfile> {
    await page.goto('/profile');
    const firstName = page.locator('[data-user-field="firstName"] input');
    const height = page.locator('[data-user-field="height"] input');
    const save = page.locator('[data-profile-save] button');
    await expect(page.getByRole('heading', { name: 'Profile', exact: true, level: 1 })).toBeVisible();
    await openProfileFieldsAsync(page);
    await expect(height).toHaveValue(String(PROFILE_HEIGHT_ORIGINAL_CM));
    return { firstName, height, save };
}

async function observeMetricHeightDraftAsync(height: Locator): Promise<void> {
    await height.evaluate((input: HTMLInputElement) => {
        input.addEventListener(
            'input',
            event => {
                input.dataset['profileHeightNativeDraft'] = JSON.stringify({
                    value: input.value,
                    badInput: input.validity.badInput,
                    trusted: event.isTrusted,
                });
            },
            { capture: true, once: true },
        );
    });
}

for (const uiStyle of ['modern', 'classic'] as const) {
    test(`keeps ${uiStyle} privacy settings aligned when a consent opens`, async ({ page }) => {
        const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
        session.authenticated = true;
        const assistantReads: string[] = [];
        page.on('request', request => {
            const path = new URL(request.url()).pathname;
            if (request.method() === 'GET' && path.startsWith('/api/v1/nutrition-assistant')) {
                assistantReads.push(path);
            }
        });
        await page.route('**/api/v1/features', async route => {
            await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), { enabledFeatures: ['nutrition-assistant'] }));
        });
        await page.route('**/api/v1/nutrition-assistant/availability', async route => {
            await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), { enabled: true, consentAccepted: true }));
        });
        await page.route('**/api/v1/cycles/privacy', async route => {
            await route.fulfill(
                jsonFixture(fixtureContract, 'GET', route.request().url(), {
                    id: fixtureUuid('privacy-cycle'),
                    nutritionInsightsConsentGranted: true,
                    fertilitySignalsConsentGranted: false,
                }),
            );
        });
        await page.goto('/privacy-settings');
        const settings = page.locator('.privacy-settings');
        const weekly = settings.locator('[data-consent="weekly"]');
        const assistant = settings.locator('[data-consent="assistant"]');
        await expect(assistant).toBeVisible();
        await expect(assistant).toHaveRole('link');
        await expect(assistant).toHaveAttribute('href', '/nutrition-assistant?section=settings');
        await expect(settings.locator('[data-consent="cycle"] summary')).toBeVisible();
        await expect(weekly.locator('summary img')).toHaveAttribute('src', /weekly-analysis\.svg$/);
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        await page.evaluate(async () => document.fonts.ready.then(() => {}));

        for (const size of [{ width: 360, height: 800 }, { width: PROFILE_DESKTOP_MIN_WIDTH, height: 900 }, ...PROFILE_VIEWPORTS]) {
            await page.setViewportSize(size);
            const desktop = size.width >= PROFILE_DESKTOP_MIN_WIDTH;
            await expect(page.locator('.fd-root__viewport')).toHaveCSS('scrollbar-gutter', desktop ? 'stable' : 'auto');
            const banner = settings.locator('.privacy-settings__banner');
            await expect(banner).toHaveCSS('height', size.width > PROFILE_DESKTOP_MIN_WIDTH ? '128px' : '108px');
            const titles = settings.locator('summary strong, [data-consent="assistant"] strong, .archive h3');
            await expect(titles).toHaveCount(PRIVACY_CONSENT_AND_DATA_TITLES);
            const offsets = await titles.evaluateAll(elements => elements.map(element => Math.round(element.getBoundingClientRect().left)));
            expect(new Set(offsets).size).toBe(1);
            expect(await assistant.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
            const closed = await banner.boundingBox();
            await weekly.locator('summary').click();
            await expect(weekly.locator('.consent__detail')).toBeVisible();
            const opened = await banner.boundingBox();
            expect(opened?.x).toBe(closed?.x);
            expect(opened?.width).toBe(closed?.width);
            await expectNoHorizontalOverflowAsync(page);
            await weekly.locator('summary').click();
            await expect(weekly.locator('.consent__detail')).toBeHidden();
        }
        expect(assistantReads).toEqual(['/api/v1/nutrition-assistant/availability']);
    });

    test(`keeps ${uiStyle} profile settings aligned when a section opens`, async ({ page }) => {
        const user = { ...createUser(), uiStyle };
        const session = await installClientAuthApiAsync(page, user);
        session.authenticated = true;
        await page.route('**/api/v1/users/overview', async route => {
            await route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), { ...createUserOverview(), user }));
        });
        await page.goto('/profile');
        const viewport = page.locator('.fd-root__viewport');
        const appearance = page.locator('[data-profile-settings="appearance"]');
        const summary = appearance.locator('summary');
        await expect(summary).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        await page.evaluate(async () => document.fonts.ready.then(() => {}));

        for (const size of PROFILE_VIEWPORTS) {
            await page.setViewportSize(size);
            await expect(viewport).toHaveCSS('scrollbar-gutter', size.width >= PROFILE_DESKTOP_MIN_WIDTH ? 'stable' : 'auto');
            const closed = await summary.boundingBox();
            await summary.click();
            const check = appearance.locator('[aria-pressed="true"] fd-ui-icon').first();
            await expect(check).toBeVisible();
            await expect.poll(async () => viewport.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
            const opened = await summary.boundingBox();
            expect(opened?.x).toBe(closed?.x);
            expect(opened?.width).toBe(closed?.width);
            expect(opened?.height).toBe(closed?.height);
            await expectNoHorizontalOverflowAsync(page);
            await summary.click();
            await expect(check).toBeHidden();
        }
    });
}

test('keeps the focus ring visible on both sides of animated profile fields', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.goto('/profile');

    const personal = page.locator('details[data-profile-settings="personal"]');
    await personal.locator('summary').click();
    const firstName = personal.locator('[data-user-field="firstName"] input');
    await firstName.click();
    await expect(firstName).toBeFocused();
    await expect(personal.locator('.fd-ui-input__control-wrap:focus-within')).not.toHaveCSS('box-shadow', 'none');
    expect(await personal.evaluate(element => getComputedStyle(element, '::details-content').overflowX)).toBe('visible');
    await expectNoHorizontalOverflowAsync(page);
});

test('keeps profile controls and time zone search in place while loading and filtering cities', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.goto('/profile');
    const locale = page.locator('[data-profile-settings="locale"]');
    await locale.locator('summary').click();
    const trigger = locale.locator('.zone-picker__trigger');
    await trigger.scrollIntoViewIfNeeded();
    const anchor = await trigger.boundingBox();
    await trigger.click();
    const panel = page.getByRole('dialog', { name: 'City and time zone' });
    const search = panel.getByRole('textbox');
    await expect(search).toBeFocused();
    await expect(locale.locator('fd-locale-choices')).toBeVisible();
    const rows = panel.locator('[data-zone-id]');
    const originalCount = await rows.count();
    expect(originalCount).toBeGreaterThan(0);
    const before = await search.boundingBox();
    await panel.locator('.zone-picker__list').evaluate(el => (el.scrollTop = el.scrollHeight));
    await expect.poll(async () => rows.count()).toBeGreaterThan(originalCount);
    await search.fill('Moscow');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('UTC+3');
    expect(await search.boundingBox()).toEqual(before);
    expect(await trigger.boundingBox()).toEqual(anchor);
    await page.setViewportSize({ width: 390, height: 640 });
    const resizedAnchor = await trigger.boundingBox();
    await expect.poll(async () => panel.evaluate(el => el.getBoundingClientRect().width)).toBe(resizedAnchor?.width);
    const panelTop = await panel.evaluate(el => el.getBoundingClientRect().top);
    const scrollDelta = await page.locator('.fd-root__viewport').evaluate(el => {
        const previous = el.scrollTop;
        el.scrollTop -= 24;
        return previous - el.scrollTop;
    });
    expect(scrollDelta).toBeGreaterThan(0);
    await expect.poll(async () => panel.evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(panelTop + scrollDelta, 0);
    await search.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await expectNoHorizontalOverflowAsync(page);
});

test('crops a profile photo and automatically saves both the upload and removal', async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const runtimeErrors: string[] = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error' && message.text().startsWith('ERROR ')) {
            runtimeErrors.push(message.text());
        }
    });
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.route('**/api/v1/logs', async route => {
        if (route.request().method() === 'POST') {
            await route.fulfill({ status: HTTP_NO_CONTENT_STATUS });
            return;
        }
        await route.fallback();
    });
    const { imageUrl, uploads, profileUpdates, uploadRequests } = await mockProfileAvatarUploadAsync(page, baseURL);

    await page.goto('/profile');
    const avatar = page.getByRole('button', { name: 'Change profile photo' });
    const unsaved = page.locator('fd-unsaved-changes-bar');
    await expect(avatar).toBeVisible();
    await expect(avatar).not.toHaveAttribute('aria-haspopup', 'menu');
    const avatarPath = testInfo.outputPath('avatar.png');
    await saveTestAvatarAsync(page, avatarPath);
    await chooseTestAvatarAsync(page, avatar, avatarPath);

    const cropper = page.getByRole('dialog', { name: 'Crop image' });
    const apply = cropper.getByRole('button', { name: 'Apply' });
    await expect(apply).toBeEnabled();
    const input = page.locator('fd-user-manage-comparison-widgets fd-image-upload-field input[type="file"]');
    await expect(input).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(cropper).toBeHidden();
    await expect(unsaved).toBeHidden();
    expect(uploadRequests.presigns).toBe(0);
    expect(uploads).toHaveLength(0);
    expect(profileUpdates).toHaveLength(0);

    await chooseTestAvatarAsync(page, avatar, avatarPath);
    await expect(apply).toBeEnabled();
    await expect(input).toHaveValue('');
    await dragAvatarCropAsync(page, cropper.getByRole('group', { name: 'Crop image' }));
    await expectAvatarCropSurvivesResizeAsync(page, cropper);
    await expect(apply).toBeEnabled();
    expect(uploadRequests.presigns).toBe(0);
    expect(uploads).toHaveLength(0);

    await apply.click();
    await expect(cropper).toBeHidden();
    const renderedAvatar = avatar.locator('img');
    await expect(renderedAvatar).toHaveAttribute('src', imageUrl);
    expect(uploadRequests.presigns).toBe(1);
    expect(uploads).toHaveLength(1);
    await expectCroppedAvatarAsync(renderedAvatar, uploads[0]);

    await expect.poll(() => profileUpdates).toEqual([{ profileImage: imageUrl, profileImageAssetId: UPLOADED_PROFILE_PHOTO_ID }]);
    await expect(unsaved).toBeHidden();
    await expect(avatar).toBeEnabled();
    await page.reload();
    await expect(avatar.locator('img')).toHaveAttribute('src', imageUrl);
    await avatar.click();
    await page.getByRole('menuitem', { name: 'Remove' }).click();
    await expect.poll(() => profileUpdates.at(1)).toEqual({ profileImage: null, profileImageAssetId: null });
    await expect(renderedAvatar).toHaveCount(0);
    await expect(avatar).toBeEnabled();
    await expect(unsaved).toBeHidden();
    await page.reload();
    await expect(avatar).toBeVisible();
    await expect(renderedAvatar).toHaveCount(0);
    await expect(avatar).not.toHaveAttribute('aria-haspopup', 'menu');
    expect(profileUpdates).toHaveLength(2);
    expect(runtimeErrors).toEqual([]);
});

test('rejects a GIF profile photo with one toast and accepts a PNG retry on mobile', async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    const { imageUrl, uploads, profileUpdates, uploadRequests } = await mockProfileAvatarUploadAsync(page, baseURL);
    await page.goto('/profile');

    const cover = page.locator('fd-profile-cover');
    const avatar = cover.getByRole('button', { name: 'Change profile photo' });
    const input = cover.locator('input[type="file"]');
    await expect(avatar).toBeEnabled();
    await expect(input).toHaveAttribute('accept', 'image/png,image/jpeg,image/webp');
    await page.evaluate(async () => document.fonts.ready.then(() => {}));
    const readHeightAsync = async (): Promise<number> => cover.evaluate(element => element.getBoundingClientRect().height);
    const height = await readHeightAsync();
    const choosePhoto = page.waitForEvent('filechooser');
    await avatar.click();
    const chooser = await choosePhoto;
    await chooser.setFiles({
        name: 'avatar.gif',
        mimeType: 'image/gif',
        buffer: Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'),
    });

    const toast = page.locator('fd-ui-toast-item');
    await expect(toast).toHaveCount(1);
    await expect(toast).toContainText(/PNG.+JPEG.+WebP/u);
    await expect(cover.locator('.image-upload-field__error, [role="alert"]')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Crop image' })).toBeHidden();
    await expect(input).toHaveValue('');
    expect(await readHeightAsync()).toBe(height);
    expect(uploadRequests.presigns).toBe(0);
    expect(uploads).toHaveLength(0);
    expect(profileUpdates).toHaveLength(0);

    const path = testInfo.outputPath('retry.png');
    await saveTestAvatarAsync(page, path);
    await chooseTestAvatarAsync(page, avatar, path);
    await page.getByRole('dialog', { name: 'Crop image' }).getByRole('button', { name: 'Apply' }).click();
    await expect(avatar.locator('img')).toHaveAttribute('src', imageUrl);
    await expect.poll(() => profileUpdates).toEqual([{ profileImage: imageUrl, profileImageAssetId: UPLOADED_PROFILE_PHOTO_ID }]);
    expect(uploadRequests.presigns).toBe(1);
    expect(uploads).toHaveLength(1);
});

test('replaces a profile photo on the first click while saving a name separately on blur', async ({ page, baseURL }, testInfo) => {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    const { imageUrl, profileUpdates } = await mockProfileAvatarUploadAsync(page, baseURL, { ...createUser(), ...SAVED_PROFILE_PHOTO });
    await page.goto('/profile');
    const avatar = page.getByRole('button', { name: 'Change profile photo' });
    await expect(avatar.locator('img')).toHaveAttribute('src', SAVED_PROFILE_PHOTO.profileImage);
    const avatarPath = testInfo.outputPath('replacement.png');
    await saveTestAvatarAsync(page, avatarPath);
    const name = page.locator('[data-user-field="firstName"] input');
    await page.locator('details[data-profile-settings="personal"] > summary').click();
    await name.fill('Draft');
    const unsaved = page.locator('fd-unsaved-changes-bar');
    await expect(unsaved).toHaveCount(0);
    await expect(name).toBeFocused();
    expect(profileUpdates).toEqual([]);
    await avatar.click();
    const namePatch = { firstName: 'Draft' };
    await expect.poll(() => profileUpdates).toEqual([namePatch]);
    await chooseTestAvatarAsync(page, page.getByRole('menuitem', { name: 'Replace' }), avatarPath);
    await page.getByRole('dialog', { name: 'Crop image' }).getByRole('button', { name: 'Apply' }).click();
    await expect
        .poll(() => profileUpdates)
        .toEqual([namePatch, { profileImage: imageUrl, profileImageAssetId: UPLOADED_PROFILE_PHOTO_ID }]);
    await expect(avatar.locator('img')).toHaveAttribute('src', imageUrl);
    await expect(avatar).toBeEnabled();
    await expect(name).toHaveValue('Draft');
    await expect(unsaved).toHaveCount(0);
});

async function mockProfileAvatarUploadAsync(
    page: Page,
    baseURL: string | undefined,
    initialUser = createUser(),
): Promise<{
    imageUrl: string;
    uploads: Buffer[];
    profileUpdates: unknown[];
    uploadRequests: { presigns: number };
}> {
    const assetId = UPLOADED_PROFILE_PHOTO_ID;
    const imagePath = '/test-assets/profile-avatar.png';
    const imageUrl = new URL(imagePath, baseURL).href;
    const uploadPath = '/test-upload/profile-avatar';
    const uploads: Buffer[] = [];
    const profileUpdates: unknown[] = [];
    const uploadRequests = { presigns: 0 };
    let user = initialUser;
    await mockSessionProfileAsync(page, () => user);

    await page.route('**/api/v1/users/info', async route => {
        if (route.request().method() === 'PATCH') {
            const update: unknown = route.request().postDataJSON();
            profileUpdates.push(update);
            if (typeof update !== 'object' || update === null) {
                throw new Error('Expected a profile update');
            }
            if ('profileImageAssetId' in update) {
                user =
                    update.profileImageAssetId === null
                        ? { ...user, profileImage: null, profileImageAssetId: null }
                        : { ...user, profileImage: imageUrl, profileImageAssetId: assetId };
            } else if ('firstName' in update && typeof update.firstName === 'string') {
                user = { ...user, firstName: update.firstName };
            } else {
                throw new Error('Expected a profile photo or name update');
            }
        }
        await route.fulfill(jsonResponse(user));
    });
    await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
    await page.route('**/api/v1/images/upload-url', async route => {
        uploadRequests.presigns += 1;
        await route.fulfill(
            jsonResponse({
                assetId,
                uploadUrl: new URL(uploadPath, page.url()).href,
                fileUrl: imageUrl,
                expiresAtUtc: '2099-01-01T00:00:00Z',
            }),
        );
    });
    await page.route(`**${uploadPath}`, async route => {
        expect(route.request().method()).toBe('PUT');
        const body = route.request().postDataBuffer();
        if (body === null) {
            throw new Error('The avatar upload was empty');
        }
        uploads.push(body);
        await route.fulfill({ status: 200, body: '' });
    });
    await page.route(`**${imagePath}`, async route => route.fulfill({ contentType: 'image/png', body: uploads[0] }));
    await page.route(`**/api/v1/images/${assetId}/confirm`, async route => route.fulfill(jsonResponse({ assetId, fileUrl: imageUrl })));
    return { imageUrl, uploads, profileUpdates, uploadRequests };
}

async function saveTestAvatarAsync(page: Page, filePath: string): Promise<void> {
    const avatarDownload = page.waitForEvent('download');
    await page.evaluate(() => {
        const imageHeight = 400;
        const canvas = document.createElement('canvas');
        canvas.width = imageHeight * 2;
        canvas.height = imageHeight;
        const context = canvas.getContext('2d');
        if (context === null) {
            throw new Error('Canvas is unavailable');
        }
        context.fillStyle = '#e11d48';
        context.fillRect(0, 0, imageHeight, imageHeight);
        context.fillStyle = '#2563eb';
        context.fillRect(imageHeight, 0, imageHeight, imageHeight);
        const link = document.createElement('a');
        link.download = 'avatar.png';
        link.href = canvas.toDataURL('image/png');
        link.click();
    });
    const download = await avatarDownload;
    await download.saveAs(filePath);
}

async function chooseTestAvatarAsync(page: Page, trigger: Locator, filePath: string): Promise<void> {
    const choosePhoto = page.waitForEvent('filechooser');
    await trigger.click();
    const chooser = await choosePhoto;
    await chooser.setFiles(filePath);
}

async function dragAvatarCropAsync(page: Page, selection: Locator): Promise<void> {
    const before = await selection.boundingBox();
    if (before === null) {
        throw new Error('The crop selection is not displayed');
    }
    const x = before.x + before.width / 2;
    const y = before.y + before.height / 2;
    const dragDistance = 30;
    const minimumShift = 10;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dragDistance, y, { steps: 5 });
    await page.mouse.up();
    await expect
        .poll(async () => {
            const moved = await selection.boundingBox();
            return moved?.x ?? 0;
        })
        .toBeGreaterThan(before.x + minimumShift);
}

type AvatarCropGeometry = {
    surfaceWidth: number;
    displayedWidth: number;
    displayedHeight: number;
    source: { x: number; y: number; width: number; height: number };
};

async function expectAvatarCropSurvivesResizeAsync(page: Page, cropper: Locator): Promise<void> {
    const before = await readAvatarCropGeometryAsync(cropper);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
        .poll(async () => {
            const current = await readAvatarCropGeometryAsync(cropper);
            return current.surfaceWidth;
        })
        .toBeLessThan(before.surfaceWidth);

    const pixelTolerance = 2;
    await expect
        .poll(
            async () => {
                const after = await readAvatarCropGeometryAsync(cropper);
                return cropResizeErrorInPixels(before, after);
            },
            { message: 'The resized crop should preserve the selected area of the photograph' },
        )
        .toBeLessThanOrEqual(pixelTolerance);
}

async function readAvatarCropGeometryAsync(cropper: Locator): Promise<AvatarCropGeometry> {
    return cropper.evaluate(dialog => {
        const image = dialog.querySelector('.image-upload-field__cropper-image');
        const selection = dialog.querySelector('.image-upload-field__crop-selection');
        if (!(image instanceof HTMLImageElement) || !(selection instanceof HTMLElement)) {
            throw new Error('The crop photograph and selection must be visible');
        }

        const imageBox = image.getBoundingClientRect();
        const selectionBox = selection.getBoundingClientRect();
        const scale = Math.min(imageBox.width / image.naturalWidth, imageBox.height / image.naturalHeight);
        const displayedWidth = image.naturalWidth * scale;
        const displayedHeight = image.naturalHeight * scale;
        const imageLeft = imageBox.x + (imageBox.width - displayedWidth) / 2;
        const imageTop = imageBox.y + (imageBox.height - displayedHeight) / 2;
        return {
            surfaceWidth: imageBox.width,
            displayedWidth,
            displayedHeight,
            source: {
                x: (selectionBox.x - imageLeft) / displayedWidth,
                y: (selectionBox.y - imageTop) / displayedHeight,
                width: selectionBox.width / displayedWidth,
                height: selectionBox.height / displayedHeight,
            },
        };
    });
}

function cropResizeErrorInPixels(before: AvatarCropGeometry, after: AvatarCropGeometry): number {
    const { x, y, width, height } = after.source;
    return Math.max(
        Math.abs(x - before.source.x) * after.displayedWidth,
        Math.abs(y - before.source.y) * after.displayedHeight,
        Math.abs(width - before.source.width) * after.displayedWidth,
        Math.abs(height - before.source.height) * after.displayedHeight,
        -x * after.displayedWidth,
        -y * after.displayedHeight,
        (x + width - 1) * after.displayedWidth,
        (y + height - 1) * after.displayedHeight,
    );
}

async function expectCroppedAvatarAsync(renderedAvatar: Locator, upload: Buffer): Promise<void> {
    // PNG's IHDR chunk stores width and height as big-endian values.
    const header = { chunkType: 12, width: 16, height: 20 };
    const cropSize = 512;
    expect(upload.subarray(header.chunkType, header.width).toString('ascii')).toBe('IHDR');
    expect([upload.readUInt32BE(header.width), upload.readUInt32BE(header.height)]).toEqual([cropSize, cropSize]);
    const colorNearCenter = await renderedAvatar.evaluate(async (image: HTMLImageElement) => {
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d');
        if (context === null) {
            throw new Error('Canvas is unavailable');
        }
        context.drawImage(image, 0, 0);
        const offsetFromCenter = 8;
        const [red, green, blue, alpha] = context.getImageData(canvas.width / 2 - offsetFromCenter, canvas.height / 2, 1, 1).data;
        return { red, green, blue, alpha };
    });
    // Dragging right brings the blue half past the center of the uploaded crop.
    expect(colorNearCenter).toEqual({ red: 37, green: 99, blue: 235, alpha: 255 });
}

test('Telegram disconnection requires confirmation and keeps the profile open', async ({ page }) => {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.addInitScript(() => {
        localStorage.setItem('fd_language', 'ru');
    });
    const originalSession = '00000000-0000-4000-8000-000000000002';
    const replacementSession = '00000000-0000-4000-8000-000000000003';
    const user = { ...createUser(), language: 'ru', hasPassword: true, hasGoogleIdentity: false, hasTelegramIdentity: true };
    let current = user;
    let sessionId = originalSession;
    let attempts = 0;
    await page.route('**/api/v1/auth/session', async route => route.fulfill(jsonResponse({ sessionId, roles: ['User'], user: current })));
    await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(current)));
    await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user: current })));
    await page.route('**/api/v1/auth/telegram/disconnect/confirm', async route => {
        const payload = route.request().postDataJSON() as { password?: string };
        attempts++;
        if (attempts === 1) {
            expect(payload.password).toBe('incorrect-fixture-password');
            await route.fulfill({ ...jsonResponse({ error: 'Authentication.InvalidCredentials' }), status: 401 });
            return;
        }
        expect(payload.password).toBe('fixture-password');
        current = { ...user, hasTelegramIdentity: false };
        sessionId = replacementSession;
        await route.fulfill(jsonResponse({ sessionId, roles: ['User'], user: current }));
    });

    await page.goto('/profile');
    await page.locator('details[data-profile-settings="security"] > summary').click();
    const telegram = page.locator('fd-ui-card fd-user-manage-security-card fd-user-manage-telegram-connection');
    const disconnect = telegram.getByRole('button', { name: 'Отключить Telegram' });
    const dialog = page.getByRole('dialog', { name: 'Отключить Telegram' });
    await disconnect.click();
    await dialog.getByRole('button', { name: 'Отмена' }).click();
    await expect(dialog).toBeHidden();
    await expect(disconnect).toBeVisible();
    expect(attempts).toBe(0);

    await disconnect.click();
    const password = dialog.getByLabel('Текущий пароль');
    const submit = dialog.getByRole('button', { name: 'Отключить Telegram' });
    await expect(submit).toBeDisabled();
    await password.fill('incorrect-fixture-password');
    await submit.click();
    await expect(dialog.getByRole('alert')).toContainText('Не удалось подтвердить личность');
    await expect(page).toHaveURL(/\/profile$/u);

    await password.fill('fixture-password');
    await submit.click();
    await expect(dialog).toBeHidden();
    await expect(telegram.getByRole('button', { name: 'Подключить Telegram', exact: true })).toBeVisible();
    await expect(telegram).toContainText('Дневник в боте');
    await expect(page.getByText('Telegram отключён. Вы остались в профиле.')).toBeVisible();
    await expect(page).toHaveURL(/\/profile$/u);
    expect(attempts).toBe(2);
});

async function expectDashboardPageActionAsync(action: Locator): Promise<void> {
    await expect(action.locator('fd-ui-icon')).toHaveCount(1);
    await expect(action.locator('fd-ui-icon[name="chevron_right"]:last-child')).toBeVisible();
}

async function expectCompactDashboardActionsAsync(page: Page): Promise<void> {
    for (const name of ['Настроить цикл', 'Заполнить профиль', 'Добавить замер · Динамика веса', 'Добавить замер · Динамика талии']) {
        const action = page.getByRole('button', { name });
        await expect(action).toBeVisible();
        await expect(action).toHaveCSS('height', '44px');
        await expect(action.locator('.fd-ui-button__content')).toHaveCSS('height', '36px');
    }
    for (const action of [
        page.getByRole('button', { name: 'Настроить цикл' }),
        page.getByRole('button', { name: 'Заполнить профиль' }),
        page.getByRole('link', { name: 'История · Динамика веса' }),
        page.getByRole('link', { name: 'История · Динамика талии' }),
    ]) {
        await expectDashboardPageActionAsync(action);
    }
    for (const [kind, asset] of [
        ['weight', /scale\.svg/u],
        ['length', /tape\.svg/u],
    ] as const) {
        const card = page.locator(`.weight-trend-card[data-measurement-kind="${kind}"]`);
        await expect(card.locator('.weight-trend-card__action fd-ui-icon[name="chevron_right"]')).toHaveCount(0);
        await expect(card.locator('.weight-trend-card__footer')).toHaveCSS('border-top-width', '0px');
        await expect(card.locator('.weight-trend-card__illustration')).toHaveCSS('background-image', asset);
    }
}

test.describe('dashboard regression measurement charts', () => {
    test.use({ timezoneId: 'UTC' });
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });
    test('compact Russian cards mark page links, keep measurements inline and retain cycle navigation', async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 900 });
        await page.addInitScript(() => {
            localStorage.setItem('fd_language', 'ru');
        });
        const user = { ...createUser(), language: 'ru' };
        await page.route('**/api/v1/auth/session', async route =>
            route.fulfill(
                jsonResponse({
                    sessionId: '00000000-0000-4000-8000-000000000002',
                    roles: ['User'],
                    user,
                }),
            ),
        );
        await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
        await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
        const snapshot = createDashboardRegressionSnapshot();
        snapshot['tdeeInsight'] = null;
        snapshot['weight'] = { latest: null, previous: null, desiredWeightKg: null };
        snapshot['waist'] = { latest: null, previous: null, desiredWaistCm: null };
        snapshot['weightTrend'] = [];
        snapshot['waistTrend'] = [];
        snapshot['advice'] = {
            id: 'advice-1',
            locale: 'ru',
            value: 'Держите овощи под рукой для быстрых перекусов.',
            tag: 'busy-days',
            weight: 1,
        };
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
        await page.goto('/dashboard');
        const cycle = page.locator('fd-cycle-summary-card');
        await cycle.scrollIntoViewIfNeeded();
        await expect(cycle.locator('fd-notice-banner')).toHaveCount(0);
        await expect(cycle.locator('.cycle-summary-card__illustration')).toHaveCSS('background-image', /privacy\/cycle-calendar\.svg/u);
        await expectCompactDashboardActionsAsync(page);
        const advice = page.locator('fd-daily-advice-card');
        await advice.scrollIntoViewIfNeeded();
        await expect(advice.getByRole('heading', { name: 'Совет дня' })).toBeVisible();
        const category = advice.getByText('Питание в загруженные дни', { exact: true });
        await expect(category).toBeVisible();
        const inset = await advice.locator('.daily-advice-card').evaluate(card => getComputedStyle(card).paddingBottom);
        const footer = advice.locator('.daily-advice-card__category');
        await expect(footer).toHaveCSS('margin-top', inset);
        await expect(footer).toHaveCSS('padding-top', inset);
        const body = await dashboardBoundsAsync(advice.getByText('Держите овощи', { exact: false }));
        const label = await dashboardBoundsAsync(category);
        const frame = await dashboardBoundsAsync(advice);
        expect(label.y).toBeGreaterThanOrEqual(body.y + body.height);
        expect(label.x + label.width).toBeLessThanOrEqual(frame.x + frame.width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: '../.artifacts/card-review-20261029/dashboard-empty-ru-mobile.png', fullPage: true });
        await page.locator('.dashboard__column--aside').screenshot({ path: '../.artifacts/card-review-20261029/cards-ru-mobile.png' });
        expect(errors).toEqual([]);
        await cycle.getByRole('button', { name: 'Настроить цикл' }).click();
        await expect(page).toHaveURL(/\/cycle-tracking$/u);
    });
});

type DashboardMeasurement = 'weight' | 'waist';

async function expectMeasurementWindowAsync(block: Locator): Promise<void> {
    const dates = block.locator('.measurement-chart__dates > span');
    await expect(dates.first()).toHaveText('Mar 21');
    await expect(dates.last()).toHaveText('Apr 19');
    await expect(dates.nth(1)).toBeVisible();
    expect(await dates.evaluateAll(labels => labels.every(label => label.scrollWidth <= label.clientWidth))).toBe(true);
    await expect(block.locator('.weight-trend-card__period')).toContainText('30 days');
}

async function expectMeasurementDetailsAsync(block: Locator, kind: DashboardMeasurement): Promise<void> {
    const trend = block.locator('fd-measurement-chart');
    const slider = trend.getByRole('slider');
    const tooltip = trend.locator('.measurement-chart__tooltip');
    await slider.focus();
    await slider.press('ArrowLeft');
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(/Apr(?:il)? 18/u);
    await expect(tooltip).toContainText(kind === 'weight' ? '78.7 kg' : '81.5 cm');
    await slider.press('Escape');
    await expect(tooltip).toBeHidden();
    await trend.locator('.measurement-chart__plot').click({ position: { x: 1, y: 1 } });
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toContainText(/Apr(?:il)? 17/u);
}

const MEASUREMENT_DATE = '2026-04-19T00:00:00.000Z';
const DASHBOARD_MEASUREMENTS = {
    weight: { field: 'weightKg', average: 'averageWeightKg', goal: 'desiredWeightKg', initial: 78.7, adjusted: 78.2 },
    waist: { field: 'circumferenceCm', average: 'averageCircumferenceCm', goal: 'desiredWaistCm', initial: 81.5, adjusted: 81.1 },
};

const PHONE_MEASUREMENT_HEIGHTS = {
    modern: { empty: 186, populated: 254 },
    classic: { empty: 196, populated: 264 },
};
// 248px overview, 3px heading inset, 12px bottom padding and two 1px borders.
const DESKTOP_MEASUREMENT_HEIGHT = 265;

async function expectMeasurementLayoutAsync(card: Locator, mobile: boolean, height: number): Promise<void> {
    const action = card.locator('.weight-trend-card__action button');
    await expect(action).toBeEnabled();
    if (mobile) {
        await expectCompactCardActionAsync(action);
    }
    const overview = await dashboardPanelBoundsAsync(card);
    expect(Math.abs(overview.height - height)).toBeLessThanOrEqual(1);
    await action.click();
    const editor = card.locator('fd-measurement-panel');
    await expect(editor.locator('.measurement-entry input')).toBeVisible();
    const opened = await dashboardPanelBoundsAsync(card);
    expect(opened.height).toBeCloseTo(overview.height, 0);
    expect(Math.abs(opened.headingTop - overview.headingTop)).toBeLessThanOrEqual(1);
    const overflow = await editor.evaluate(el => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight));
    expect(overflow).toBeLessThanOrEqual(1);
    if (mobile) {
        await expectCompactCardActionAsync(editor.locator('button[type="submit"]'));
    }
    await editor.locator('.measurement-panel__close button').click();
    await expect(action).toBeFocused();
    const closed = await dashboardPanelBoundsAsync(card);
    expect(closed.height).toBeCloseTo(overview.height, 0);
    expect(closed.headingTop).toBeCloseTo(overview.headingTop, 0);
}

for (const width of [DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard measurement layout at ${width}px`, () => {
        const mobile = width < DASHBOARD_DESKTOP_START;
        test.use({ timezoneId: 'UTC', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 900 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            for (const state of ['empty', 'populated'] as const) {
                test(`keeps ${uiStyle} ${state} weight and waist cards stable during entry`, async ({ page }) => {
                    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
                    const user = { ...createUser(), uiStyle };
                    const session = await installClientAuthApiAsync(page, user);
                    session.authenticated = true;
                    const snapshot = createDashboardRegressionSnapshot();
                    for (const kind of ['weight', 'waist'] as const) {
                        const metric = DASHBOARD_MEASUREMENTS[kind];
                        if (state === 'empty') {
                            snapshot[kind] = { latest: null, previous: null, [metric.goal]: null };
                            snapshot[`${kind}Trend`] = [];
                        } else {
                            const entry = {
                                id: fixtureUuid(`dashboard-${kind}`),
                                userId: user.id,
                                date: MEASUREMENT_DATE,
                                revision: '1',
                                [metric.field]: kind === 'weight' ? DASHBOARD_WEIGHT_END : DASHBOARD_WAIST_END,
                            };
                            await page.route(`**/api/v1/${kind}-entries**`, async route =>
                                route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), [entry])),
                            );
                        }
                    }
                    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
                    await page.goto('/dashboard');
                    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                    const height = mobile ? PHONE_MEASUREMENT_HEIGHTS[uiStyle][state] : DESKTOP_MEASUREMENT_HEIGHT;
                    for (const kind of ['weight', 'length']) {
                        const card = page.locator(`.weight-trend-card[data-measurement-kind="${kind}"]`);
                        await expect(
                            card.locator(state === 'empty' ? '.weight-trend-card__empty' : '.weight-trend-card__chart'),
                        ).toBeVisible();
                        await card.scrollIntoViewIfNeeded();
                        await page.evaluate(async () => {
                            await document.fonts.ready;
                        });
                        await expect(card).toHaveCSS('padding-left', mobile ? `${DASHBOARD_CARD_INSET[uiStyle]}px` : '12px');
                        await expectMeasurementLayoutAsync(card, mobile, height);
                    }
                });
            }
        }
    });
}

async function mockDashboardMeasurementsAsync(page: Page, kind: DashboardMeasurement, populated: boolean): Promise<unknown[]> {
    const snapshot = createDashboardRegressionSnapshot();
    const metric = DASHBOARD_MEASUREMENTS[kind];
    const writes: unknown[] = [];
    const id = fixtureUuid(`dashboard-${kind}`);
    const date = MEASUREMENT_DATE;
    const earlier = populated
        ? [
              { date: '2026-04-12T00:00:00.000Z', value: kind === 'weight' ? DASHBOARD_WEIGHT_START : DASHBOARD_WAIST_START },
              { date: '2026-04-18T00:00:00.000Z', value: kind === 'weight' ? DASHBOARD_WEIGHT_END : DASHBOARD_WAIST_END },
          ]
        : [];
    const baseline = earlier.map(day => ({ date: day.date, [metric.field]: day.value }));
    const [older, newest] = baseline;
    const trend = earlier.map(day => ({ startDate: day.date, endDate: day.date, [metric.average]: day.value }));
    const history = baseline
        .map(day => ({ ...day, userId: createUser().id, id: fixtureUuid(`${kind}-${day.date}`), revision: '1' }))
        .reverse();
    let entries: unknown[] = history;
    snapshot[kind] = { latest: newest ?? null, previous: older ?? null, [metric.goal]: null };
    snapshot[`${kind}Trend`] = trend;
    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
    await page.route(`**/api/v1/${kind}-entries**`, async route => {
        const request = route.request();
        const method = request.method();
        if (method === 'GET') {
            await route.fulfill(jsonFixture(fixtureContract, method, request.url(), entries));
            return;
        }
        const url = new URL(request.url());
        const body: unknown = request.postDataJSON();
        writes.push({ method, path: url.pathname, revision: url.searchParams.get('expectedRevision'), body });
        const creating = method === 'POST';
        const value = creating ? metric.initial : metric.adjusted;
        const latest = { date, [metric.field]: value };
        const entry = { ...latest, id, userId: createUser().id, revision: creating ? '11' : '12' };
        entries = [entry, ...history];
        snapshot[kind] = { latest, previous: newest ?? null, [metric.goal]: null };
        snapshot[`${kind}Trend`] = [...trend, { startDate: date, endDate: date, [metric.average]: value }];
        await route.fulfill(jsonFixture(fixtureContract, method, request.url(), entry, creating ? HTTP_CREATED_STATUS : undefined));
    });
    return writes;
}

async function expectMeasurementHeightAsync(block: Locator, height: number, state: string): Promise<void> {
    const bounds = await dashboardBoundsAsync(block.locator('.weight-trend-card'));
    expect(bounds.height, `Card height ${state}`).toBeCloseTo(height, 0);
}

async function expectMeasurementWriteAsync(block: Locator, value: number, height: number): Promise<void> {
    const input = block.locator('.measurement-entry input');
    await expect(input).toBeVisible();
    await input.fill(String(value));
    await expectMeasurementHeightAsync(block, height, 'while entering a measurement');
    await block.locator('.measurement-entry button[type="submit"]').click();
    await expect(block.locator('.weight-trend-card__value')).toHaveText(String(value));
    await expect(block.locator('.weight-trend-card__value')).toBeVisible();
}

async function expectStableMeasurementEditorAsync(page: Page, kind: DashboardMeasurement, populated: boolean): Promise<void> {
    await page.setViewportSize({ width: populated ? DASHBOARD_DESKTOP_WIDTH : MINIMUM_MOBILE_WIDTH, height: 900 });
    const writes = await mockDashboardMeasurementsAsync(page, kind, populated);
    const { field, initial, adjusted } = DASHBOARD_MEASUREMENTS[kind];
    await page.goto('/dashboard');
    const block = page.locator('fd-dashboard-trend-block:not(fd-page-skeleton *)').nth(kind === 'weight' ? 0 : 1);
    await block.scrollIntoViewIfNeeded();
    const addName = kind === 'weight' ? 'Add weight' : 'Add waist measurement';
    const add = block.getByRole('button', { name: populated ? addName : 'Add measurement' });
    await expect(add).toBeVisible();
    await expect(block.locator('fd-ui-line-chart')).toHaveCount(populated ? 1 : 0);
    if (!populated) {
        await expect(block.locator('.weight-trend-card__period')).toBeHidden();
        await expect(block.locator('.weight-trend-card__goal')).toBeHidden();
        await page.screenshot({ path: `../.artifacts/card-review-20261029/${kind}-empty-mobile.png`, fullPage: true });
    }
    await expectNoHorizontalOverflowAsync(page);
    const { height } = await dashboardBoundsAsync(block.locator('.weight-trend-card'));
    await add.focus();
    await add.press('Enter');
    await expect(block.locator('.measurement-entry input')).toBeVisible();
    await expectMeasurementHeightAsync(block, height, 'while adding');
    await block.locator('.measurement-entry input').fill('99999');
    await expect(block.locator('.measurement-entry [role="alert"]')).toBeVisible();
    await expectMeasurementHeightAsync(block, height, 'while showing a validation error');
    await block.locator('.measurement-panel__close button').click();
    await expect(add).toBeVisible();
    await expectMeasurementHeightAsync(block, height, 'after cancelling');
    expect(writes).toEqual([]);
    await add.click();
    await expectMeasurementWriteAsync(block, initial, height);
    await expect(block.locator('fd-ui-line-chart')).toHaveCount(populated ? 1 : 0);
    if (populated) {
        await expectMeasurementHeightAsync(block, height, 'after adding another measurement');
    } else {
        await expect(block.locator('.weight-trend-card__sparse')).toContainText('One entry in 30 days');
    }
    const edit = block.getByRole('button', { name: kind === 'weight' ? 'Edit weight' : 'Edit waist measurement' });
    await expect(edit).toBeVisible();
    const { height: recordedHeight } = await dashboardBoundsAsync(block.locator('.weight-trend-card'));
    await edit.click();
    await expect(block.locator('.measurement-entry input')).toHaveValue(String(initial));
    await expectMeasurementHeightAsync(block, recordedHeight, 'while editing');
    await expectNoHorizontalOverflowAsync(page);
    await expectMeasurementWriteAsync(block, adjusted, recordedHeight);
    await expectMeasurementHeightAsync(block, recordedHeight, 'after editing');
    await expect(page).toHaveURL(/\/dashboard$/u);
    const path = `/api/v1/${kind}-entries`;
    expect(writes).toEqual([
        { method: 'POST', path, revision: null, body: { date: MEASUREMENT_DATE, [field]: initial } },
        {
            method: 'PUT',
            path: `${path}/${fixtureUuid(`dashboard-${kind}`)}`,
            revision: '11',
            body: { date: MEASUREMENT_DATE, [field]: adjusted },
        },
    ]);
}

for (const kind of ['weight', 'waist'] as const) {
    test.describe(`dashboard regression measurement charts ${kind}`, () => {
        const historyUrl = `/${kind}-history?date=2026-04-19`;
        test.use({ timezoneId: 'UTC' });
        test.beforeEach(async ({ page }) => {
            await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
        });
        test(`${kind} chart aligns with metrics and opens its history with the keyboard`, async ({ page }) => {
            await page.setViewportSize({ width: 1440, height: 1000 });
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
            );
            await page.goto('/dashboard');
            const block = page.locator('fd-dashboard-trend-block:not(fd-page-skeleton *)').nth(kind === 'weight' ? 0 : 1);
            await block.scrollIntoViewIfNeeded();
            const chart = block.locator('.weight-trend-card__chart');
            await expect(chart).toBeVisible();
            const bounds = await dashboardBoundsAsync(chart);
            const metrics = await dashboardBoundsAsync(block.locator('.weight-trend-card__metrics'));
            expect(Math.abs(bounds.x - metrics.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(bounds.width - metrics.width)).toBeLessThanOrEqual(1);
            const goal = block.locator('.weight-trend-card__goal');
            await expect(goal).toBeVisible();
            await expect(goal).toContainText(kind === 'weight' ? '75 kg' : '76 cm');
            const goalBounds = await dashboardBoundsAsync(goal);
            expect(goalBounds.y).toBeGreaterThanOrEqual(bounds.y + bounds.height);
            await expect(block.locator('.fd-ui-line-chart__reference-label')).toHaveCount(0);
            await expectMeasurementWindowAsync(block);
            await expectMeasurementDetailsAsync(block, kind);
            await expect(block.getByRole('button', { name: kind === 'weight' ? 'Edit weight' : 'Edit waist measurement' })).toBeVisible();
            const history = block.locator('a.weight-trend-card__history');
            await expect(history).toHaveAttribute('href', historyUrl);
            await expect(history.locator('fd-ui-icon[name="chevron_right"]')).toBeVisible();
            await history.focus();
            await history.press('Enter');
            await expect(page).toHaveURL(historyUrl);
            await expect(page.locator(`.${kind}-history-page`)).toBeVisible();
        });

        test(`returning from ${kind} history restores the mobile card position and quick-add draft`, async ({ page }) => {
            await page.setViewportSize({ width: DASHBOARD_MOBILE_WIDTH, height: 900 });
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
                route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
            );
            await page.goto('/dashboard');
            const input = page.locator('fd-dashboard-quick-add').getByRole('textbox');
            const draft = 'Porridge with berries';
            await input.fill(draft);
            const card = page.locator(`.dashboard__card--${kind}-trend`);
            await expect(card.locator('fd-measurement-chart')).toBeVisible();
            await card.evaluate(element => {
                element.scrollIntoView({ block: 'center', behavior: 'instant' });
            });
            const before = await dashboardBoundsAsync(card);
            await card.locator('a.weight-trend-card__history').click();
            await expect(page).toHaveURL(historyUrl);
            await expect(page.locator(`.${kind}-history-page`)).toBeVisible();
            await page.goBack();
            await expect(page).toHaveURL('/dashboard');
            await expect(input).toHaveValue(draft);
            await expect(card.locator('fd-measurement-chart')).toBeVisible();
            await expect
                .poll(async () => {
                    const after = await dashboardBoundsAsync(card);
                    return Math.abs(after.y - before.y);
                })
                .toBeLessThanOrEqual(1);
            await expect(card).toBeInViewport();
        });

        test(`${kind} empty card creates and edits a measurement in place on a narrow screen`, async ({ page }) => {
            await expectStableMeasurementEditorAsync(page, kind, false);
        });

        test(`${kind} populated card keeps its height while adding, cancelling and editing on desktop`, async ({ page }) => {
            await expectStableMeasurementEditorAsync(page, kind, true);
        });
    });
    test.describe(`dashboard regression measurement history ${kind}`, () => {
        test.use({ timezoneId: 'UTC' });
        test.beforeEach(async ({ page }) => {
            await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
        });
        test(`${kind} stable trend and old measurement remain informative`, async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 900 });
            const snapshot = createDashboardRegressionSnapshot();
            const stableWeightKg = 78;
            const stableWaistCm = 81;
            const value = kind === 'weight' ? stableWeightKg : stableWaistCm;
            snapshot[`${kind}Trend`] = ['2026-04-15', '2026-04-19'].map(date => ({
                startDate: date,
                endDate: date,
                [kind === 'weight' ? 'averageWeightKg' : 'averageCircumferenceCm']: value,
            }));
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
            await page.goto('/dashboard');
            const block = page.locator('fd-dashboard-trend-block:not(fd-page-skeleton *)').nth(kind === 'weight' ? 0 : 1);
            await block.scrollIntoViewIfNeeded();
            await expect(block.locator('fd-ui-line-chart')).toBeVisible();
            await expect(block.locator('.fd-ui-line-chart__point')).toHaveCount(2);
            await expectMeasurementWindowAsync(block);
            await expectNoHorizontalOverflowAsync(page);
            await expect(block.locator('.weight-trend-card__delta')).toHaveText('Stable');
            await page.screenshot({ path: `../.artifacts/card-review-20261029/${kind}-stable-mobile.png`, fullPage: true });
            snapshot[`${kind}Trend`] = [];
            snapshot[kind] =
                kind === 'weight'
                    ? { latest: { date: '2026-02-01', weightKg: value }, previous: null, desiredWeightKg: null }
                    : { latest: { date: '2026-02-01', circumferenceCm: value }, previous: null, desiredWaistCm: null };
            await page.reload();
            await block.scrollIntoViewIfNeeded();
            await expect(block.locator('.weight-trend-card__value')).toHaveText(String(value));
            await expect(block.locator('time')).toHaveAttribute('datetime', '2026-02-01');
            await expect(block).toContainText('No entries in 30 days');
            await expect(block).toContainText('on two different days to see the chart');
            await expect(block.locator('.weight-trend-card__delta')).toHaveCount(0);
        });
    });
}

async function expectEnergyPreviewResetAsync(card: Locator): Promise<void> {
    const goal = card.locator('.tdee-balance__goal button');
    const slider = card.getByRole('slider');
    await slider.press('ArrowRight');
    await expect(goal).toContainText('1,901');
    await slider.press('Escape');
    await expect(goal).toContainText('1,900');
    await expect(slider).toHaveValue('1900');
}

async function mockWaterHistoryAsync(
    page: Page,
): Promise<{ writes: unknown[]; portion: { timestampUtc: string; amountMl: number }; originalId: string; restoredId: string }> {
    const portion = { timestampUtc: '2026-04-19T10:17:23.000Z', amountMl: 350 };
    const originalId = fixtureUuid('water-original');
    const restoredId = fixtureUuid('water-restored');
    const original = hydrationEntryFixture({ ...portion, id: originalId });
    const restored = hydrationEntryFixture({ ...portion, id: restoredId });
    const newest = hydrationEntryFixture();
    const oldest = hydrationEntryFixture({ id: fixtureUuid('water-oldest'), timestampUtc: '2026-04-19T08:31:00.000Z', amountMl: 200 });
    const snapshot = createDashboardRegressionSnapshot();
    const writes: unknown[] = [];
    let selected: typeof original | null = original;
    await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => {
        const entries = selected !== null ? [newest, selected, oldest] : [newest, oldest];
        const totalMl = entries.reduce((sum, entry) => sum + (entry.amountMl ?? 0), 0);
        await route.fulfill(
            jsonResponse({
                ...snapshot,
                hydration: { dateUtc: MEASUREMENT_DATE, goalMl: 2200, totalMl },
                hydrationHistory: { entries, hasMore: false },
            }),
        );
    });
    await page.route('**/api/v1/hydrations**', async route => {
        const request = route.request();
        const method = request.method();
        if (method === 'DELETE') {
            writes.push({ method, id: new URL(request.url()).pathname.split('/').at(-1) });
            selected = null;
            fixtureContract.assertResponse(method, request.url(), HTTP_NO_CONTENT_STATUS, undefined);
            await route.fulfill({ status: HTTP_NO_CONTENT_STATUS });
            return;
        }
        const body: unknown = request.postDataJSON();
        writes.push({ method, body });
        selected = restored;
        await route.fulfill(jsonFixture(fixtureContract, method, request.url(), restored, HTTP_CREATED_STATUS));
    });
    return { writes, originalId, restoredId, portion };
}

test.describe('dashboard regression water history', () => {
    test.use({ timezoneId: 'UTC' });
    test('water history deletes immediately and restores the original amount and time inline', async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.setViewportSize({ width: DASHBOARD_NARROW_WIDTH, height: 900 });
        const { writes, originalId, restoredId, portion } = await mockWaterHistoryAsync(page);
        await page.goto('/dashboard');
        await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
        const card = page.locator('fd-hydration-card .hydration-card');
        const open = card.getByRole('button', { name: 'History', exact: true });
        await open.click();
        const total = card.locator('.hydration-history__total');
        const rows = card.locator('.hydration-history__entry');
        const row = rows.nth(1);
        const remove = row.getByRole('button', { name: /Delete 350 ml/u });
        const restore = row.getByRole('button', { name: /Restore/u });
        await expect(total).toContainText('800 ml');
        await expect(remove).toBeEnabled();
        const { height } = await dashboardBoundsAsync(card);
        const expectStableHeightAsync = async (): Promise<void> => {
            const bounds = await dashboardBoundsAsync(card);
            expect(bounds.height).toBeCloseTo(height, 0);
        };

        await remove.click();
        await expect.poll(() => writes).toEqual([{ method: 'DELETE', id: originalId }]);
        await expect(restore).toBeEnabled();
        await expect(total).toContainText('450 ml');
        await expect(row.locator('time')).toHaveCSS('text-decoration-line', 'line-through');
        await expect(card.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
        await expectStableHeightAsync();

        await page.clock.fastForward('00:15');
        await expect(restore).toBeEnabled();
        await restore.click();
        await expect(total).toContainText('800 ml');
        await expect(remove).toBeEnabled();
        await expect(row.locator('time')).toHaveCSS('text-decoration-line', 'none');
        expect(writes).toEqual([
            { method: 'DELETE', id: originalId },
            { method: 'POST', body: portion },
        ]);
        await expectStableHeightAsync();

        await remove.click();
        await expect(restore).toBeEnabled();
        await expect(total).toContainText('450 ml');
        expect(writes.at(-1)).toEqual({ method: 'DELETE', id: restoredId });
        await card.getByRole('button', { name: 'Back to water card' }).click();
        await open.click();
        await expect(total).toContainText('450 ml');
        await expect(rows).toHaveCount(2);
        await expect(card.getByRole('button', { name: /Restore/u })).toHaveCount(0);
        expect(writes).toEqual([
            { method: 'DELETE', id: originalId },
            { method: 'POST', body: portion },
            { method: 'DELETE', id: restoredId },
        ]);
        await expectStableHeightAsync();
    });
});

test.describe('dashboard regression writes', () => {
    test.use({ timezoneId: 'UTC' });
    test.beforeEach(async ({ page }) => {
        await page.clock.install({ time: new Date('2026-04-19T12:00:00Z') });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
    });

    test('adding water sends the selected amount once and refreshes the displayed total', async ({ page }) => {
        await page.setViewportSize({ width: DASHBOARD_DESKTOP_WIDTH, height: 900 });
        const snapshot = createDashboardRegressionSnapshot();
        const requests: unknown[] = [];
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
        await page.route(/\/api\/v1\/hydrations\/?$/u, async route => {
            requests.push(route.request().postDataJSON());
            snapshot['hydration'] = { dateUtc: '2026-04-19T00:00:00.000Z', goalMl: 2200, totalMl: 1050, entries: [] };
            await route.fulfill(jsonFixture(fixtureContract, 'POST', route.request().url(), hydrationEntryFixture(), HTTP_CREATED_STATUS));
        });
        await page.goto('/dashboard');
        await page.locator('fd-dashboard-hydration-block:not(fd-page-skeleton *)').scrollIntoViewIfNeeded();
        const card = page.locator('fd-hydration-card');
        await expect(card.locator('.hydration-card__total')).toHaveText('800');
        await expectStableHydrationPanelsAsync(page);
        await card.getByRole('button', { name: /250/u }).click();
        await expect(card.locator('.hydration-card__total')).toHaveText('1,050');
        expect(requests).toEqual([expect.objectContaining({ amountMl: 250 })]);
    });

    test('applying a calculated goal from the inline energy card updates the target', async ({ page }) => {
        const snapshot = createDashboardRegressionSnapshot();
        const insight: Record<string, unknown> = { ...createTdeeInsight(), goalsRevision: '1', suggestedCalorieTarget: 2100 };
        snapshot['tdeeInsight'] = insight;
        const requests: unknown[] = [];
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
        await page.route(/\/api\/v1\/goals\/?(?:\?|$)/u, async route => {
            const body: unknown = route.request().postDataJSON();
            requests.push({ revision: new URL(route.request().url()).searchParams.get('expectedRevision'), body });
            snapshot['dailyGoal'] = 2100;
            insight['currentCalorieTarget'] = 2100;
            await route.fulfill(jsonResponse({ revision: '2', dailyCalorieTarget: 2100, calorieCyclingEnabled: false }));
        });
        await page.goto('/dashboard');
        const card = page.locator('fd-tdee-insight-card');
        const goal = card.locator('.tdee-balance__goal button');
        await expectEnergyPreviewResetAsync(card);
        expect(requests).toEqual([]);
        await goal.click();
        const apply = card.getByRole('button', { name: 'Apply', exact: true });
        await apply.click();
        await expect(apply).toHaveCount(0);
        expect(requests).toEqual([{ revision: '1', body: { dailyCalorieTarget: 2100 } }]);
        await expect(goal).toContainText('2,100');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.locator('.day-summary__goal-label')).toContainText('2,100');
    });

    test('layout mode toggles a measurement card without navigating to history or saving prematurely', async ({ page }) => {
        const writes: string[] = [];
        page.on('request', request => {
            const path = new URL(request.url()).pathname;
            // The foreground heartbeat can run while the layout editor is open.
            if (
                path !== '/api/v1/users/activity' &&
                path.startsWith('/api/v1/users/') &&
                ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method())
            ) {
                writes.push(request.url());
            }
        });
        await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route =>
            route.fulfill(jsonResponse(createDashboardRegressionSnapshot())),
        );
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.goto('/dashboard');
        await page.locator('.dashboard__settings-action button').click();
        await expect(page.locator('.dashboard--editing')).toBeVisible();
        const block = page.locator('fd-dashboard-trend-block').first().locator('[role="button"]');
        await block.click();
        await expect(block).toHaveAttribute('aria-pressed', 'false');
        await expect(page).toHaveURL(/\/dashboard$/u);
        await expect(page.locator('fd-dashboard-quick-add')).toHaveCount(0);
        expect(writes).toEqual([]);
    });
});

function createDashboardRegressionSnapshot(recordedDayIndex: number | null = DASHBOARD_PREVIOUS_DAY_INDEX): Record<string, unknown> {
    return {
        ...createDashboardSnapshot(),
        tdeeInsight: createTdeeInsight(),
        weight: { latest: { date: '2026-04-19', weightKg: 78 }, previous: { date: '2026-04-12', weightKg: 79.2 }, desiredWeightKg: 75 },
        waist: {
            latest: { date: '2026-04-19', circumferenceCm: 81 },
            previous: { date: '2026-04-12', circumferenceCm: 82 },
            desiredWaistCm: 76,
        },
        weightTrend: DASHBOARD_WEIGHT_VALUES.map((value, index) => ({
            startDate: `2026-04-${DASHBOARD_TREND_START_DAY + index}`,
            endDate: `2026-04-${DASHBOARD_TREND_START_DAY + index}`,
            averageWeightKg: value,
        })),
        waistTrend: DASHBOARD_WAIST_VALUES.map((value, index) => ({
            startDate: `2026-04-${DASHBOARD_TREND_START_DAY + index}`,
            endDate: `2026-04-${DASHBOARD_TREND_START_DAY + index}`,
            averageCircumferenceCm: value,
        })),
        weeklyCalories: Array.from({ length: DASHBOARD_WEEK_DAYS }, (_, index) => ({
            date: `2026-04-${DASHBOARD_WEEK_START_DAY + index}`,
            ...(index === recordedDayIndex ? DASHBOARD_RECORDED_DAY : DASHBOARD_EMPTY_DAY),
        })),
    };
}

function createDashboardRegressionFast(planType: 'Intermittent' | 'Extended' | 'Cyclic'): Record<string, unknown> {
    return {
        id: 'dashboard-fast',
        startedAtUtc: '2026-04-19T11:00:00Z',
        endedAtUtc: null,
        initialPlannedDurationHours: planType === 'Intermittent' ? DASHBOARD_FAST_HOURS : DASHBOARD_DAY_HOURS,
        plannedDurationHours: planType === 'Intermittent' ? DASHBOARD_FAST_HOURS : DASHBOARD_DAY_HOURS,
        addedDurationHours: 0,
        durationRevision: 0,
        protocol: 'Custom',
        planType,
        occurrenceKind: planType === 'Cyclic' ? 'FastDay' : 'FastingWindow',
        cyclicFastDays: planType === 'Cyclic' ? 1 : null,
        cyclicEatDays: planType === 'Cyclic' ? DASHBOARD_CYCLE_EAT_DAYS : null,
        cyclicPhaseDayNumber: planType === 'Cyclic' ? 1 : null,
        cyclicPhaseDayTotal: planType === 'Cyclic' ? 1 : null,
        cyclicEatDayFastHours: 16,
        cyclicEatDayEatingWindowHours: 8,
        isCompleted: false,
        status: 'Active',
        notes: null,
        checkIns: [],
        symptoms: [],
    };
}

type PageSpacingObservation = {
    route: string;
    expectedGap: number;
    bodyGap: number;
    contentGap: number;
    bottomPadding: number;
    bodyBottomPadding: number;
    peerGaps: number[];
    finalCardGap: number | null;
};

function readPageSpacing(element: Element): PageSpacingObservation {
    const body = (element.parentElement as HTMLElement).querySelector(
        'fd-page-body > .fd-page-body, .dietologist-clients__content, .client-dashboard__content',
    );
    if (body === null) {
        throw new Error('Page header must be followed by a content container');
    }
    const firstContent = Array.from(body.children).find(child => child.getBoundingClientRect().height > 0);
    const probe = document.createElement('div');
    probe.style.height = 'var(--fd-space-page-card-gap)';
    probe.style.position = 'absolute';
    const pageContainer = element.parentElement as HTMLElement;
    pageContainer.append(probe);
    const expectedGap = probe.getBoundingClientRect().height;
    probe.remove();
    const peerLayouts = Array.from(body.querySelectorAll('.fd-gap-page-card, .dashboard__column, .habit-path, .catalog-grid')).filter(
        layout => layout.getBoundingClientRect().height > 0,
    );
    const finalCard = body.querySelector('.profile-comparison > :last-child, .fasting-redesign > :last-child');
    // The weekly plan moves between rows, and the mobile dashboard ends with its settings action.
    const layoutItems = Array.from(
        body.querySelectorAll('.dashboard__column > :not(:empty), .dashboard__mobile-settings, .goals-editor > *'),
    ).filter(item => item.getBoundingClientRect().height > 0);
    const finalContentBottom =
        layoutItems.length > 0
            ? Math.max(...layoutItems.map(item => item.getBoundingClientRect().bottom))
            : finalCard?.getBoundingClientRect().bottom;
    return {
        route: location.pathname,
        expectedGap,
        bodyGap: body.getBoundingClientRect().top - element.getBoundingClientRect().bottom,
        contentGap: (firstContent?.getBoundingClientRect().top ?? 0) - element.getBoundingClientRect().bottom,
        bottomPadding: Number.parseFloat(getComputedStyle(pageContainer).paddingBottom),
        bodyBottomPadding: Number.parseFloat(getComputedStyle(body).paddingBottom),
        peerGaps: peerLayouts.map(layout => Number.parseFloat(getComputedStyle(layout).rowGap)),
        finalCardGap: finalContentBottom === undefined ? null : pageContainer.getBoundingClientRect().bottom - finalContentBottom,
    };
}

async function authenticateUserAsync(page: Page, role = 'User', emailConfirmed = true): Promise<void> {
    await page.addInitScript(
        fixture => {
            window.sessionStorage.setItem('fooddiary.fixture.role', fixture.role);
            window.sessionStorage.setItem('fooddiary.fixture.userId', '00000000-0000-4000-8000-000000000001');
            window.sessionStorage.setItem('fooddiary.fixture.emailConfirmed', String(fixture.emailConfirmed));
            window.sessionStorage.setItem('fooddiary.fixture.mustChangePassword', 'false');
        },
        { role, emailConfirmed },
    );
}

async function openWithPendingSessionAsync(page: Page, path: string, checkPending: () => Promise<void>): Promise<void> {
    await authenticateUserAsync(page);
    await page.addInitScript(() => {
        window.localStorage.setItem('accountAccess', JSON.stringify(['00000000-0000-4000-8000-000000000001', 'User']));
    });
    await mockAuthenticatedClientApiAsync(page);
    const session = '**/api/v1/auth/session';
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route(session, async route => {
        await pending;
        await route.fallback();
    });
    try {
        await Promise.all([page.waitForRequest(session), page.goto(path, { waitUntil: 'domcontentloaded' })]);
        await expect(page.locator('html')).toHaveClass(/fd-session-route-pending/);
        await checkPending();
    } finally {
        release();
    }
}

function observeReadRequests(page: Page): string[] {
    const requests: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path.endsWith('/read')) {
            requests.push(`${request.method()} ${path}`);
        }
    });
    return requests;
}

async function expectCollageFitsMediaSlotAsync(collage: ReturnType<Page['locator']>): Promise<void> {
    await expect(collage).toBeVisible();

    const dimensions = await collage.evaluate(element => {
        const media = element.closest('fd-meal-thumbnail');
        const collageRect = element.getBoundingClientRect();
        const mediaRect = media?.getBoundingClientRect();
        const imageRects = Array.from(element.querySelectorAll('img')).map(image => {
            const rect = image.getBoundingClientRect();
            return {
                bottom: rect.bottom - collageRect.top,
                height: rect.height,
                left: rect.left - collageRect.left,
                right: rect.right - collageRect.left,
                top: rect.top - collageRect.top,
                width: rect.width,
            };
        });

        return {
            collageHeight: collageRect.height,
            collageWidth: collageRect.width,
            imageRects,
            mediaHeight: mediaRect?.height ?? 0,
            mediaWidth: mediaRect?.width ?? 0,
        };
    });

    expect(dimensions.collageWidth).toBeGreaterThan(0);
    expect(dimensions.collageHeight).toBeGreaterThan(0);
    expect(Math.abs(dimensions.collageWidth - dimensions.mediaWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(dimensions.collageHeight - dimensions.mediaHeight)).toBeLessThanOrEqual(1);
    expect(Math.abs(dimensions.collageWidth - dimensions.collageHeight)).toBeLessThanOrEqual(1);

    for (const imageRect of dimensions.imageRects) {
        expect(imageRect.width).toBeGreaterThan(0);
        expect(imageRect.height).toBeGreaterThan(0);
        expect(imageRect.left).toBeGreaterThanOrEqual(0);
        expect(imageRect.top).toBeGreaterThanOrEqual(0);
        expect(imageRect.right).toBeLessThanOrEqual(dimensions.collageWidth + 1);
        expect(imageRect.bottom).toBeLessThanOrEqual(dimensions.collageHeight + 1);
    }
}

async function expectNoHorizontalOverflowAsync(page: Page): Promise<void> {
    const dimensions = await page.evaluate(() => ({
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
    }));

    expect(dimensions.scrollWidth).toBe(dimensions.clientWidth);
}

type IncompleteGoalNumberCase = {
    field: 'calories' | 'protein' | 'water';
    target: 'dailyCalorieTarget' | 'proteinTarget' | 'waterGoal';
    corrected: number;
};

const SAVED_MONDAY_CALORIES = 1840;
const SAVED_TUESDAY_CALORIES = 2100;

type GoalsTestPage = {
    writes: unknown[];
    errors: string[];
};

async function openGoalsEditorAsync(
    page: Page,
    baseURL: string | undefined,
    russian: boolean,
    initialGoals: GoalsHttpResponse,
): Promise<GoalsTestPage> {
    const writes: unknown[] = [];
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
        if (message.type() === 'error') {
            errors.push(message.text());
        }
    });
    await page.route('**/*', async route => {
        if (new URL(route.request().url()).origin === baseURL) {
            await route.continue();
            return;
        }
        await route.abort();
    });
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    if (russian) {
        await page.addInitScript(() => {
            localStorage.setItem('fd_language', 'ru');
        });
        const user = { ...createUser(), language: 'ru', theme: 'ocean', uiStyle: 'classic' };
        await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
        await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
        await page.route('**/api/v1/auth/session', async route =>
            route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: ['User'], user })),
        );
    }
    let goals = initialGoals;
    await page.route(/\/api\/v1\/goals(?:\?|$)/u, async route => {
        const request = route.request();
        if (request.method() === 'PATCH') {
            const changes: unknown = request.postDataJSON();
            expect(new URL(request.url()).searchParams.get('expectedRevision')).toBe(goals.revision);
            writes.push(changes);
            if (typeof changes === 'object' && changes !== null) {
                goals = { ...goals, ...changes, revision: String(writes.length + 1) };
            }
            await route.fulfill(jsonFixture(fixtureContract, 'PATCH', request.url(), goals));
            return;
        }
        await route.fulfill(jsonFixture(fixtureContract, 'GET', request.url(), goals));
    });

    await page.goto('/goals');
    await expect(page.locator('#goals-editor-calories')).toBeVisible();
    await expect(page.locator('fd-unsaved-changes-bar')).toHaveCount(0);
    return { writes, errors };
}

async function openCyclingWeekdayAsync(
    page: Page,
    baseURL: string | undefined,
    russian = false,
): Promise<GoalsTestPage & { monday: Locator }> {
    const result = await openGoalsEditorAsync(page, baseURL, russian, {
        ...INCOMPLETE_GOAL_NUMBER_FIXTURE,
        calorieCyclingEnabled: true,
        mondayCalories: SAVED_MONDAY_CALORIES,
        tuesdayCalories: SAVED_TUESDAY_CALORIES,
        saturdayCalories: 2308,
        sundayCalories: 2358,
        proteinTarget: 220,
        fatTarget: 75,
        carbTarget: 113,
        fiberTarget: 13,
        scaleMacrosWithCalories: false,
    });
    await page.locator('fd-goals-cycling-row fd-ui-trend-chart button').first().click();
    const monday = page.locator('#goals-editor-cycling-mondayCalories');
    await expect(monday).toHaveValue(String(SAVED_MONDAY_CALORIES));
    return { monday, ...result };
}

type CyclingWeekdayDraft = {
    value: string;
    badInput: boolean;
    ariaInvalid: string | null;
};

async function readCyclingWeekdayAsync(day: Locator): Promise<CyclingWeekdayDraft> {
    const input = await day.evaluate((element: HTMLInputElement) => ({
        value: element.value,
        badInput: element.validity.badInput,
        ariaInvalid: element.getAttribute('aria-invalid'),
    }));
    return input;
}

const INCOMPLETE_GOAL_NUMBER_FIXTURE = {
    revision: '1',
    dailyCalorieTarget: 1900,
    proteinTarget: 124,
    waterGoal: 2200,
    desiredWeightKg: null,
    desiredWaistCm: null,
    calorieCyclingEnabled: false,
};

function testIncompleteGoalNumber({ field, target, corrected }: IncompleteGoalNumberCase): void {
    test(`keeps unfinished ${field} out of saved goals and accepts the corrected decimal`, async ({ page, baseURL }, testInfo) => {
        const writes: unknown[] = [];
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') {
                errors.push(message.text());
            }
        });
        await page.route('**/*', async route => {
            if (new URL(route.request().url()).origin === baseURL) {
                await route.continue();
                return;
            }
            await route.abort();
        });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.route(/\/api\/v1\/goals(?:\?|$)/u, async route => {
            const request = route.request();
            if (request.method() === 'PATCH') {
                writes.push(request.postDataJSON());
                await route.fulfill(
                    jsonFixture(fixtureContract, 'PATCH', request.url(), { ...INCOMPLETE_GOAL_NUMBER_FIXTURE, [target]: corrected }),
                );
                return;
            }
            await route.fulfill(jsonFixture(fixtureContract, 'GET', request.url(), INCOMPLETE_GOAL_NUMBER_FIXTURE));
        });

        await page.goto('/goals');
        const input = page.locator(`#goals-editor-${field}`);
        const changeBar = page.locator('fd-unsaved-changes-bar');
        await expect(input).toHaveValue(String(INCOMPLETE_GOAL_NUMBER_FIXTURE[target]));
        await input.selectText();
        await input.pressSequentially('-');

        await expect(input).toHaveAttribute('aria-invalid', 'true');
        const nativeAfterMinus = await input.evaluate((element: HTMLInputElement) => ({
            value: element.value,
            badInput: element.validity.badInput,
        }));
        expect(nativeAfterMinus).toEqual({ value: '', badInput: true });
        await expect(changeBar).toHaveCount(0);
        expect(writes).toEqual([]);
        await testInfo.attach('native-minus', { body: JSON.stringify(nativeAfterMinus), contentType: 'application/json' });

        if (field === 'calories') {
            await page.screenshot({ path: testInfo.outputPath('01-incomplete-calories.png') });
        }
        if (field === 'water') {
            await input.press('Backspace');
            await expect(input).toHaveAttribute('aria-invalid', 'false');
            expect(writes).toEqual([]);
        }

        await input.fill(String(corrected));
        await expect(input).toHaveAttribute('aria-invalid', 'false');
        await expect(input).toHaveValue(String(corrected));
        expect(writes).toEqual([]);
        await input.press('Enter');
        await expect(changeBar).toHaveCount(0);
        await expect.poll(() => writes).toEqual([{ [target]: corrected }]);
        await expect(input).toHaveValue(String(corrected));
        expect(errors).toEqual([]);
        if (field === 'calories') {
            await page.screenshot({ path: testInfo.outputPath('02-corrected-calories.png') });
        }
    });
}

async function mockAuthenticatedClientApiAsync(page: Page, profile = createUser): ReturnType<typeof installNotificationHubAsync> {
    const notifications = await installNotificationHubAsync(page);
    await page.route('**/api/v1/**', async route => {
        const request = route.request();
        await route.fulfill(createClientApiResponse(fixtureContract, request.method(), new URL(request.url()).pathname));
    });
    await mockSessionProfileAsync(page, profile);
    return notifications;
}

async function mockSessionProfileAsync(page: Page, profile: () => UserHttpResponse): Promise<void> {
    await page.route('**/api/v1/auth/session', async route => {
        const fixture = await page.evaluate(() => ({
            role: sessionStorage.getItem('fooddiary.fixture.role'),
            confirmed: sessionStorage.getItem('fooddiary.fixture.emailConfirmed') !== 'false',
        }));
        if (fixture.role === null) {
            await route.fulfill({ status: 401 });
            return;
        }
        await route.fulfill(
            jsonFixture(fixtureContract, 'POST', route.request().url(), {
                sessionId: '00000000-0000-4000-8000-000000000002',
                roles: [fixture.role],
                user: { ...profile(), isEmailConfirmed: fixture.confirmed },
            }),
        );
    });
}

async function toggleDashboardSettingsAsync(page: Page): Promise<void> {
    const mobile = page.locator('.dashboard__mobile-settings');
    const name = (await page.locator('.dashboard--editing').isVisible()) ? 'Save changes' : 'Customize home screen';
    if (await mobile.isVisible()) {
        await mobile.getByRole('button', { name, exact: true }).click();
        return;
    }
    const action = page.locator('fd-page-header').getByRole('button', { name, exact: true });
    if (await action.isVisible()) {
        await action.click();
        return;
    }
    await page.getByRole('button', { name: 'More actions', exact: true }).click();
    await page.getByRole('menuitem', { name, exact: true }).click();
}

function jsonResponse(body: unknown): { status: number; contentType: string; body: string } {
    return {
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(body),
    };
}

type NetworkAuditRequest = {
    method: string;
    resource: string;
    status: number;
};

type NetworkAuditRouteResult = {
    route: string;
    requestCount: number;
    uniqueRequestCount: number;
    duplicateGets: string[];
    failedRequests: NetworkAuditRequest[];
    requests: NetworkAuditRequest[];
};

async function dashboardBoundsAsync(locator: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
    const bounds = await locator.boundingBox();
    if (bounds === null) {
        throw new Error(`Expected a visible dashboard element: ${locator.toString()}`);
    }
    return bounds;
}

async function expectResponsiveDaySummaryAsync(chart: Locator): Promise<void> {
    const detail = await dashboardBoundsAsync(chart.locator('.nutrition-trend__day'));
    const bars = await dashboardBoundsAsync(chart.locator('.nutrition-trend__chart'));
    const container = await dashboardBoundsAsync(chart);
    const phone = (chart.page().viewportSize()?.width ?? DASHBOARD_DESKTOP_WIDTH) < DASHBOARD_DESKTOP_START;
    if (!phone && container.width > DASHBOARD_TREND_SIDEBAR_BREAKPOINT) {
        expect(detail.x - bars.x - bars.width, 'Space before the day divider').toBeCloseTo(DASHBOARD_TREND_DIVIDER_GAP, 0);
        await expect(chart.locator('.nutrition-trend__details')).toHaveCSS('padding-inline-start', `${DASHBOARD_TREND_DIVIDER_GAP}px`);
        expect(detail.y).toBeLessThan(bars.y + bars.height);
    } else {
        expect(detail.y).toBeGreaterThanOrEqual(bars.y + bars.height);
        expect(Math.abs(detail.x - bars.x)).toBeLessThanOrEqual(2);
        expect(Math.abs(detail.width - bars.width)).toBeLessThanOrEqual(2);
    }
}

async function expectMealTimelineHeaderAsync(timeline: Locator, mobile: boolean): Promise<void> {
    const diary = timeline.locator('.meal-timeline__diary button');
    const action = await dashboardBoundsAsync(diary);
    const title = await dashboardBoundsAsync(timeline.locator('.meal-timeline__title'));
    const header = await dashboardBoundsAsync(timeline.locator('.meal-timeline__header'));
    const list = await dashboardBoundsAsync(timeline.locator('.meal-timeline__list'));
    expect(Math.abs(title.y + title.height / 2 - action.y - action.height / 2)).toBeLessThanOrEqual(1);
    expect(action.x).toBeGreaterThanOrEqual(title.x + title.width);
    expect(action.height).toBe(mobile ? MEAL_DIARY_PHONE_HEIGHT : MEAL_DIARY_DESKTOP_HEIGHT);
    expect(action.y + action.height).toBeLessThanOrEqual(list.y);
    const headerToListGap = list.y - header.y - header.height;
    expect(headerToListGap).toBeGreaterThanOrEqual(0);
    expect(headerToListGap).toBeLessThanOrEqual(MEAL_TIMELINE_HEADER_MAX_GAP);
    if (mobile) {
        await expect(diary).toBeEnabled();
        const edgesClickable = await diary.evaluate(button => {
            button.scrollIntoView({ block: 'center', behavior: 'instant' });
            const rect = button.getBoundingClientRect();
            return [rect.top + 1, rect.bottom - 1].every(y => button.contains(document.elementFromPoint(rect.left + rect.width / 2, y)));
        });
        expect(edgesClickable, 'Both edges of the diary button receive taps').toBe(true);
    }
}

async function expectMealTimelineLayoutAsync(timeline: Locator, entry: Locator, help: Locator, mobile: boolean): Promise<void> {
    await expectMealTimelineHeaderAsync(timeline, mobile);
    const slot = timeline.locator('.meals-preview__placeholder-main').first();
    await expect(slot).toHaveCSS('height', `${mobile ? MOBILE_ACTION_SIZE : DESKTOP_MEAL_SLOT_HEIGHT}px`);
    const meals = timeline.locator('.meal-timeline__row:has(fd-meal-timeline-entry)');
    await expect(meals.first()).toBeVisible();
    for (const meal of await meals.all()) {
        const marker = await dashboardBoundsAsync(meal.locator('.meal-timeline__node'));
        const title = await dashboardBoundsAsync(meal.locator('.meal-entry__title'));
        expect(Math.abs(marker.y + marker.height / 2 - title.y - title.height / 2), 'Meal marker and title').toBeLessThanOrEqual(2);
    }
    const photo = await dashboardBoundsAsync(entry.locator('fd-meal-thumbnail'));
    const quality = await dashboardBoundsAsync(help);
    const nutrients = await dashboardBoundsAsync(entry.locator('.nutrient-badges__macros'));
    const row = await dashboardBoundsAsync(entry);
    expect(Math.round(quality.y - row.y)).toBeGreaterThanOrEqual(0);
    expect(Math.round(row.y + row.height - quality.y - quality.height)).toBeGreaterThanOrEqual(0);
    expect(Math.round(nutrients.x + nutrients.width)).toBeLessThanOrEqual(Math.round(quality.x));
    if (mobile) {
        expect(Math.round(photo.width)).toBeLessThanOrEqual(COMPACT_MEAL_PHOTO_SIZE);
        expect(Math.round(quality.height)).toBeGreaterThanOrEqual(MOBILE_ACTION_SIZE);
        expect(Math.round(nutrients.y)).toBeGreaterThanOrEqual(Math.round(photo.y + photo.height));
    } else {
        const list = await dashboardBoundsAsync(timeline.locator('.meal-timeline__list'));
        const time = await dashboardBoundsAsync(timeline.locator('.meal-timeline__time').first());
        expect(Math.round(time.x - list.x)).toBeLessThanOrEqual(MEAL_TIMELINE_MAX_TIME_INSET);
        expect(time.x + time.width).toBeLessThanOrEqual(row.x);
        expect(Math.round(photo.x)).toBeGreaterThanOrEqual(Math.round(quality.x + quality.width));
    }
}

async function expectAdviceGeometryAsync(card: Locator, value: string, inset: string): Promise<{ height: number; fixedHeight: number }> {
    const text = card.locator('.daily-advice-card__text');
    const category = card.locator('.daily-advice-card__category');
    await expect(text).toHaveText(value);
    await expect(category.locator(':scope > span')).toHaveText('Meal planning');
    const padding = inset === '12px' ? '10px 12px 12px' : inset;
    await expect(card).toHaveCSS('padding', padding);
    await expect(category).toHaveCSS('margin-top', inset);
    await expect(category).toHaveCSS('padding-top', inset);
    await expect(text).toHaveCSS('line-height', '24px');
    await expectNoHorizontalOverflowAsync(card.page());
    expect(await card.evaluate(element => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight)).toBe(
        true,
    );
    const [frame, body] = await Promise.all([dashboardBoundsAsync(card), dashboardBoundsAsync(text)]);
    return { height: frame.height, fixedHeight: frame.height - body.height };
}

async function changeAdviceDayAsync(page: Page, card: Locator, current: string): Promise<void> {
    const chart = page.locator('fd-nutrition-weekly-trend-card');
    await chart.locator('.trend__column').nth(DASHBOARD_PREVIOUS_DAY_INDEX).click();
    const dashboard = /\/api\/v1\/dashboard\/?(?:\?|$)/u;
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route(dashboard, async route => {
        await pending;
        await route.fallback();
    });
    try {
        await Promise.all([page.waitForRequest(dashboard), chart.locator('.nutrition-trend__open-day').click()]);
        await expect(page.locator('fd-page-skeleton [data-skeleton="advice"] .daily-advice-card__text .fd-skeleton').first()).toBeVisible();
        await expect(card).not.toContainText(current);
    } finally {
        release();
    }
    await expect(card).toHaveAttribute('aria-busy', 'false');
}

for (const width of [DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard advice layout at ${width}px`, () => {
        const mobile = width < DASHBOARD_DESKTOP_START;
        test.use({ timezoneId: 'UTC', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 900 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`keeps ${uiStyle} spacing for short and long advice across a date change`, async ({ page }) => {
                await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
                const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
                session.authenticated = true;
                const advice = { id: 'advice-1', locale: 'en', value: 'Plan tomorrow’s meals.', tag: 'meal-planning', weight: 1 };
                const snapshot = { ...createDashboardRegressionSnapshot(), advice };
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
                await page.goto('/dashboard');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                const card = page.locator('.daily-advice-card');
                const inset = mobile ? `${DASHBOARD_CARD_INSET[uiStyle]}px` : '12px';
                const short = await expectAdviceGeometryAsync(card, advice.value, inset);
                snapshot.advice = {
                    ...advice,
                    value: 'Check the fridge before writing a shopping list. Choose a few meals that use what you already have, then add the missing ingredients to the list.',
                };
                await changeAdviceDayAsync(page, card, advice.value);
                const long = await expectAdviceGeometryAsync(card, snapshot.advice.value, inset);
                expect(long.fixedHeight).toBeCloseTo(short.fixedHeight, 1);
                expect(long.height).toBeGreaterThan(short.height);

                await page.locator('.dashboard__body').evaluate(element => {
                    element.style.setProperty('--fd-space-card-item-gap', '13px');
                });
                for (const surface of [card, page.locator('.hydration-card'), page.locator('.nutrition-trend')]) {
                    await expect(surface.locator('.fd-ui-card-heading')).toHaveCSS('column-gap', '13px');
                }
                await expect(card.locator('.daily-advice-card__category')).toHaveCSS('column-gap', '13px');
            });
        }
    });
}

const TDEE_NARROW_COLUMN = 328;

function tdeePageAction(card: Locator, name: string): Locator {
    const options = { name, exact: true };
    return card.getByRole('button', options).or(card.getByRole('link', options));
}

async function expectTdeePanelsAsync(card: Locator, mobile: boolean): Promise<void> {
    const { width } = await dashboardBoundsAsync(card);
    const height = mobile ? '302px' : width <= TDEE_NARROW_COLUMN ? '328px' : '316px';
    const toggle = card.locator('.tdee-card__details button');
    const goal = card.locator('.tdee-balance__goal button');
    await expect(card).toHaveCSS('height', height);
    await expect(card.locator('.tdee-balance__delta')).toHaveCSS('height', '32px');
    await expect(card.locator('fd-ui-icon[name="chevron_right"]')).toHaveCount(0);
    if (mobile) {
        await expect(goal).toHaveCSS('height', '44px');
    }
    await goal.press('Enter');
    await expect(toggle).toBeFocused();
    await expectDashboardPageActionAsync(tdeePageAction(card, 'Profile'));
    await expectDashboardPageActionAsync(tdeePageAction(card, 'Goals'));
    await expect(card).toHaveCSS('height', height);
    await toggle.press('Enter');
    await expect(goal).toBeFocused();

    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rows = card.locator('.tdee-tracking__row button');
    await rows.first().press('Enter');
    await expectDashboardPageActionAsync(tdeePageAction(card, 'Add a meal'));
    await rows.last().press('Enter');
    const history = tdeePageAction(card, 'History');
    await expectDashboardPageActionAsync(history);
    if (mobile) {
        await expect(history).toHaveCSS('height', '44px');
    }
    await expect(card).toHaveCSS('height', height);
}

for (const width of [DASHBOARD_MOBILE_WIDTH, DASHBOARD_DESKTOP_START, DASHBOARD_DESKTOP_WIDTH]) {
    test.describe(`dashboard TDEE layout at ${width}px`, () => {
        const mobile = width < DASHBOARD_DESKTOP_START;
        test.use({ timezoneId: 'UTC', isMobile: mobile, hasTouch: mobile, viewport: { width, height: 900 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`keeps ${uiStyle} energy panels stable and marks only page navigation`, async ({ page }) => {
                await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
                const session = await installClientAuthApiAsync(page, { ...createUser(), uiStyle });
                session.authenticated = true;
                const snapshot = createDashboardRegressionSnapshot();
                snapshot['tdeeInsight'] = createTrackedTdeeInsight();
                await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
                await page.goto('/dashboard');
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                const card = page.locator('fd-tdee-insight-card .tdee-card');
                await expect(card.locator('.tdee-balance')).toBeVisible();
                await card.scrollIntoViewIfNeeded();
                await expect(card).toHaveCSS('padding-left', mobile ? `${DASHBOARD_CARD_INSET[uiStyle]}px` : '12px');
                await expectTdeePanelsAsync(card, mobile);

                snapshot['dailyGoal'] = 0;
                snapshot['tdeeInsight'] = { ...createTdeeInsight(), currentCalorieTarget: null };
                await page.reload();
                await expectDashboardPageActionAsync(tdeePageAction(card, 'Set a goal'));
            });
        }
    });
}

async function readTdeeSummaryOffsetsAsync(card: Locator): Promise<{ numberY: number; unitY: number }> {
    const [surface, value, unit] = await Promise.all([
        dashboardBoundsAsync(card.locator('.tdee-card')),
        dashboardBoundsAsync(card.locator('.tdee-card__number')),
        dashboardBoundsAsync(card.locator('.tdee-card__summary .fd-ui-meta-text')),
    ]);
    return { numberY: value.y - surface.y, unitY: unit.y - surface.y };
}

test.describe('dashboard TDEE accessibility regression', () => {
    for (const [key, width] of [
        ['Enter', DASHBOARD_DESKTOP_WIDTH],
        ['Space', MINIMUM_MOBILE_WIDTH],
    ] as const) {
        test(`opens inline energy details once with ${key} and preserves the card height at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const snapshot = createDashboardRegressionSnapshot();
            snapshot['tdeeInsight'] = createTrackedTdeeInsight();
            await page.route(/\/api\/v1\/dashboard\/?(?:\?|$)/u, async route => route.fulfill(jsonResponse(snapshot)));
            await page.goto('/dashboard');
            const block = page.locator('fd-dashboard-tdee-block:not(fd-page-skeleton *)');
            await block.scrollIntoViewIfNeeded();
            const card = block.locator('fd-tdee-insight-card');
            const toggle = card.locator('.tdee-card__details button');
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await page.evaluate(async () => {
                await document.fonts.ready;
            });
            const { height } = await dashboardBoundsAsync(card);
            const originalOffsets = await readTdeeSummaryOffsetsAsync(card);
            const results = await new AxeBuilder({ page }).include('fd-dashboard-tdee-block').analyze();
            expect(results.violations).toEqual([]);
            await toggle.focus();
            await expect(toggle).toBeFocused();
            await toggle.press(key);
            await expect(toggle).toHaveAttribute('aria-expanded', 'true');
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await expect(card.locator('.tdee-card__tracking')).toBeVisible();
            const opened = await dashboardBoundsAsync(card);
            expect(opened.height).toBeCloseTo(height, 0);
            const openedOffsets = await readTdeeSummaryOffsetsAsync(card);
            expect(openedOffsets.numberY).toBeCloseTo(originalOffsets.numberY, 0);
            expect(openedOffsets.unitY).toBeCloseTo(originalOffsets.unitY, 0);
            const rows = card.locator('.tdee-tracking__row button');
            await expect(rows).toHaveCount(2);
            for (const row of await rows.all()) {
                await row.press(key);
                await expect(row).toHaveAttribute('aria-expanded', 'true');
                const expanded = await dashboardBoundsAsync(card);
                expect(expanded.height).toBeCloseTo(height, 0);
            }
            const details = await new AxeBuilder({ page }).include('fd-dashboard-tdee-block').analyze();
            expect(details.violations).toEqual([]);
            await toggle.press(key);
            await expect(toggle).toHaveAttribute('aria-expanded', 'false');
            await expect(card.locator('.tdee-balance__goal button')).toBeVisible();
            const closed = await dashboardBoundsAsync(card);
            expect(closed.height).toBeCloseTo(height, 0);
            const closedOffsets = await readTdeeSummaryOffsetsAsync(card);
            expect(closedOffsets.numberY).toBeCloseTo(originalOffsets.numberY, 0);
            expect(closedOffsets.unitY).toBeCloseTo(originalOffsets.unitY, 0);
        });
    }
});

function createTrackedTdeeInsight(): Record<string, unknown> {
    const period = 29;
    const nutritionCount = 14;
    return {
        ...createTdeeInsight(),
        tracking: {
            endDate: '2026-04-19',
            nutritionDays: Array.from({ length: period }, (_, index) => index < nutritionCount),
            weightCounts: Array.from({ length: period }, (_, index) => (index % DASHBOARD_WEEK_DAYS === 0 ? 1 : 0)),
            requiredNutritionDays: nutritionCount,
            requiredWeightEntries: 3,
            requiredWeightSpanDays: 14,
        },
    };
}

const FAVORITES_MOBILE_WIDTH = 390;
const FAVORITES_DESKTOP_WIDTH = 1280;
const FAVORITES_PAGE_SIZE = 10;
const FAVORITES_SEARCH_MATCHES = 4;
const RESTORE_PATH_OFFSET = -2;

function favoriteFoodsDialog(page: Page): Locator {
    return page.locator('fd-favorite-foods-dialog');
}

async function expectFavoritesTabAsync(dialog: Locator, label: string): Promise<void> {
    await expect(dialog.getByRole('heading', { name: 'Favorites', exact: true })).toBeVisible();
    await expect(dialog.getByRole('radio', { name: label, exact: true })).toBeChecked();
}

test.describe('meal favorites regression', () => {
    for (const width of [FAVORITES_MOBILE_WIDTH, FAVORITES_DESKTOP_WIDTH]) {
        test(`independent inline undo, retry and pagination at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await mockFavoritePickerJourneyAsync(page);
            await page.goto('/meals');
            await page.locator('fd-meal-list').getByRole('button', { name: 'Favorites', exact: true }).click();
            const dialog = favoriteFoodsDialog(page);
            const rows = dialog.locator('.line.meal');
            const first = dialog.getByRole('button', { name: 'Remove from favorites Favorite 1', exact: true });
            const second = dialog.getByRole('button', { name: 'Remove from favorites Favorite 2', exact: true });
            const undo = dialog.getByRole('button', { name: 'Undo', exact: true });
            await expectFavoritesTabAsync(dialog, 'Overview');
            await expect(rows).toHaveCount(1);
            await expect(rows.first()).toContainText('Rice, Chicken');
            await expect(rows.first()).toContainText('— kcal');
            await expect(rows.first().getByRole('button', { name: 'Repeat' })).toBeVisible();
            await dialog.getByRole('radio', { name: 'Meals', exact: true }).click();
            await expect(rows).toHaveCount(FAVORITES_PAGE_SIZE);
            await second.click();
            await expect(undo).toBeFocused();
            await expect(dialog.locator('.undo')).toContainText('Favorite 2');
            await first.click();
            await expect(dialog.locator('.undo')).toContainText('Favorite 1');
            await expect(first).toHaveCount(0);
            await expect(second).toHaveCount(0);
            await undo.click();
            await expect(dialog.getByRole('alert')).toContainText('Could not restore the meal');
            await expect(dialog.locator('.undo')).toContainText('Favorite 1');
            await undo.click();
            await expect(first).toBeFocused();
            await expect(dialog.locator('.undo')).toContainText('Favorite 2');
            await undo.click();
            await expect(second).toBeFocused();
            await expect(undo).toHaveCount(0);
            await second.click();
            await expect(undo).toBeFocused();
            await dialog.getByRole('button', { name: '2', exact: true }).click();
            await expect(rows).toHaveCount(1);
            await expect(rows.first()).toContainText('Favorite 12');
            await expect(dialog.locator('.undo')).toContainText('Favorite 2');
            await dialog.getByPlaceholder('Search favorites').fill('Favorite 1');
            await expect(rows).toHaveCount(FAVORITES_SEARCH_MATCHES);
            await expect(rows.first()).toContainText('Favorite 1');
            expect(await dialog.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
            await dialog.getByRole('button', { name: 'Close', exact: true }).click();
            await page.locator('fd-meal-list').getByRole('button', { name: 'Favorites', exact: true }).click();
            await expectFavoritesTabAsync(dialog, 'Overview');
            await expect(undo).toHaveCount(0);
            await dialog.getByRole('radio', { name: 'Meals', exact: true }).click();
            await expect(rows).toHaveCount(FAVORITES_PAGE_SIZE);
            await expect(first).toBeVisible();
            await expect(second).toHaveCount(0);
        });
    }
});

async function mockFavoritePickerJourneyAsync(page: Page): Promise<void> {
    const favorites = Array.from({ length: 12 }, (_, index) => ({
        id: fixtureUuid(`favorite-${index + 1}`),
        mealId: fixtureUuid(`meal-favorite-source-${index + 1}`),
        mealRevision: `revision-${index + 1}`,
        name: `Favorite ${index + 1}`,
        itemNames: ['Rice', 'Chicken'],
        createdAtUtc: '2026-01-01T00:00:00Z',
        mealDate: '2026-01-01T00:00:00Z',
        mealType: 'Lunch',
        totalCalories: 500,
        totalProteins: 30,
        totalFats: 20,
        totalCarbs: 50,
        totalFiber: 5,
        unknownNutrients: index === 0 ? ['caloriesPerBase'] : null,
        itemCount: 2,
    }));
    const removed = new Set<string>();
    let failRestore = true;
    await page.route('**/api/v1/meals/overview**', async route =>
        route.fulfill({ json: { ...createMealsOverview(), favoriteTotalCount: favorites.length - removed.size } }),
    );
    await page.route('**/api/v1/favorite-meals/**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/lookup')) {
            const ids = new Set(url.searchParams.getAll('mealIds'));
            const matches = favorites
                .filter(item => ids.has(item.mealId) && !removed.has(item.id))
                .map(({ id, mealId }) => ({ id, mealId }));
            await route.fulfill({ json: matches });
            return;
        }
        if (url.pathname.endsWith('/page')) {
            const pageNumber = Number(url.searchParams.get('page'));
            const limit = Number(url.searchParams.get('limit'));
            const search = url.searchParams.get('search')?.toLowerCase() ?? '';
            const active = favorites.filter(item => !removed.has(item.id) && item.name.toLowerCase().includes(search));
            await route.fulfill({
                json: {
                    data: active.slice((pageNumber - 1) * limit, pageNumber * limit),
                    page: pageNumber,
                    limit,
                    totalItems: active.length,
                    totalPages: Math.ceil(active.length / limit),
                },
            });
            return;
        }
        const segments = url.pathname.split('/');
        const restoring = url.pathname.endsWith('/restore');
        const id = segments.at(restoring ? RESTORE_PATH_OFFSET : -1) ?? '';
        if (restoring) {
            if (failRestore) {
                failRestore = false;
                await route.fulfill({ status: 500, json: { message: 'Retry' } });
                return;
            }
            removed.delete(id);
            await route.fulfill({ json: favorites.find(item => item.id === id) });
        } else {
            removed.add(id);
            await route.fulfill({ status: 204 });
        }
    });
}

const MEAL_EDIT_MOBILE_WIDTH = 390;
const MEAL_EDIT_DESKTOP_WIDTH = 1280;
const MEAL_EDIT_VIEWPORTS = [MEAL_EDIT_MOBILE_WIDTH, MEAL_EDIT_DESKTOP_WIDTH] as const;

const EDIT_CONFLICT_STATUS = 409;
const RECIPE_REVISION = 'recipe-revision-from-get';
const MEAL_REVISION = 'meal-revision-from-get';

async function mockEditorSessionAsync(page: Page): Promise<void> {
    await authenticateUserAsync(page);
    await mockAuthenticatedClientApiAsync(page);
    await page.route('**/api/v1/logs', async route => route.fulfill({ status: HTTP_NO_CONTENT_STATUS }));
}

for (const editor of ['recipe', 'meal'] as const) {
    test(`${editor} conflict sends the original revision and preserves the draft`, async ({ page }) => {
        await mockEditorSessionAsync(page);
        const isRecipe = editor === 'recipe';
        const id = isRecipe ? 'aedb763f-4093-57d4-a1d3-6e7683dfef48' : 'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d';
        const path = `/${editor}s/${id}`;
        const revision = isRecipe ? RECIPE_REVISION : MEAL_REVISION;
        const item = createMealItem(fixtureUuid('oats'), id, 'Oats', TEST_IMAGE_URLS[0]);
        const entry = isRecipe
            ? {
                  ...createOwnedRecipe(),
                  steps: [{ id: fixtureUuid('step'), stepNumber: 1, instruction: 'Mix the oats.', ingredients: [item] }],
              }
            : createMeal(id, '2026-04-19T18:00:00Z', [item]);
        const revisions: Array<string | null> = [];
        await page.route(
            url => url.pathname === `/api/v1${path}`,
            async route => {
                if (route.request().method() === 'PATCH') {
                    revisions.push(new URL(route.request().url()).searchParams.get('expectedRevision'));
                    await route.fulfill({ status: EDIT_CONFLICT_STATUS, json: { error: isRecipe ? 'Recipe.Changed' : 'Meal.Changed' } });
                    return;
                }
                await route.fulfill({ json: { ...entry, revision } });
            },
        );
        await page.goto(`${path}/edit`);
        if (!isRecipe) {
            await page.getByText('Photo, note and fullness', { exact: true }).click();
        }
        const field = page.getByRole('textbox', { name: isRecipe ? 'Name' : 'Note', exact: true });
        const draft = isRecipe ? 'Berry oats' : 'After training';
        await field.fill(draft);
        await page
            .getByRole('button', { name: isRecipe ? 'Save changes' : 'Save', exact: true })
            .last()
            .click();

        const alert = page.getByRole('alert').filter({ hasText: 'Your edits are still here.' });
        await expect(alert).toBeVisible();
        await expect(field).toHaveValue(draft);
        expect(revisions).toEqual([revision]);
        if (isRecipe) {
            for (const theme of ['ocean', 'leaf', 'dark']) {
                await page.locator('html').evaluate((root, value) => {
                    root.setAttribute('data-theme', value);
                }, theme);
                const check = await new AxeBuilder({ page }).include('.recipe-manage__error').withRules(['color-contrast']).analyze();
                expect(check.violations, theme).toEqual([]);
                expect(
                    check.passes.map(result => result.id),
                    theme,
                ).toContain('color-contrast');
            }
        }
    });
}

test.describe('meal editing regression', () => {
    for (const width of MEAL_EDIT_VIEWPORTS) {
        test(`failed save preserves edits and retry round-trips the meal at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            const state = await mockEditableMealAsync(page);
            await page.goto('/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d/edit');
            await editMealAmountAsync(page, '175.5');
            await expect(page.getByRole('button', { name: 'Edit manual item' })).toContainText('175.5 kcal');
            await page.getByText('Photo, note and fullness', { exact: true }).click();
            const note = page.getByRole('textbox', { name: 'Note', exact: true });
            await note.fill('Lunch after training');
            const save = page.getByRole('button', { name: 'Save', exact: true });
            await save.click();
            await expect(page.getByText('Temporary meal save failure', { exact: true })).toBeVisible();
            await expect(page).toHaveURL(/\/meals\/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d\/edit$/);
            await expect(note).toHaveValue('Lunch after training');
            await save.click();
            await expect.poll(() => state.writes.length).toBe(2);
            await expect(save).toBeDisabled();
            await expect(page.locator('fd-page-header')).toHaveAttribute('inert', '');
            state.releaseSave();
            await expect(page).toHaveURL(/\/meals$/);
            expect(state.writes).toHaveLength(2);
            expect(state.writes[0]).toEqual(state.writes[1]);
            expect(state.writes[1]).toMatchObject({
                comment: 'Lunch after training',
                date: '2026-04-19T18:00:00.000Z',
                isNutritionAutoCalculated: true,
                items: [{ productId: fixtureUuid('editable-product'), amount: 175.5, origin: 'Manual' }],
            });
            await page.goto('/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d/edit');
            await expect(note).toHaveValue('Lunch after training');
            await page.getByRole('button', { name: /Edit manual item/ }).click();
            await expect(page.getByRole('dialog').getByRole('spinbutton', { name: 'Amount' })).toHaveValue('175.5');
            await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
            await page.locator('fd-page-header').getByRole('button', { name: 'Cancel', exact: true }).click();
            await expect(page).toHaveURL(/\/meals$/);
            expect(state.writes).toHaveLength(2);
        });

        test(`cancel protects item-dialog edits and discard does not save at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            const state = await mockEditableMealAsync(page);
            await page.goto('/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d/edit');
            await editMealAmountAsync(page, '250');
            const cancel = page.locator('fd-page-header').getByRole('button', { name: 'Cancel', exact: true });
            await cancel.click();
            const confirmation = page.getByRole('dialog', { name: 'Unsaved changes', exact: true });
            await expect(confirmation).toContainText('Unsaved changes');
            await confirmation.getByRole('button', { name: 'Stay on page', exact: true }).click();
            await expect(page).toHaveURL(/\/meals\/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d\/edit$/);
            await page.getByRole('button', { name: /Edit manual item/ }).click();
            await expect(page.getByRole('dialog').getByRole('spinbutton', { name: 'Amount' })).toHaveValue('250');
            await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
            await cancel.click();
            await confirmation.getByRole('button', { name: "Don't save", exact: true }).click();
            await expect(page).toHaveURL(/\/meals$/);
            expect(state.writes).toEqual([]);
            await page.goto('/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d/edit');
            await page.getByRole('button', { name: /Edit manual item/ }).click();
            await expect(page.getByRole('dialog').getByRole('spinbutton', { name: 'Amount' })).toHaveValue('100');
        });
    }
});

async function editMealAmountAsync(page: Page, amount: string): Promise<void> {
    await page.getByRole('button', { name: /Edit manual item/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton', { name: 'Amount' }).fill('0');
    await expect(dialog.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
    await dialog.getByRole('spinbutton', { name: 'Amount' }).fill(amount);
    await expectDialogInputFocusRingAsync(dialog);
    await dialog.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(dialog).toHaveCount(0);
}

async function mockEditableMealAsync(page: Page): Promise<{ writes: unknown[]; releaseSave: () => void }> {
    await mockEditorSessionAsync(page);
    let releaseSave = (): void => {
        /* Assigned by the pending save promise below. */
    };
    const pendingSave = new Promise<void>(resolve => {
        releaseSave = resolve;
    });
    const state = { writes: [] as unknown[], releaseSave };
    let item = createMealItem('editable', 'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', 'Carrots', TEST_IMAGE_URLS[0]);
    let meal = createMeal('e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', '2026-04-19T18:00:00Z', [item]);
    await page.route('**/api/v1/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d**', async route => {
        if (route.request().method() === 'PATCH') {
            expect(new URL(route.request().url()).searchParams.get('expectedRevision')).toBe(MEAL_REVISION);
            const body = route.request().postDataJSON() as { comment: string; items: Array<{ amount: number }> };
            state.writes.push(body);
            if (state.writes.length === 1) {
                await route.fulfill({ status: 500, json: { message: 'Temporary meal save failure' } });
                return;
            }
            await pendingSave;
            item = { ...item, amount: requiredItem(body.items, 0).amount };
            meal = { ...meal, comment: body.comment, items: [item] };
        }
        await route.fulfill({ json: { ...meal, revision: MEAL_REVISION } });
    });
    return state;
}

const MEAL_DIALOG_VIEWPORTS = [MEAL_EDIT_MOBILE_WIDTH, MEAL_EDIT_DESKTOP_WIDTH];
const MEAL_DIALOG_ITEM_COUNT = 7;
const MEAL_DIALOG_PREVIEW_COUNT = 5;
const MEAL_DIALOG_MACRO_COUNT = 4;

test.describe('meal detail and gallery regression', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`separate photo navigation and expandable details at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const meal = createMeal(
                'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                '2026-05-07T20:40:00Z',
                Array.from({ length: MEAL_DIALOG_ITEM_COUNT }, (_, i) =>
                    createMealItem(
                        `item-${i}`,
                        'e09f5f5f-a5d9-5af4-8045-2946ea17eb0d',
                        `Ingredient ${i + 1}`,
                        requiredItem(TEST_IMAGE_URLS, i % TEST_IMAGE_URLS.length),
                    ),
                ),
            );
            await page.route('**/api/v1/meals/e09f5f5f-a5d9-5af4-8045-2946ea17eb0d', async route => route.fulfill({ json: meal }));
            await page.route('**/api/v1/meals/overview**', async route =>
                route.fulfill({
                    json: {
                        allMeals: { data: [meal], page: 1, limit: 20, totalPages: 1, totalItems: 1 },
                        favoriteItems: [],
                        favoriteTotalCount: 0,
                    },
                }),
            );
            await page.goto('/meals');
            const card = page.locator('fd-meal-card').first();
            await card.locator('.entity-card__thumb').press('Enter');
            const gallery = page.locator('fd-ui-image-preview-dialog');
            await expect(gallery).toBeVisible();
            await expect(page.locator('fd-meal-detail')).toHaveCount(0);
            await expect(gallery.locator('.fd-ui-image-preview-dialog__image')).toHaveCount(1);
            await gallery.getByRole('button', { name: 'Next photo' }).click();
            await expect(gallery).toContainText('2 / 4');
            await gallery.press('ArrowLeft');
            await expect(gallery).toContainText('1 / 4');
            await expect(gallery.locator('.fd-ui-image-preview-dialog__image')).toBeVisible();
            await expect
                .poll(async () =>
                    gallery.locator('.fd-ui-image-preview-dialog__image').evaluate(image => (image as HTMLImageElement).naturalWidth),
                )
                .toBeGreaterThan(0);
            await expect
                .poll(async () => gallery.locator('.fd-ui-dialog__body').evaluate(el => el.scrollHeight <= el.clientHeight + 1))
                .toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`gallery-${width}.png`) });
            await page.keyboard.press('Escape');
            await expect(gallery).toHaveCount(0);
            await card.locator('.diary-open').click();
            const detail = page.locator('fd-meal-detail');
            await expect(detail).toBeVisible();
            await expect(detail.locator('.meal-detail__list-row')).toHaveCount(MEAL_DIALOG_PREVIEW_COUNT);
            const expand = detail.getByRole('button', { name: /Show 2 more/ });
            await expand.click();
            await expect(detail.locator('.meal-detail__list-row')).toHaveCount(MEAL_DIALOG_ITEM_COUNT);
            await detail.getByRole('button', { name: /^Hide/ }).click();
            await expect(detail.locator('.meal-detail__list-row')).toHaveCount(MEAL_DIALOG_PREVIEW_COUNT);
            await page.screenshot({ path: testInfo.outputPath(`summary-${width}.png`) });
            await expect(detail.getByRole('tab')).toHaveCount(0);
            await expect(detail.locator('.meal-detail__macro-summary dd')).toHaveCount(MEAL_DIALOG_MACRO_COUNT);
            await expect(detail.locator('input')).toHaveCount(0);
            expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`nutrients-${width}.png`) });
            await page.keyboard.press('Escape');
            await expect(detail).toHaveCount(0);
        });
    }
});

async function mockSingleMealRepeatAsync(page: Page): Promise<{
    sourceId: string;
    riceId: string;
    timestamp: string;
    submissions: unknown[];
    undos: unknown[];
}> {
    const sourceId = fixtureUuid('original-dinner');
    const riceId = fixtureUuid('rice-portion');
    const copyId = fixtureUuid('copied-dinner');
    const timestamp = '2026-05-07T18:30:00.000Z';
    const rice = createMealItem(riceId, sourceId, 'Rice', TEST_IMAGE_URLS[0]);
    const carrots = createMealItem(fixtureUuid('carrots-portion'), sourceId, 'Carrots', TEST_IMAGE_URLS[1]);
    const source = { ...createMeal(sourceId, timestamp, [rice, carrots]), totalCalories: 200, revision: sourceId };
    const copy = {
        ...createMeal(copyId, timestamp, [{ ...rice, id: fixtureUuid('rice-copy'), mealId: copyId, amount: 50 }]),
        totalCalories: 50,
        revision: copyId,
    };
    let copied = false;
    const submissions: unknown[] = [];
    const undos: unknown[] = [];
    await page.route('**/api/v1/meals/overview**', async route => {
        const data = copied ? [source, copy] : [source];
        const totalCalories = data.reduce((sum, meal) => sum + meal.totalCalories, 0);
        await route.fulfill({
            json: {
                ...createMealsOverview(),
                allMeals: { data, totalItems: data.length, totalPages: 1, page: 1, limit: 20 },
                daySummaries: [
                    {
                        date: '2026-05-07',
                        mealCount: data.length,
                        totalCalories,
                        calorieGoal: 2200,
                        totalProteins: 20,
                        totalFats: 10,
                        totalCarbs: 30,
                        totalFiber: 4,
                        proteinGoal: 120,
                        fatGoal: 70,
                        carbGoal: 260,
                        fiberGoal: 30,
                    },
                ],
            },
        });
    });
    await page.route(`**/api/v1/meals/${sourceId}/repeat-selection`, async route => {
        submissions.push(route.request().postDataJSON());
        copied = true;
        await route.fulfill(repeatDayResponse);
    });
    await page.route('**/api/v1/meals/repeat-day/undo', async route => {
        undos.push(route.request().postDataJSON());
        copied = false;
        await route.fulfill({ json: { count: 1 } });
    });
    return { sourceId, riceId, timestamp, submissions, undos };
}

test.describe('diary single meal repeat', () => {
    test.use({ timezoneId: 'UTC' });
    test('keeps the Russian draft and daily balance when switching views on a narrow screen', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: MEAL_EDIT_MOBILE_WIDTH, height: 900 });
        await page.clock.setFixedTime(new Date('2026-05-07T22:00:00Z'));
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.addInitScript(() => {
            localStorage.setItem('fd_language', 'ru');
        });
        const user = { ...createUser(), language: 'ru', theme: 'ocean', uiStyle: 'classic' };
        await page.route('**/api/v1/users/info', async route => route.fulfill(jsonResponse(user)));
        await page.route('**/api/v1/users/overview', async route => route.fulfill(jsonResponse({ ...createUserOverview(), user })));
        await page.route('**/api/v1/auth/session', async route =>
            route.fulfill(jsonResponse({ sessionId: '00000000-0000-4000-8000-000000000002', roles: ['User'], user })),
        );
        const { submissions } = await mockSingleMealRepeatAsync(page);
        await page.goto('/meals');
        await page.locator('fd-meal-list-day fd-meal-card .diary-open').click();
        const details = page.locator('fd-meal-detail');
        const open = details.getByRole('button', { name: 'Повторить', exact: true });
        await open.click();
        const repeat = details.locator('fd-meal-repeat-dialog');
        await expect(repeat.getByRole('button', { name: 'Добавить ещё', exact: true })).toBeEnabled();
        await repeat.locator('fd-ui-checkbox label').filter({ hasText: 'Carrots' }).click();
        await repeat.locator('fd-ui-input input').fill('75');
        await repeat.getByRole('button', { name: 'Подробности' }).click();
        await open.click();
        await expect(repeat.locator('fd-ui-input input')).toHaveValue('75');
        const balance = repeat.getByRole('button', { name: /Останется 1\s?925 ккал/u });
        await balance.click();
        await expect(balance).toHaveAttribute('aria-expanded', 'true');
        const fiber = repeat.getByText('Ещё 24,5 г', { exact: true });
        await expect(fiber).toBeInViewport();
        await page.screenshot({ path: testInfo.outputPath('meal-balance-ru.png') });
        const narrowWidth = 320;
        await page.setViewportSize({ width: narrowWidth, height: 700 });
        const body = repeat.locator('.fd-ui-dialog__body');
        await expect.poll(async () => body.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        await repeat.getByRole('button', { name: 'Подробности' }).click();
        await page.screenshot({ path: testInfo.outputPath('details-narrow-ru.png') });
        await open.click();
        await page.screenshot({ path: testInfo.outputPath('repeat-narrow-ru.png') });
        expect(submissions).toHaveLength(0);
    });
});

test.describe('diary single meal repeat and undo', () => {
    test.use({ timezoneId: 'UTC' });
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`repeats a selection from meal details and undoes only the new meal at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await page.clock.setFixedTime(new Date('2026-05-07T22:00:00Z'));
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const { sourceId, riceId, timestamp, submissions, undos } = await mockSingleMealRepeatAsync(page);
            await page.goto('/meals');
            const meals = page.locator('fd-meal-list-day fd-meal-card');
            await expect(meals).toHaveCount(1);
            await meals.locator('.diary-open').click();
            const details = page.locator('fd-meal-detail');
            await details.getByRole('button', { name: 'Repeat meal', exact: true }).click();
            const repeat = details.locator('fd-meal-repeat-dialog');
            await repeat.getByRole('button', { name: '×0.5', exact: true }).click();
            await repeat.locator('fd-ui-checkbox label').filter({ hasText: 'Carrots' }).click();
            await expect(repeat.getByRole('checkbox', { name: 'Carrots' })).not.toBeChecked();
            await expect(repeat.locator('fd-meal-repeat-items input[aria-label^="Rice"]')).toHaveValue('50');
            await expect(repeat.getByRole('button', { name: 'Log meal', exact: true })).toBeEnabled();
            expect(submissions).toHaveLength(0);
            await page.screenshot({ path: testInfo.outputPath(`partial-repeat-${width}.png`) });
            await repeat.getByRole('button', { name: 'Log meal', exact: true }).click();
            await expect(details).toHaveCount(0);
            await expect(meals).toHaveCount(2);
            expect(submissions).toEqual([
                {
                    targetDate: timestamp,
                    expectedRevision: sourceId,
                    timeZoneId: 'UTC',
                    mealType: 'DINNER',
                    servings: 1,
                    items: [{ id: riceId, amount: 50 }],
                    allowDuplicate: false,
                },
            ]);
            await page.getByRole('button', { name: 'Undo', exact: true }).click();
            await expect(meals).toHaveCount(1);
            await expect(meals).toContainText('Carrots');
            expect(undos).toEqual([{ undoToken: 'one-batch' }]);
        });
    }
});

function createRecipeRedesignFixtures(): {
    recipe: Record<string, unknown>;
    favorite: RecipeFavorite;
} {
    const recipe = {
        ...createOwnedRecipe(),
        imageUrl: TEST_IMAGE_URLS[0],
        isFavorite: true,
        favoriteRecipeId: '9149c4f9-2581-5576-9636-b6c8f30bb2fe',
        steps: [
            {
                id: '3c2a8ca2-4faa-5645-b122-9f35ebbfc15d',
                stepNumber: 1,
                instruction: 'Mix and roast.',
                imageUrl: TEST_IMAGE_URLS[1],
                ingredients: Array.from({ length: MEAL_DIALOG_ITEM_COUNT }, (_, index) => ({
                    id: `i-${index}`,
                    amount: 100,
                    productName: `Ingredient ${index + 1}`,
                    productBaseUnit: 'G',
                })),
            },
        ],
    };
    const favorite = {
        id: '9149c4f9-2581-5576-9636-b6c8f30bb2fe',
        recipeId: 'aedb763f-4093-57d4-a1d3-6e7683dfef48',
        recipeName: 'Roasted vegetable bowl',
        name: null,
        createdAtUtc: '2026-07-01T10:00:00.000Z',
        imageUrl: TEST_IMAGE_URLS[0],
        servings: 2,
        servingRevision: 'roasted-bowl-revision',
        preferredServings: 1.5,
        cookedWeightGrams: 400,
        totalCalories: 640,
        totalProteins: 24,
        totalFats: 18,
        totalCarbs: 92,
        totalFiber: 16,
        ingredientCount: 7,
        ingredientNames: ['Rice', 'Carrots'],
    };
    return { recipe, favorite };
}

async function mockRecipeDetailAsync(page: Page, recipe: Record<string, unknown>): Promise<void> {
    await page.route(
        url => url.pathname === '/api/v1/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48',
        async route => route.fulfill({ json: recipe }),
    );
}

async function verifyRecipeSummaryAsync(page: Page, detail: Locator): Promise<void> {
    await expect(detail.getByRole('radio', { name: 'My portion', exact: true })).toBeChecked();
    await detail.getByRole('radio', { name: 'Ingredients', exact: true }).click();
    const summary = detail.locator('fd-recipe-detail-summary');
    const about = summary.locator('summary');
    await about.click();
    const qualityHelp = detail.getByRole('button', { name: 'How healthiness is calculated', exact: true });
    await qualityHelp.click();
    await expect(page.getByRole('tooltip')).toContainText('A rough score from 0 to 100');
    await expect(qualityHelp).toHaveAttribute('aria-describedby', /fd-ui-hint-/u);
    await expect(detail.locator('.nutrient-badges__explanation')).toHaveCount(0);
    await qualityHelp.click();
    await expect(summary.locator('details dl dd')).toHaveCount(MEAL_DIALOG_MACRO_COUNT);
    await about.click();
    await expect(detail.locator('.recipe-detail__list-row')).toHaveCount(MEAL_DIALOG_ITEM_COUNT);
    await expect(detail).toContainText('Ingredient 1');
    await expect(detail).toContainText('Ingredient 7');
    const quantities = detail.locator('.recipe-detail__list-row strong');
    await expect(quantities.first()).toContainText('100');
    await detail.locator('.portion-control button').last().click();
    await expect(quantities.first()).toContainText('150');
    await expect(detail.locator('.recipe-summary__kcal')).toHaveText('320');
    const pantry = detail.locator('fd-recipe-detail-ingredient-preview fd-ui-checkbox').first();
    await pantry.locator('label').click();
    await expect(pantry.locator('input')).toBeChecked();
    expect(await detail.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
}

type RecipeFavorite = FavoriteRecipeHttpResponse & { id: string; recipeId: string };
type RecipeFavoriteState = {
    writes: Array<{ method: string; path: string; recipeId?: string }>;
    removed: boolean;
    pageRequests: number;
};
const RECIPE_FAVORITES_PATH = '/api/v1/favorite-recipes';
const RESTORED_FAVORITE_ID = fixtureUuid('restored-recipe-favorite');

async function mockRecipeFavoritesAsync(page: Page, initial: RecipeFavorite): Promise<RecipeFavoriteState> {
    let favorite = initial;
    const state: RecipeFavoriteState = { removed: false, pageRequests: 0, writes: [] };
    await page.route('**/api/v1/favorite-recipes**', async route => {
        const request = route.request();
        const method = request.method();
        const path = new URL(request.url()).pathname;
        if (method === 'GET' && path === `${RECIPE_FAVORITES_PATH}/page`) {
            state.pageRequests++;
            const data = state.removed ? [] : [favorite];
            const result = { data, page: 1, limit: 10, totalPages: 1, totalItems: data.length };
            await route.fulfill(jsonFixture(fixtureContract, method, path, result));
        } else if (method === 'DELETE') {
            state.writes.push({ method, path });
            fixtureContract.assertResponse(method, path, HTTP_NO_CONTENT_STATUS, undefined);
            state.removed = true;
            await route.fulfill({ status: HTTP_NO_CONTENT_STATUS });
        } else if (method === 'POST') {
            const body = fixtureContract.assertSchema(
                'AddFavoriteRecipeHttpRequest',
                request.postDataJSON() as AddFavoriteRecipeHttpRequest,
            );
            expect(body).toMatchObject({ preferredServings: 1.5, expectedServingRevision: 'roasted-bowl-revision' });
            state.writes.push({ method, path, recipeId: body.recipeId });
            state.removed = false;
            favorite = {
                ...favorite,
                id: favorite.id === initial.id ? RESTORED_FAVORITE_ID : fixtureUuid('twice-restored-recipe-favorite'),
            };
            await route.fulfill(jsonFixture(fixtureContract, method, path, favorite));
        } else if (method === 'GET' && path === `${RECIPE_FAVORITES_PATH}/check/${favorite.recipeId}`) {
            await route.fulfill(jsonFixture(fixtureContract, method, path, !state.removed));
        } else {
            throw new Error(`Unexpected favorite recipe request: ${method} ${path}`);
        }
    });
    await page.route('**/api/v1/favorite-recipes/lookup**', async route => {
        const request = route.request();
        const requested = new URL(request.url()).searchParams.getAll('recipeIds');
        const matches = !state.removed && requested.includes(favorite.recipeId) ? [{ id: favorite.id, recipeId: favorite.recipeId }] : [];
        await route.fulfill(jsonFixture(fixtureContract, 'GET', request.url(), matches));
    });
    return state;
}

function recipeOverviewGate(): { release: () => void; pending: Promise<void> } {
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    return { release, pending };
}

async function openRecipeOverviewAsync(
    page: Page,
    recipe: Record<string, unknown>,
    state: RecipeFavoriteState,
): Promise<{ refresh: ReturnType<typeof recipeOverviewGate>; requests: string[] }> {
    const initial = recipeOverviewGate();
    const refresh = recipeOverviewGate();
    const requests: string[] = [];
    await page.route('**/api/v1/recipes/overview**', async route => {
        const scope = new URL(route.request().url()).searchParams.get('scope') ?? 'mine';
        requests.push(scope);
        await (scope === 'favorites' ? refresh : initial).pending;
        await route.fulfill({
            json: {
                recentItems: [],
                allRecipes: { data: [recipe], page: 1, limit: 10, totalPages: 1, totalItems: 1 },
                favoriteItems: [],
                mineTotalCount: 1,
                favoriteTotalCount: state.removed ? 0 : 1,
            },
        });
    });
    await mockRecipeDetailAsync(page, recipe);
    try {
        await page.goto('/recipes', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('fd-recipe-library-card-skeleton').first()).toBeVisible();
    } finally {
        initial.release();
    }
    return { refresh, requests };
}

test.describe('recipe redesign regression', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`recipe summary, cooking, photos and favorite undo at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const fixtures = createRecipeRedesignFixtures();
            const recipe = fixtures.recipe;
            const state = await mockRecipeFavoritesAsync(page, fixtures.favorite);
            const { refresh, requests } = await openRecipeOverviewAsync(page, recipe, state);
            const card = page.locator('fd-recipe-library-card').first();
            await expect(card).toContainText('Roasted vegetable bowl');
            await expect(card).toContainText('45 min');
            await expect(card.locator('.energy strong')).toHaveText('320');
            await expect(card).not.toContainText('Ingredient 1');
            await expect(card.getByRole('button', { name: 'Add to meal', exact: true })).toBeVisible();
            expect(state.pageRequests).toBe(0);
            await card.locator('button.preview').press('Enter');
            const gallery = page.locator('fd-ui-image-preview-dialog');
            await expect(gallery).toContainText('1 / 2');
            await gallery.press('ArrowRight');
            await expect(gallery).toContainText('2 / 2');
            await page.keyboard.press('Escape');
            await card.locator('button.title').click();
            const detail = page.locator('fd-recipe-detail');
            await verifyRecipeSummaryAsync(page, detail);
            await page.screenshot({ path: testInfo.outputPath(`recipe-summary-${width}.png`) });
            await detail.getByRole('radio', { name: 'Cook', exact: true }).click();
            const checklist = detail.locator('fd-recipe-cooking-checklist');
            await expect(checklist).toContainText('Mix and roast.');
            await checklist.locator('fd-ui-checkbox label').click();
            await expect(checklist.locator('fd-ui-checkbox input')).toBeChecked();
            await detail.getByRole('radio', { name: 'Ingredients', exact: true }).click();
            await expect(detail.locator('fd-recipe-detail-ingredient-preview input').first()).toBeChecked();
            await page.keyboard.press('Escape');
            await expect(detail).toHaveCount(0);
            try {
                await page.locator('.recipe-toolbar').getByRole('radio').nth(1).click();
                await expect(page.locator('.recipe-region').getByRole('status', { name: 'Loading' })).toBeVisible();
                await expect(page.locator('.recipe-region .fd-ui-card__content')).toHaveAttribute('inert', '');
                await expect(page.locator('fd-recipe-library-card-skeleton').first()).toBeVisible();
            } finally {
                refresh.release();
            }
            await expect(page.locator('.recipe-region [aria-busy="true"]')).toHaveCount(0);
            await expect(card).toBeVisible();
            expect(requests).toEqual(['mine', 'favorites']);
            await page.locator('.recipe-favorites button').click();
            const picker = favoriteFoodsDialog(page);
            await expectFavoritesTabAsync(picker, 'Recipes');
            const row = picker.getByRole('article').filter({ hasText: 'Roasted vegetable bowl' });
            await expect(row.locator('img')).toHaveAttribute('src', TEST_IMAGE_URLS[0]);
            await expect(row).toContainText('My portion');
            await expect(row).toContainText('300 g');
            await row.locator('.food').click();
            await expect(row).toContainText('Rice, Carrots');
            await row.getByRole('button', { name: 'In grams', exact: true }).click();
            await expect(row.locator('.stepper input')).toHaveValue('300');
            await row.locator('.food').click();
            const remove = row.getByRole('button', { name: 'Remove from favorites Roasted vegetable bowl', exact: true });
            const undo = picker.getByRole('button', { name: 'Undo', exact: true });
            for (const id of [fixtures.favorite.id, RESTORED_FAVORITE_ID]) {
                await remove.click();
                await expect(undo).toBeVisible();
                expect(state.writes.at(-1)).toEqual({ method: 'DELETE', path: `${RECIPE_FAVORITES_PATH}/${id}` });
                await undo.click();
                await expect(remove).toBeVisible();
                await expect(remove).toBeEnabled();
                expect(state.writes.at(-1)).toEqual({ method: 'POST', path: RECIPE_FAVORITES_PATH, recipeId: recipe['id'] });
            }
            expect(state.writes.map(write => write.method)).toEqual(['DELETE', 'POST', 'DELETE', 'POST']);
            expect(state.pageRequests).toBe(1 + state.writes.length);
            expect(await picker.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`recipe-favorites-${width}.png`) });
            await page.keyboard.press('Escape');
        });
    }
});

async function expectCatalogProductAsync(card: Locator): Promise<void> {
    await expect(card).toContainText('Greek yogurt');
    await expect(card.locator('.product-catalog__calories-value')).toHaveText('95');
    await expect(card.locator('.product-catalog__basis')).toContainText('100 g');
    await expect(card.getByRole('button', { name: /Add to meal, Greek yogurt/u })).toBeVisible();
    await expect(card).not.toContainText('To diary');
}

const YOGURT_DEFAULT_PORTION = 100;
const YOGURT_SAVED_PORTION = 150;
const YOGURT_PAGE_REQUESTS = 5;

async function mockFavoriteDayBalanceAsync(page: Page): Promise<void> {
    const date = '2026-12-27';
    await page.clock.setFixedTime(new Date(`${date}T12:00:00Z`));
    const summary = {
        nutrition: [
            {
                dateFrom: `${date}T00:00:00Z`,
                dateTo: `${date}T23:59:59Z`,
                totalCalories: 1550,
                totalProteins: 96,
                totalFats: 50,
                totalCarbs: 140,
                totalFiber: 15,
                averageProteins: 96,
                averageFats: 50,
                averageCarbs: 140,
                averageFiber: 15,
            },
        ],
        days: [{ date, calorieGoal: 2000, proteinGoal: 120, fatGoal: 70, carbGoal: 230, waterByTimeMl: [0, 0, 0, 0, 0], meals: [] }],
        weight: [],
        waist: [],
    };
    await page.route('**/api/v1/statistics/summary**', async route =>
        route.fulfill(jsonFixture(fixtureContract, 'GET', route.request().url(), summary)),
    );
}

async function mockProductFavoritesAsync(page: Page): Promise<{ requests: number }> {
    const product = { ...createOwnedProduct(), isFavorite: true, favoriteProductId: fixtureUuid('yogurt-favorite') };
    let favorite = {
        ...product,
        id: product.favoriteProductId,
        productId: 'bd8133e3-7167-5e38-9214-f975aac717db',
        productName: 'Greek yogurt',
        createdAtUtc: '2026-04-19T00:00:00Z',
        name: null,
        preferredPortionAmount: YOGURT_SAVED_PORTION,
        hasPreferredPortion: true,
        measurementRevision: 3,
    };
    let removed = false;
    const state = { requests: 0 };
    await page.route('**/api/v1/products/overview**', async route => {
        expect(new URL(route.request().url()).searchParams.get('favoriteLimit')).toBe('0');
        await route.fulfill({
            json: {
                recentItems: [],
                allProducts: { data: [product], page: 1, limit: 10, totalPages: 1, totalItems: 1 },
                favoriteItems: [],
                favoriteTotalCount: removed ? 0 : 1,
            },
        });
    });
    await page.route('**/api/v1/products/bd8133e3-7167-5e38-9214-f975aac717db', async route => route.fulfill({ json: product }));
    await page.route('**/api/v1/favorite-products**', async route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/page')) {
            state.requests++;
            expect(url.searchParams.get('limit')).toBe('10');
            await route.fulfill({
                json: { data: removed ? [] : [favorite], page: 1, limit: 10, totalPages: 1, totalItems: removed ? 0 : 1 },
            });
        } else if (route.request().method() === 'PUT') {
            expect(url.pathname).toBe(`/api/v1/favorite-products/${favorite.id}`);
            const reset = favorite.hasPreferredPortion;
            expect(route.request().postDataJSON()).toMatchObject({
                expectedMeasurementRevision: favorite.measurementRevision,
                preserveName: true,
                ...(reset ? { resetPreferredPortion: true } : { preferredPortionAmount: YOGURT_SAVED_PORTION }),
            });
            expect(route.request().postDataJSON()).not.toHaveProperty(reset ? 'preferredPortionAmount' : 'resetPreferredPortion');
            favorite = {
                ...favorite,
                preferredPortionAmount: reset ? YOGURT_DEFAULT_PORTION : YOGURT_SAVED_PORTION,
                hasPreferredPortion: !reset,
            };
            await route.fulfill({ json: favorite });
        } else if (route.request().method() === 'DELETE') {
            removed = true;
            await route.fulfill({ status: 204 });
        } else if (route.request().method() === 'POST') {
            expect(route.request().postDataJSON()).toMatchObject({
                productId: favorite.productId,
                preferredPortionAmount: YOGURT_SAVED_PORTION,
                expectedMeasurementRevision: favorite.measurementRevision,
            });
            removed = false;
            favorite = { ...favorite, id: fixtureUuid('restored-yogurt-favorite') };
            await route.fulfill({ json: favorite });
        } else {
            await route.fulfill({ json: true });
        }
    });
    return state;
}

test.describe('product redesign regression', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`product details and favorite undo at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await mockFavoriteDayBalanceAsync(page);
            const state = await mockProductFavoritesAsync(page);
            await page.goto('/products');
            const card = page.locator('.product-catalog__row').first();
            await expectCatalogProductAsync(card);
            expect(state.requests).toBe(0);
            await expect(card.locator('fd-product-thumbnail fd-ui-icon')).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath(`products-${width}.png`) });
            await card.locator('.product-catalog__open').click();
            const detail = page.locator('fd-product-detail');
            await expect(detail.getByRole('tab')).toHaveCount(0);
            await expect(detail.locator('.portion__macros dd')).toHaveCount(MEAL_DIALOG_MACRO_COUNT);
            await detail.locator('summary').click();
            await expect(detail.locator('.product-detail__macro-summary dd')).toHaveCount(MEAL_DIALOG_MACRO_COUNT + 1);
            await expect(detail).toContainText('100');
            await page.screenshot({ path: testInfo.outputPath(`product-detail-${width}.png`) });
            await page.keyboard.press('Escape');
            await page.getByRole('radio', { name: 'Favorites 1', exact: true }).click();
            await page.getByRole('button', { name: 'Saved portions' }).click();
            const picker = favoriteFoodsDialog(page);
            await expectFavoritesTabAsync(picker, 'Products');
            const row = picker.getByRole('article').filter({ hasText: 'Greek yogurt' });
            const remove = row.getByRole('button', { name: 'Remove from favorites Greek yogurt', exact: true });
            await expect(row).toContainText('My portion');
            await expect(row.locator('.food .fallback')).toBeVisible();
            await remove.click();
            const undo = picker.getByRole('button', { name: 'Undo', exact: true });
            await expect(undo).toBeVisible();
            await undo.click();
            await expect(remove).toBeVisible();
            await expect(row.locator('.amount')).toContainText('150 g');
            await row.locator('.food').click();
            await row.getByRole('button', { name: 'Reset', exact: true }).click();
            await expect(row).toContainText('Default portion');
            await expect(row.locator('.amount')).toContainText('100 g');
            await row.locator('.food').click();
            await row.getByRole('button', { name: '150 g', exact: true }).click();
            await expect(row).toContainText('Just this time');
            await expect(picker.locator('.summary .macros')).toContainText('Remaining 308 kcal');
            await row.getByRole('button', { name: 'Remember', exact: true }).click();
            await expect(row).toContainText('My portion');
            await expect(row.locator('.amount')).toContainText('150 g');
            await expect(picker.getByRole('button', { name: /Add to draft/ })).toBeEnabled();
            expect(state.requests).toBe(YOGURT_PAGE_REQUESTS);
            expect(await picker.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`product-favorites-${width}.png`) });
        });
    }
});

test.describe('product form visual regression', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`nutrition entry at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const errors: string[] = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto('/products/add');
            const form = page.locator('fd-product-manage-form');
            await expect(form).toBeVisible();
            await expect(form.locator('fd-nutrition-editor fd-ui-input')).toHaveCount(PRODUCT_NUTRIENT_FIELD_COUNT);
            await expect(form.locator('.nutrition-editor__macro-bar')).toBeHidden();
            await expect(form.locator('.image-upload-field__hint')).toBeHidden();
            const additional = form.locator('details.product-manage__additional');
            await expect(additional).not.toHaveAttribute('open');
            await expect(form.getByRole('button', { name: 'Visibility · Only me' })).toBeVisible();
            await additional.locator('summary').click();
            await expect(additional.getByRole('textbox', { name: 'Private note' })).toBeVisible();
            await expect(form.locator('fd-page-header fd-ui-button[icon="save"]')).toHaveCount(0);
            const description = additional.getByRole('textbox', { name: 'Description', exact: true });
            const initialHeight = await description.evaluate(element => element.clientHeight);
            const twoLineHeight = await description.evaluate(
                element => Math.ceil(Number.parseFloat(getComputedStyle(element).lineHeight)) * 2,
            );
            expect(initialHeight).toBeLessThanOrEqual(twoLineHeight + 1);
            await description.fill(Array.from({ length: 12 }, () => 'Product description').join('\n'));
            await expect.poll(async () => description.evaluate(element => element.clientHeight)).toBeGreaterThan(initialHeight);
            await description.fill('');
            await expect.poll(async () => description.evaluate(element => element.clientHeight)).toBe(initialHeight);
            await additional.locator('summary').click();
            await expect(description).toBeHidden();
            const calories = form.locator('.nutrition-editor__input--calories input');
            await expect(calories).toHaveAttribute('placeholder', '—');
            await expect(calories).toHaveValue('');
            await calories.fill('0');
            await calories.blur();
            await form.locator('.nutrition-editor__input--proteins input').fill('10');
            const serving = form.locator('fd-product-nutrition-editor .portion');
            await expect(serving).toContainText('Per 100 g serving');
            await expect(serving.getByText('10 g', { exact: true })).toBeVisible();
            await expect(serving.locator('.portion__kcal strong')).toHaveText('0');
            await page.screenshot({ path: testInfo.outputPath(`product-form-${width}.png`), fullPage: true });
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            expect(errors).toEqual([]);
        });
    }
});

async function mockProductCreationAsync(page: Page, options: { failFirst?: boolean } = {}): Promise<CreateProductHttpRequest[]> {
    const payloads: CreateProductHttpRequest[] = [];
    await page.route(/\/api\/v1\/products\/?(?:\?|$)/u, async route => {
        const request = route.request();
        if (request.method() !== 'POST') {
            await route.fallback();
            return;
        }
        const payload = fixtureContract.assertSchema('CreateProductHttpRequest', request.postDataJSON() as CreateProductHttpRequest);
        payloads.push(payload);
        if (options.failFirst === true && payloads.length === 1) {
            await route.fulfill(jsonFixture(fixtureContract, 'POST', request.url(), { message: 'Test failure' }, HTTP_SERVER_ERROR_STATUS));
            return;
        }
        const { imageAssetIds: _imageAssetIds, ...fields } = payload;
        const created: ProductHttpResponse = {
            ...fields,
            id: fixtureUuid('created-product'),
            qualityGrade: 'green',
            qualityScore: 80,
            createdAt: '2026-04-19T00:00:00Z',
            images: [],
            isOwnedByCurrentUser: true,
            usageCount: 0,
        };
        await route.fulfill(jsonFixture(fixtureContract, 'POST', request.url(), created, HTTP_CREATED_STATUS));
    });
    return payloads;
}

test.describe('product creation behavior', () => {
    test('the nested product tour stays above the meal picker and accepts navigation', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        await page.goto('/meals/add');
        await page.getByRole('button', { name: 'Manually', exact: true }).click();
        await page.locator('fd-meal-picker').getByRole('button', { name: 'Create', exact: true }).click();
        const productDialog = page.locator('fd-product-add-dialog');
        await productDialog.getByRole('button', { name: 'Show product form tour', exact: true }).click();
        const tour = productDialog.locator('.fd-tour__popover--visible');
        await expect(tour).toContainText('Product details');
        await tour.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(tour).toContainText('Nutrition');
        await tour.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(tour).toHaveCount(0);
        await expect(productDialog.getByRole('combobox', { name: 'Name *', exact: true })).toBeVisible();
        await expect(page).toHaveURL(/\/meals\/add$/u);
    });

    test('saves comma decimals in portion mode as normalized base values', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        const payloads = await mockProductCreationAsync(page);
        await page.goto('/products/add');
        await page.getByRole('combobox', { name: 'Name *', exact: true }).fill('QA decimal product');
        await page.keyboard.press('Escape');
        const calories = page.locator('.nutrition-editor__input--calories input');
        const protein = page.locator('.nutrition-editor__input--proteins input');
        await calories.fill('120');
        await protein.pressSequentially('10,5');
        await expect(protein).toHaveValue('10,5');
        await page.getByRole('textbox', { name: 'My serving', exact: true }).fill('250');
        await page.getByRole('radio', { name: 'Per serving 250 g', exact: true }).click();
        await expect(calories).toHaveValue('300');
        await protein.fill('25,5');
        await page.locator('details summary').click();
        await page.getByRole('textbox', { name: 'Private note', exact: true }).fill('Keep this comment');
        await page.getByRole('button', { name: 'Create product', exact: true }).click();
        await expect(page).toHaveURL(/\/products$/u);
        expect(payloads).toHaveLength(1);
        expect(payloads[0]).toMatchObject({
            baseAmount: 100,
            defaultPortionAmount: 250,
            caloriesPerBase: 120,
            proteinsPerBase: 10.2,
            comment: 'Keep this comment',
            visibility: 'Private',
        });
        expect(new Set(payloads[0].unknownNutrients)).toEqual(new Set(['alcoholPerBase', 'carbsPerBase', 'fatsPerBase', 'fiberPerBase']));
    });
});

test.describe('product creation behavior on validation and server errors', () => {
    test('blocks invalid values, saves zero nutrition and retries after a server error', async ({ page }) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        const payloads = await mockProductCreationAsync(page, { failFirst: true });
        await page.goto('/products/add');
        const submit = page.getByRole('button', { name: 'Create product', exact: true });
        const name = page.getByRole('combobox', { name: 'Name *', exact: true });
        await expect(submit).toBeEnabled();
        await submit.click();
        await expect(name).toHaveAttribute('aria-invalid', 'true');
        expect(payloads).toHaveLength(0);
        await name.fill('QA water');
        await page.keyboard.press('Escape');
        const calories = page.locator('.nutrition-editor__input--calories input');
        const protein = page.locator('.nutrition-editor__input--proteins input');
        await calories.fill('0');
        await protein.fill('1,2,3');
        await protein.blur();
        await submit.click();
        await expect(protein).toHaveAttribute('aria-invalid', 'true');
        expect(payloads).toHaveLength(0);
        await protein.fill('-1');
        await submit.click();
        await expect(protein).toHaveAttribute('aria-invalid', 'true');
        expect(payloads).toHaveLength(0);
        await protein.fill('101');
        await submit.click();
        await expect(protein).toHaveAttribute('aria-invalid', 'true');
        expect(payloads).toHaveLength(0);
        await protein.fill('');
        await calories.fill('-1');
        await submit.click();
        await expect(calories).toHaveAttribute('aria-invalid', 'true');
        expect(payloads).toHaveLength(0);
        await calories.fill('0');
        await expect(submit).toBeEnabled();
        await submit.click();
        await expect(page.locator('.product-manage__footer-error')).toBeVisible();
        await expect(page.getByRole('combobox', { name: 'Name *', exact: true })).toHaveValue('QA water');
        await expect(calories).toHaveValue('0');
        expect(payloads).toHaveLength(1);
        expect(payloads[0]).toMatchObject({
            name: 'QA water',
            caloriesPerBase: 0,
            proteinsPerBase: 0,
            fatsPerBase: 0,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
        });
        expect(new Set(payloads[0].unknownNutrients)).toEqual(
            new Set(['alcoholPerBase', 'carbsPerBase', 'fatsPerBase', 'fiberPerBase', 'proteinsPerBase']),
        );
        await submit.click();
        await expect(page).toHaveURL(/\/products$/u);
        expect(payloads).toHaveLength(2);
        expect(payloads[1]).toEqual(payloads[0]);
    });
});

const RECOGNITION_LABEL = {
    name: 'Recognized yogurt',
    brand: 'Test dairy',
    baseAmount: 100,
    baseUnit: 'g',
    calories: 63,
    protein: 5,
    fat: 2,
    carbs: 6,
    fiber: null,
    alcohol: null,
    notes: 'Read from label',
};
function recognitionJob(status = 'Succeeded', id = '999f4b40-311c-5c03-8e5c-70a3fb22a900'): Record<string, unknown> {
    return {
        id,
        status,
        imageAssetId: 'f32e39fb-2bf7-553d-a5e0-a4abff11247d',
        imageUrl: TEST_IMAGE_URLS[0],
        isProductLabel: true,
        additionalImages: [{ imageAssetId: '8ec9ef64-1b7a-59d6-bd1c-4c7340592c8e', imageUrl: TEST_IMAGE_URLS[1] }],
        description: null,
        createdOnUtc: '2026-09-25T10:00:00Z',
        updatedOnUtc: '2026-09-25T10:00:00Z',
        vision: status === 'Succeeded' ? { items: [], productLabel: RECOGNITION_LABEL } : null,
        nutrition: null,
        errorCode: status === 'Failed' ? 'Ai.Failed' : null,
        nutritionErrorCode: null,
    };
}

const RECOGNITION_HISTORY_PAGE_SIZE = 20;
const RECOGNITION_TEST_TIMEOUT = 60_000;
test.describe('product recognition regression', () => {
    test('history pages, deletion, empty return and retained hint', async ({ page }) => verifyRecognitionHistoryAsync(page));
    for (const status of ['Succeeded', 'Failed']) {
        test(`photo upload, themed scanning and ${status.toLowerCase()} result`, async ({ page }) =>
            verifyRecognitionJourneyAsync(page, status));
    }
});
async function verifyRecognitionHistoryAsync(page: Page): Promise<void> {
    await authenticateUserAsync(page, 'Premium');
    const user = { ...createUser(), aiConsentAcceptedAt: '2026-09-25T00:00:00Z' };
    await mockAuthenticatedClientApiAsync(page, () => user);
    await page.route('**/api/v1/billing/overview', async route => route.fulfill({ json: { ...createBillingOverview(), isPremium: true } }));
    await page.route('**/api/v1/users/info', async route => route.fulfill({ json: user }));
    let jobs = Array.from({ length: 21 }, (_, index) => recognitionJob('Succeeded', fixtureUuid(`job-${index}`)));
    await page.route('**/api/v1/ai/food/recognitions**', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'DELETE') {
            jobs = jobs.filter(job => !url.pathname.endsWith(String(job.id)));
            await route.fulfill({ status: 204 });
            return;
        }
        expect(url.searchParams.get('isProductLabel')).toBe('true');
        const current = Number(url.searchParams.get('page'));
        const limit = Number(url.searchParams.get('limit'));
        await route.fulfill({
            json: {
                data: jobs.slice((current - 1) * limit, current * limit),
                page: current,
                limit,
                totalItems: jobs.length,
                totalPages: Math.ceil(jobs.length / limit),
            },
        });
    });
    await page.goto('/products/bd8133e3-7167-5e38-9214-f975aac717db/edit');
    await page.getByRole('button', { name: 'Recognize', exact: true }).click();
    const dialog = page.locator('fd-product-ai-recognition-dialog');
    await dialog.locator('textarea').fill('Keep this hint');
    await expect(dialog.locator('.product-ai-dialog__history-link')).toContainText('21');
    await dialog.locator('.product-ai-dialog__history-link button').click();
    await expect(dialog.locator('.history-list__row')).toHaveCount(RECOGNITION_HISTORY_PAGE_SIZE);
    await dialog.locator('fd-ui-pagination').getByRole('button', { name: '2', exact: true }).click();
    await expect(dialog.locator('.history-list__row')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'Delete result', exact: true }).click();
    await expect(dialog.locator('.history-list__row')).toHaveCount(RECOGNITION_HISTORY_PAGE_SIZE);
    await expect(dialog.locator('fd-ui-pagination')).not.toBeVisible();
    jobs = [];
    await dialog.getByRole('button', { name: 'Back to recognition', exact: true }).click();
    await expect(dialog.locator('textarea')).toHaveValue('Keep this hint');
    await dialog.locator('.product-ai-dialog__history-link button').click();
    await expect(dialog.locator('.history-list__empty')).toBeVisible();
    await dialog.locator('.history-list__empty button').click();
    await expect(dialog.locator('textarea')).toHaveValue('Keep this hint');
}
async function mockProductRecognitionAsync(
    page: Page,
    terminalStatus: string,
): Promise<{ state: { finish: boolean }; writes: Array<Record<string, unknown>> }> {
    await authenticateUserAsync(page, 'Premium');
    const user = { ...createUser(), aiConsentAcceptedAt: '2026-09-25T00:00:00Z' };
    await mockAuthenticatedClientApiAsync(page, () => user);
    await page.route('**/api/v1/billing/overview', async route => route.fulfill({ json: { ...createBillingOverview(), isPremium: true } }));
    await page.route('**/api/v1/users/info', async route => route.fulfill({ json: user }));
    let product: Record<string, unknown> = { ...createOwnedProduct(), imageUrl: null, imageAssetId: null, images: [] };
    let uploaded = 0;
    const state = { finish: false };
    const writes: Array<Record<string, unknown>> = [];
    await page.route('**/api/v1/products/bd8133e3-7167-5e38-9214-f975aac717db', async route => {
        if (route.request().method() === 'PATCH') {
            const body = route.request().postDataJSON() as Record<string, unknown>;
            writes.push(body);
            product = {
                ...product,
                ...body,
                images: (body.imageAssetIds as string[]).map(id => ({
                    imageAssetId: id,
                    imageUrl: TEST_IMAGE_URLS[id === 'f32e39fb-2bf7-553d-a5e0-a4abff11247d' ? 0 : 1],
                })),
            };
        }
        await route.fulfill({ json: product });
    });
    await page.route('**/api/v1/images/upload-url', async route => {
        uploaded++;
        await route.fulfill({
            json: {
                assetId: fixtureUuid(`photo-${uploaded}`),
                uploadUrl: `http://127.0.0.1:4201/test-upload/${uploaded}`,
                fileUrl: TEST_IMAGE_URLS[uploaded - 1],
                expiresAtUtc: '2099-01-01T00:00:00Z',
            },
        });
    });
    await page.route('**/test-upload/*', async route => route.fulfill({ status: 200, body: '' }));
    await page.route('**/api/v1/images/*/confirm', async route => {
        const id = /images\/([^/]+)\/confirm/u.exec(route.request().url())?.[1] ?? '';
        await route.fulfill({ json: { assetId: id, fileUrl: TEST_IMAGE_URLS[id === 'f32e39fb-2bf7-553d-a5e0-a4abff11247d' ? 0 : 1] } });
    });
    await page.route('**/api/v1/ai/food/recognitions**', async route => {
        const url = new URL(route.request().url());
        if (route.request().method() === 'POST') {
            expect(route.request().postDataJSON()).toMatchObject({
                isProductLabel: true,
                imageAssetId: 'f32e39fb-2bf7-553d-a5e0-a4abff11247d',
                additionalImageAssetIds: ['8ec9ef64-1b7a-59d6-bd1c-4c7340592c8e'],
            });
            await route.fulfill({ json: recognitionJob('Running') });
        } else if (url.search.length > 0) {
            await route.fulfill({
                json: { data: [], page: 1, limit: 1, totalItems: state.finish ? 1 : 0, totalPages: state.finish ? 1 : 0 },
            });
        } else {
            await route.fulfill({ json: recognitionJob(state.finish ? terminalStatus : 'Running') });
        }
    });

    return { state, writes };
}
async function verifyRecognitionScanAsync(page: Page, dialog: Locator): Promise<Locator> {
    const scanning = dialog.locator('.recognition-photos__item--scanning');
    await expect(scanning).toHaveCount(1);
    await expect(dialog.locator('.product-ai-dialog__history-link button')).toBeDisabled();
    await expect.poll(async () => scanning.evaluate(el => getComputedStyle(el, '::before').animationName)).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(async () => scanning.evaluate(el => getComputedStyle(el, '::before').animationName)).not.toBe('none');
    for (const theme of ['ocean', 'leaf', 'dark']) {
        await page.locator('html').evaluate((el, value) => {
            el.setAttribute('data-theme', value);
        }, theme);
        const colors = await scanning.evaluate(el => {
            const style = getComputedStyle(el);
            return {
                accent: style.getPropertyValue('--fd-color-primary-500').trim(),
                line: style.getPropertyValue('--fd-bg-ai-scan-line').trim(),
            };
        });
        expect(colors.accent).not.toBe('');
        expect(colors.line).toContain(colors.accent);
    }

    return scanning;
}
async function verifyRecognitionJourneyAsync(page: Page, terminalStatus: string): Promise<void> {
    test.setTimeout(RECOGNITION_TEST_TIMEOUT);
    const { state, writes } = await mockProductRecognitionAsync(page, terminalStatus);
    await page.goto('/products/bd8133e3-7167-5e38-9214-f975aac717db/edit');
    await page.getByRole('button', { name: 'Recognize', exact: true }).click();
    const dialog = page.locator('fd-product-ai-recognition-dialog');
    await expect(dialog.getByRole('button', { name: 'Analyze photo', exact: true })).toBeDisabled();
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=', 'base64');
    await dialog.locator('input[type=file]').setInputFiles([
        { name: 'front.png', mimeType: 'image/png', buffer: png },
        { name: 'label.png', mimeType: 'image/png', buffer: png },
    ]);
    await expect(dialog.locator('.recognition-photos__item')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Actions for photo 2' }).focus();
    await dialog.getByRole('button', { name: 'Actions for photo 2' }).press('Enter');
    await page.getByRole('menuitem', { name: 'Use as cover' }).click();
    await expect(page.getByRole('menuitem', { name: 'Use as cover' })).toHaveCount(0);
    await expect(dialog.locator('.recognition-photos__item img').first()).toHaveAttribute('src', TEST_IMAGE_URLS[1]);
    await dialog.getByRole('button', { name: 'Analyze photo', exact: true }).click();
    const scanning = await verifyRecognitionScanAsync(page, dialog);
    state.finish = true;
    await expect(scanning).toHaveCount(0, { timeout: 15_000 });
    await expect(dialog.locator('.recognition-photos__item')).toHaveCount(2);
    if (terminalStatus === 'Failed') {
        await expect(dialog.getByRole('button', { name: 'Analyze again' })).toBeEnabled();
        await expect(dialog.getByRole('button', { name: 'Apply values' })).toHaveCount(0);
        return;
    }
    await expect(dialog.getByRole('button', { name: 'Apply values' })).toBeDisabled();
    await dialog.getByRole('checkbox', { name: 'Replace existing product values' }).check();
    await dialog.getByRole('checkbox', { name: 'Use the selected photo as the cover' }).check();
    await dialog.getByRole('button', { name: 'Apply values' }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({
        name: RECOGNITION_LABEL.name,
        imageAssetIds: ['8ec9ef64-1b7a-59d6-bd1c-4c7340592c8e', 'f32e39fb-2bf7-553d-a5e0-a4abff11247d'],
    });
    await page.goto('/products/bd8133e3-7167-5e38-9214-f975aac717db/edit');
    await expect(page.locator('.recognition-photos__item')).toHaveCount(2);
    await expect(page.locator('.recognition-photos__item img').first()).toHaveAttribute('src', TEST_IMAGE_URLS[1]);
}

const RECENT_SHORTCUT_COUNT = 5;
const RECENT_STRIP_MAX_HEIGHT = 235;
const PORTION_PREVIEW_COUNT = 4;
test.describe('scoped frontend owners', () => {
    test('subscription management retries and cycle setup keep working after profile navigation', async ({ page }, testInfo) => {
        test.setTimeout(ACCESSIBILITY_TEST_TIMEOUT_MS);
        const runtimeErrors: string[] = [];
        page.on('pageerror', error => runtimeErrors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error' && /^(?:ERROR|Query .* error)/u.test(message.text())) {
                runtimeErrors.push(message.text());
            }
        });
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        let billingAttempts = 0;
        let billingCanSucceed = false;
        await page.route(/\/api\/v1\/billing\/overview\/?(?:\?|$)/u, async route => {
            billingAttempts += 1;
            await route.fulfill(billingCanSucceed ? jsonResponse(createBillingOverview()) : { status: 500, json: {} });
        });
        await page.goto('/profile');
        await expect(page.getByRole('heading', { name: 'Profile', exact: true, level: 1 })).toBeVisible();
        const subscriptionLink = page
            .locator('.profile-comparison__summary')
            .getByRole('link', { name: FREE_SUBSCRIPTION_LINK, exact: true });
        await expect(subscriptionLink).toBeVisible();
        await expect(subscriptionLink).toHaveAttribute('href', '/premium');
        await expect(page.locator('fd-user-manage-comparison-widgets a[href="/premium"]')).toHaveCount(1);
        await expect(page.locator('summary').filter({ hasText: 'Subscription' })).toHaveCount(0);
        expect(billingAttempts).toBe(0);
        await stabilizeAccessibilityPageAsync(page, '/profile');
        const profileAccessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(profileAccessibility.violations).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('profile-subscription-link.png') });
        await subscriptionLink.click();
        await expect(page.getByRole('heading', { name: 'Premium', exact: true, level: 1 })).toBeVisible();
        const subscriptionPage = page.locator('fd-premium-access-page');
        const retry = subscriptionPage.getByRole('button', { name: 'Try again', exact: true });
        await expect(retry).toBeVisible({ timeout: API_RETRY_EXHAUSTION_TIMEOUT_MS });
        const failedAttempts = billingAttempts;
        billingCanSucceed = true;
        await retry.click();
        await expect(subscriptionPage.getByRole('heading', { name: '7 days of Premium for free', exact: true, level: 2 })).toBeVisible();
        await expect(subscriptionPage.locator('fd-premium-overview-card .tag')).toContainText('Free plan');
        await expect(subscriptionPage.getByRole('button', { name: 'Start for free', exact: true })).toBeVisible();
        const terms = subscriptionPage.getByRole('button', { name: 'Subscription terms and help', exact: true });
        await terms.click();
        await expect(terms).toHaveAttribute('aria-expanded', 'true');
        await expect(subscriptionPage.getByRole('link', { name: 'admin@fooddiary.club', exact: true })).toHaveAttribute(
            'href',
            'mailto:admin@fooddiary.club',
        );
        expect(billingAttempts).toBe(failedAttempts + 1);
        await stabilizeAccessibilityPageAsync(page, '/premium');
        const subscriptionAccessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(subscriptionAccessibility.violations).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('subscription.png') });

        await page.goto('/cycle-tracking');
        await expect(page.locator('html')).toHaveAttribute('data-i18n-ready', 'en');
        const cycleSetup = page.locator('[data-tour-id="cycle-tracking-setup"]');
        await expect(cycleSetup.getByRole('heading', { name: 'Set up cycle tracking', exact: true, level: 1 })).toBeVisible();
        await expect(cycleSetup.getByRole('button', { name: 'Your cycle', exact: true })).toHaveAttribute('aria-current', 'step');
        await expect(cycleSetup.getByRole('checkbox')).toHaveCount(0);
        await stabilizeAccessibilityPageAsync(page, '/cycle-tracking');
        const preferencesAccessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(preferencesAccessibility.violations).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('cycle-preferences.png') });
        await cycleSetup.getByRole('button', { name: 'Next', exact: true }).click();
        await expect(cycleSetup.getByRole('button', { name: 'Consent', exact: true })).toHaveAttribute('aria-current', 'step');
        const consent = cycleSetup.getByRole('checkbox', { name: /^Cycle and wellbeing/u });
        await consent.focus();
        await consent.press('Space');
        await expect(consent).toBeChecked();
        await expect(cycleSetup.getByRole('button', { name: 'Start tracking', exact: true })).toBeEnabled();
        await stabilizeAccessibilityPageAsync(page, '/cycle-tracking');
        const cycleAccessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(cycleAccessibility.violations).toEqual([]);
        expect(runtimeErrors).toEqual([]);
        await page.screenshot({ path: testInfo.outputPath('cycle-setup.png') });
    });
});

test.describe('product URL state', () => {
    test('restores filters, pagination and search across reload and browser history', async ({ page }, testInfo) => {
        await authenticateUserAsync(page);
        await mockAuthenticatedClientApiAsync(page);
        const requests: URL[] = [];
        await page.route(/\/api\/v1\/products(?:\/(?:overview|search))?\/?(?:\?|$)/u, async route => {
            const url = new URL(route.request().url());
            requests.push(url);
            const product = { ...createOwnedProduct(), name: `${url.searchParams.get('search') ?? 'All'} product` };
            const products = {
                data: [product],
                page: Number(url.searchParams.get('page') ?? '1'),
                limit: 10,
                totalPages: 3,
                totalItems: 21,
            };
            await route.fulfill({
                json: url.pathname.endsWith('overview')
                    ? { allProducts: products, recentItems: [], favoriteItems: [], favoriteTotalCount: 0 }
                    : products,
            });
        });
        await page.goto('/products?search=tea&onlyMine=true&types=Fruit&hasImage=true&page=2');
        await expect(page.locator('.product-catalog__row')).toHaveCount(1);
        expect(requests[0].searchParams.get('page')).toBe('2');
        expect(requests[0].searchParams.get('includePublic')).toBe('false');
        expect(requests[0].searchParams.get('productTypes')).toBe('Fruit');
        await page.locator('fd-ui-pagination').getByRole('button', { name: '3', exact: true }).click();
        await expect(page).toHaveURL(/page=3/u);
        await page.goBack();
        await expect(page).toHaveURL(/page=2/u);
        await page.goForward();
        await expect(page).toHaveURL(/page=3/u);
        await page.reload();
        await expect(page.locator('.product-catalog__row')).toHaveCount(1);
        expect(requests.at(-1)?.searchParams.get('page')).toBe('3');
        const search = page.locator('fd-product-list-page input').first();
        await expect(search).toHaveValue('tea');
        await search.fill('coffee');
        await expect(page).toHaveURL(/search=coffee/u);
        await expect(page).not.toHaveURL(/[?&]page=/u);
        await expect(page.locator('.product-catalog__row')).toContainText('coffee product');
        await page.screenshot({ path: testInfo.outputPath('products-url-state.png') });
    });
});

test.describe('compact recent products', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`keeps the catalog complete and limits recent shortcuts to page one at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const products = Array.from({ length: 10 }, (_, index) => ({
                ...createOwnedProduct(),
                id: fixtureUuid(`recent-${index}`),
                name: `Yogurt ${index}`,
                imageUrl: TEST_IMAGE_URLS[index % TEST_IMAGE_URLS.length],
            }));
            const firstPage = { data: products, page: 1, limit: 10, totalPages: 2, totalItems: 11 };
            await page.route(`**/api/v1/products/${fixtureUuid('recent-0')}`, async route =>
                route.fulfill({ json: { ...products[0], lastPortionAmount: 75 } }),
            );
            await page.route('**/api/v1/products/overview**', async route => {
                expect(new URL(route.request().url()).searchParams.get('repeatPortionsOnly')).toBe('true');
                await route.fulfill({
                    json: {
                        allProducts: firstPage,
                        recentItems: products.slice(0, RECENT_SHORTCUT_COUNT).map(product => ({ ...product, lastPortionAmount: 75 })),
                        favoriteItems: [],
                        favoriteTotalCount: 0,
                    },
                });
            });
            await page.route(/\/api\/v1\/products\/?\?/u, async route =>
                route.fulfill({ json: { ...firstPage, data: [products[0]], page: 2 } }),
            );
            await page.goto('/products');
            const recent = page.locator('.recent-products');
            await expect(recent.locator('.recent-products__item')).toHaveCount(PORTION_PREVIEW_COUNT);
            await expect(page.locator('.product-catalog__row')).toHaveCount(products.length);
            expect(await recent.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(RECENT_STRIP_MAX_HEIGHT);
            const stripOverflows = await recent.evaluate(el => el.scrollWidth > el.clientWidth + 1);
            expect(stripOverflows).toBe(false);
            expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`recent-products-${width}.png`) });
            await page.getByRole('button', { name: 'History', exact: true }).click();
            const history = page.locator('fd-product-portion-history');
            await expect(history.locator('.recent-products__item')).toHaveCount(RECENT_SHORTCUT_COUNT);
            await history.locator('.recent-products__item').first().click();
            await expect(history).toHaveCount(0);
            const panel = page.locator('fd-quick-meal-panel');
            await expect(panel.locator('.draft-panel')).toBeVisible();
            await expect(panel).toContainText('1 item');
            await panel.getByRole('button', { name: 'Undo', exact: true }).click();
            await expect(panel.locator('.draft-panel')).toHaveCount(0);
            await page.locator('.recent-products__item').first().click();
            await page.reload();
            await expect(panel.locator('.draft-panel')).toBeVisible();
            await panel.locator('.draft-panel__open').click();
            const editor = page.locator('fd-quick-meal-drawer');
            await expect(editor.locator('.quick-meal__name')).toContainText('Yogurt');
            await expect(editor.locator('.quick-meal__meta')).toContainText('75');
            await expect(editor.locator('.quick-meal__save')).toBeInViewport();
            await editor.locator('.quick-meal__item-action--danger button').click();
            await expect(editor).toHaveCount(0);
            await panel.getByRole('button', { name: 'Undo', exact: true }).click();
            await expect(panel.locator('.draft-panel__open')).toBeVisible();
            await page.locator('.product-catalog__add button').first().click();
            const portion = page.locator('fd-product-detail');
            await expect(portion.locator('input').first()).toHaveValue('75');
            await expect(portion.evaluate(el => el.scrollWidth <= innerWidth)).resolves.toBe(true);
            await portion.getByRole('button', { name: 'Close', exact: true }).click();
            await expect(portion).toHaveCount(0);
            await page.locator('fd-ui-pagination').getByRole('button', { name: '2', exact: true }).click();
            await expect(recent).toHaveCount(0);
            await expect(page.locator('.product-catalog__row')).toHaveCount(1);
            await page.locator('fd-ui-pagination').getByRole('button', { name: '1', exact: true }).click();
            await expect(recent.locator('.recent-products__item')).toHaveCount(PORTION_PREVIEW_COUNT);
            await expect(page.locator('.product-catalog__row')).toHaveCount(products.length);
        });
    }
});

async function mockRecipeGalleryImageContentAsync(
    page: Page,
    images: ReadonlyArray<{ imageAssetId: string; imageUrl: string }>,
): Promise<void> {
    for (const { imageAssetId, imageUrl } of images) {
        await page.route(
            url => url.pathname === `/api/v1/images/${imageAssetId}/content`,
            async route => {
                const request = route.request();
                if (request.method() !== 'GET') {
                    await route.fallback();
                    return;
                }
                await route.fulfill(jsonFixture(fixtureContract, 'GET', request.url(), { dataUrl: imageUrl }));
            },
        );
    }
}

const RECIPE_GALLERY_LIMIT = 5;

async function openRecipeSectionAsync(page: Page, width: number, section: 'Steps' | 'Ingredients' | 'Review'): Promise<void> {
    if (width === MEAL_EDIT_MOBILE_WIDTH) {
        const tab = page.locator('fd-recipe-manage .phone-tabs').getByRole('radio', { name: section, exact: true });
        await tab.click();
        await expect(tab).toBeChecked();
    }
}

async function verifyEmptyRecipeGalleryAsync(owner: Locator): Promise<void> {
    await expect(owner.locator('.photo-count')).toBeVisible();
    await expect(owner.locator('.photo-count')).toHaveText('Photos · 0 of 5');
    const gallery = owner.locator('fd-image-gallery-editor');
    await expect(gallery.getByRole('button', { name: 'Add photos', exact: true })).toBeVisible();
    await expect(gallery.locator('.recognition-photos__item, .recognition-photos__empty')).toHaveCount(0);
}

async function verifyFullRecipeGalleryAsync(owner: Locator): Promise<void> {
    await expect(owner.locator('.photo-count')).toBeVisible();
    await expect(owner.locator('.photo-count')).toHaveText('Photos · 5 of 5');
    const gallery = owner.locator('fd-image-gallery-editor');
    const photos = gallery.locator('.recognition-photos__item');
    await expect(photos).toHaveCount(RECIPE_GALLERY_LIMIT);
    await expect(gallery.locator('.recognition-photos__empty, input[type="file"]')).toHaveCount(0);
    await expect(photos.first().locator('.recognition-photos__cover-label')).toBeVisible();
    await expect(gallery.locator('.recognition-photos__cover-label:visible')).toHaveCount(1);
    await expect(gallery.locator('.recognition-photos__preview img:visible')).toHaveCount(RECIPE_GALLERY_LIMIT);
    const rows = await photos.evaluateAll(items => items.map(item => item.getBoundingClientRect().top));
    expect(new Set(rows).size).toBe(1);
    expect(await gallery.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
}

async function verifyAutomaticRecipeNutritionAsync(page: Page, calories: string): Promise<void> {
    const editor = page.locator('fd-recipe-nutrition-editor');
    await expect(editor.getByRole('button').filter({ hasText: 'From ingredients' })).toBeVisible();
    await expect(editor.locator('input')).toHaveCount(0);
    await expect(editor.getByRole('radio', { name: 'Per serving', exact: true })).toBeChecked();
    await expect(editor.locator('.nutrition-summary__center strong')).toHaveText(calories);
    await expect(editor.getByRole('term')).toHaveText(['Proteins', 'Fats', 'Carbs', 'Fiber']);
}

async function verifyManualRecipeInputsAsync(page: Page): Promise<void> {
    const editor = page.locator('fd-recipe-nutrition-editor');
    await editor.getByRole('button').filter({ hasText: 'From ingredients' }).click();
    await page.getByRole('menuitem', { name: 'Manual', exact: true }).click();
    const inputs = editor.locator('fd-ui-input input');
    await expect(inputs).toHaveCount(PRODUCT_NUTRIENT_FIELD_COUNT);
    await expect(inputs.first()).toBeEditable();
}

test.describe('recipe editor gallery', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`compact nutrition and five saved photos at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 1000 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            await page.goto('/recipes/add');
            const basics = page.locator('fd-recipe-basic-info');
            await verifyEmptyRecipeGalleryAsync(basics);
            await verifyAutomaticRecipeNutritionAsync(page, '—');
            expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`recipe-create-${width}.png`) });
            await verifyManualRecipeInputsAsync(page);
            const recipe = createRecipeRedesignFixtures().recipe;
            const images = Array.from({ length: RECIPE_GALLERY_LIMIT }, (_, index) => ({
                imageAssetId: fixtureUuid(`photo-${index}`),
                imageUrl: TEST_IMAGE_URLS[index % TEST_IMAGE_URLS.length],
            }));
            await mockRecipeGalleryImageContentAsync(page, images);
            const ingredient = {
                id: fixtureUuid('gallery-ingredient'),
                productId: fixtureUuid('gallery-rice'),
                productName: 'Rice',
                productBaseUnit: 'G',
                productBaseAmount: 100,
                productCaloriesPerBase: 320,
                amount: 200,
            };
            const steps = [{ id: fixtureUuid('gallery-step'), stepNumber: 1, instruction: 'Cook the rice.', ingredients: [ingredient] }];
            await mockRecipeDetailAsync(page, { ...recipe, ...images[0], images, steps });
            await page.goto('/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48/edit');
            await verifyFullRecipeGalleryAsync(basics);
            await verifyAutomaticRecipeNutritionAsync(page, '320');
            expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`recipe-edit-gallery-${width}.png`) });
            await verifyManualRecipeInputsAsync(page);
        });
    }
});

test.describe('recipe text ingredients', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`text ingredients can be edited and saved at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 1000 });
            await mockEditorSessionAsync(page);
            const recipe = {
                ...createRecipeRedesignFixtures().recipe,
                revision: RECIPE_REVISION,
                totalCalories: null,
                totalProteins: null,
                totalFats: null,
                totalCarbs: null,
                missingIngredientCount: 1,
                isNutritionAutoCalculated: true,
                isOwnedByCurrentUser: true,
                usageCount: 0,
                steps: [
                    {
                        id: 'step',
                        stepNumber: 1,
                        instruction: 'Season the soup.',
                        ingredients: [{ id: 'salt', textName: 'Salt', amountText: 'to taste', amount: 0 }],
                    },
                ],
            };
            let saved: Record<string, unknown> | null = null;
            await page.route('**/api/v1/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48**', async route => {
                if (route.request().method() === 'PATCH') {
                    expect(new URL(route.request().url()).searchParams.get('expectedRevision')).toBe(RECIPE_REVISION);
                    saved = route.request().postDataJSON() as Record<string, unknown>;
                }
                await route.fulfill({ json: recipe });
            });
            await page.goto('/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48/edit');
            await openRecipeSectionAsync(page, width, 'Ingredients');
            const card = page.locator('fd-recipe-ingredients .recipe-ingredient');
            await expect(card.locator('.recipe-ingredient__name input')).toHaveValue('Salt');
            await expect(card.locator('.recipe-ingredient__amount input')).toHaveValue('to taste');
            await expect(page.locator('fd-recipe-nutrition-editor')).toContainText('Ingredients with incomplete nutrition data: 1.');
            await verifyAutomaticRecipeNutritionAsync(page, '—');
            await card.locator('.recipe-ingredient__name input').fill('Tomatoes');
            await card.locator('.recipe-ingredient__amount input').fill('2 pieces');
            await card.scrollIntoViewIfNeeded();
            expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`text-ingredients-${width}.png`) });
            await openRecipeSectionAsync(page, width, 'Review');
            await page.getByRole('button', { name: 'Save changes', exact: true }).click();
            await expect.poll(() => saved).not.toBeNull();
            expect(saved).toMatchObject({ steps: [{ ingredients: [{ textName: 'Tomatoes', amountText: '2 pieces', amount: 0 }] }] });
        });
    }
});

async function verifySecondStepIngredientAsync(page: Page, width: number, second: Locator): Promise<void> {
    await openRecipeSectionAsync(page, width, 'Ingredients');
    const rows = page.locator('fd-recipe-ingredients');
    await expect(rows.last().locator('.recipe-ingredient')).toHaveCount(0);
    await page.locator('fd-recipe-steps-list').getByRole('button', { name: 'Text', exact: true }).click();
    const pepper = rows.first().locator('.recipe-ingredient__name input');
    await pepper.fill('Pepper');
    await openRecipeSectionAsync(page, width, 'Steps');
    await second.getByRole('button', { name: 'Pepper' }).click();
    await expect(second.locator('.step-tag:visible')).toHaveText('Pepper');
    await openRecipeSectionAsync(page, width, 'Ingredients');
    await expect(rows.last().locator('.recipe-ingredient')).toHaveCount(1);
    await expect(rows.last().locator('.recipe-ingredient__name input')).toHaveValue('Pepper');
    await rows.last().getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(rows.last().locator('.recipe-ingredient')).toHaveCount(0);
    await openRecipeSectionAsync(page, width, 'Steps');
    await expect(second.locator('.step-tag:visible')).toHaveCount(0);
}

test.describe('recipe step galleries', () => {
    for (const width of MEAL_DIALOG_VIEWPORTS) {
        test(`compact steps preserve five photos at ${width}px`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height: 1000 });
            await authenticateUserAsync(page);
            await mockAuthenticatedClientApiAsync(page);
            const recipe = createRecipeRedesignFixtures().recipe;
            const images = Array.from({ length: RECIPE_GALLERY_LIMIT }, (_, index) => ({
                imageAssetId: fixtureUuid(`step-photo-${index}`),
                imageUrl: TEST_IMAGE_URLS[index % TEST_IMAGE_URLS.length],
            }));
            await mockRecipeGalleryImageContentAsync(page, images);
            const ingredient = {
                id: 'ded293ba-bfd6-5f4d-9a52-67ebf5455ba4',
                productId: '599d8621-9d94-5c93-b772-a1586e78f6fd',
                productName: 'Rice',
                productBaseUnit: 'G',
                productBaseAmount: 100,
                amount: 100,
            };
            const steps = [
                {
                    id: 'first',
                    stepNumber: 1,
                    title: 'Prepare vegetables',
                    instruction: 'Wash and slice the vegetables.',
                    imageUrl: images[0].imageUrl,
                    imageAssetId: images[0].imageAssetId,
                    images,
                    ingredients: [ingredient],
                },
                {
                    id: 'second',
                    stepNumber: 2,
                    title: 'Cook',
                    instruction: 'Cook until tender.',
                    imageUrl: null,
                    images: [],
                    ingredients: [],
                },
            ];
            await page.route('**/api/v1/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48**', async route =>
                route.fulfill({ json: { ...recipe, steps, isOwnedByCurrentUser: true, usageCount: 0 } }),
            );
            await page.goto('/recipes/aedb763f-4093-57d4-a1d3-6e7683dfef48/edit');
            await openRecipeSectionAsync(page, width, 'Steps');
            const cards = page.locator('fd-recipe-step-card');
            await expect(cards).toHaveCount(steps.length);
            await expect(cards.first().locator('.recipe-step-card__summary')).toBeVisible();
            await expect(cards.first().locator('.photo-count')).toHaveText('Photos · 5 of 5');
            await cards.first().getByRole('button', { name: 'Toggle step', exact: true }).click();
            await verifyFullRecipeGalleryAsync(cards.first());
            await expect(cards.last().locator('.recipe-step-card__content')).toHaveCount(0);
            await expect(cards.first().locator('.step-tag:visible')).toHaveText('Rice');
            await cards.first().scrollIntoViewIfNeeded();
            expect(await page.locator('body').evaluate(el => el.scrollWidth <= innerWidth)).toBe(true);
            await page.screenshot({ path: testInfo.outputPath(`recipe-steps-${width}.png`) });
            await cards.last().getByRole('button', { name: 'Toggle step', exact: true }).click();
            await verifyEmptyRecipeGalleryAsync(cards.last());
            await cards.last().scrollIntoViewIfNeeded();
            await verifySecondStepIngredientAsync(page, width, cards.last());
            await page.screenshot({ path: testInfo.outputPath(`recipe-empty-step-${width}.png`) });
            await cards.first().getByRole('button', { name: 'Toggle step', exact: true }).click();
            await expect(cards.first().locator('.recipe-step-card__summary')).toBeVisible();
            await cards.first().getByRole('button', { name: 'Toggle step', exact: true }).click();
            await verifyFullRecipeGalleryAsync(cards.first());
            await page.getByRole('button', { name: 'Add step', exact: true }).click();
            await expect(cards).toHaveCount(steps.length + 1);
            await expect(cards.last().locator('textarea')).toBeFocused();
            await cards.last().getByRole('button', { name: 'Step actions', exact: true }).click();
            await page.getByRole('menuitem', { name: 'Remove step', exact: true }).click();
            await expect(cards).toHaveCount(steps.length);
        });
    }
});
