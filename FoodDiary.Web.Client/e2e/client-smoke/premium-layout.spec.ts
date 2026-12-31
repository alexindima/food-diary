import { expect, type Page, test } from '@playwright/test';

import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createBillingOverview } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const phone = { width: 390, height: 844 };
const tabletStart = 768;
const maxPlanShift = 40;
const layouts = [
    { width: phone.width, columns: 1 },
    { width: 320, columns: 1 },
    { width: tabletStart - 1, columns: 2 },
    { width: tabletStart, columns: 2 },
    // Beyond the narrowest rail layout, two cards fit next to the collapsed navigation.
    { width: tabletStart + 1, columns: 1 },
    { width: 820, columns: 2 },
    { width: 1024, columns: 2 },
    { width: 1440, columns: 2 },
];
const themes = [
    { style: 'modern', inset: '6px', gap: '8px' },
    { style: 'classic', inset: '8px', gap: '10px' },
];

async function mockPricesAsync(page: Page): Promise<void> {
    const lineItems = ['month', 'year'].map(interval => ({
        price: { id: interval, billingCycle: { interval, frequency: 1 } },
        totals: { total: interval === 'year' ? '299000' : '34900', discount: '0' },
        formattedTotals: { total: interval === 'year' ? '2 990 ₽' : '349 ₽' },
    }));
    const preview = { data: { currencyCode: 'RUB', details: { lineItems } } };
    await page.route('https://cdn.paddle.com/**', async route => {
        await route.fulfill({
            contentType: 'application/javascript',
            body: `window.Paddle = { Environment: { set() {} }, Initialize() {}, async PricePreview() { return ${JSON.stringify(preview)}; } };`,
        });
    });
}

async function openPremiumAsync(page: Page, style: string): Promise<void> {
    await page.setViewportSize(phone);
    const session = await installClientAuthApiAsync(page);
    session.authenticated = true;
    session.user.uiStyle = style;
    session.user.language = 'ru';
    await mockPricesAsync(page);
    const overview = {
        ...createBillingOverview(),
        availableProviders: ['Paddle'],
        paddleClientToken: 'test_fixture',
        paddleMonthlyPriceId: 'month',
        paddleYearlyPriceId: 'year',
    };
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route('**/api/v1/billing/overview', async route => {
        await pending;
        await route.fulfill(jsonFixture(contract, 'GET', route.request().url(), overview));
    });
    const plans = page.locator('fd-premium-plans-card');
    let initialTop: number;
    try {
        await page.goto('/premium', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', style);
        await expect(plans.locator('fd-skeleton').first()).toBeVisible();
        await page.evaluate(async () => document.fonts.ready);
        initialTop = await plans.evaluate(el => el.getBoundingClientRect().top);
    } finally {
        release();
    }
    await expect(page.locator('fd-premium-overview-card .tag')).toContainText('Бесплатный план');
    await expect(plans.locator('.price__saving')).toBeVisible();
    await expect(page.getByTestId('premium-checkout')).toContainText('2 990 ₽');
    const loadedTop = await plans.evaluate(el => el.getBoundingClientRect().top);
    expect(Math.abs(initialTop - loadedTop), 'Pricing shift after loading').toBeLessThanOrEqual(maxPlanShift);
}

async function checkCardsAsync(page: Page, layout: (typeof layouts)[number], theme: (typeof themes)[number]): Promise<void> {
    await page.setViewportSize({ width: layout.width, height: phone.height });
    const grid = page.locator('.premium-columns');
    await expect.poll(async () => grid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(layout.columns);
    const hero = page.locator('fd-premium-overview-card .hero');
    const padding = await hero.evaluate(el => getComputedStyle(el).padding);
    if (layout.width < tabletStart) {
        expect(padding).toBe(theme.inset);
        await expect(grid).toHaveCSS('gap', theme.gap);
        await expect(page.locator('.premium-layout')).toHaveCSS('gap', theme.gap);
    }
    const cards = page.locator('fd-premium-benefits-card, fd-premium-plans-card, fd-premium-support-card').locator('.fd-ui-card');
    expect(await cards.evaluateAll(elements => elements.map(card => getComputedStyle(card).padding))).toEqual([padding, padding, padding]);
    const plans = page.locator('.premium-pricing__option');
    await expect(plans).toHaveCount(2);
    const heights = await plans.evaluateAll(elements => elements.map(el => el.getBoundingClientRect().height));
    expect(heights[1], 'Annual discount and equivalent price should fit in the plan row').toBe(heights[0]);
    expect(await grid.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

test.use({ serviceWorkers: 'block', reducedMotion: 'reduce' });

for (const theme of themes) {
    test(`premium plans follow available width and shared card insets (${theme.style})`, async ({ page }) => {
        await openPremiumAsync(page, theme.style);
        for (const layout of layouts) {
            await test.step(`${layout.width}px`, async () => checkCardsAsync(page, layout, theme));
        }
    });
}
