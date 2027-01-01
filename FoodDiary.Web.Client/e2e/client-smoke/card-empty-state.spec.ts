import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createDashboardSnapshot } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const screens = [
    { width: 390, hasTouch: true, inline: false, maxHeight: 180 },
    { width: 767, hasTouch: true, inline: false, maxHeight: 185 },
    { width: 768, hasTouch: true, inline: true, maxHeight: 160 },
    { width: 1024, hasTouch: true, inline: true, maxHeight: 160 },
    // Desktop uses a narrower dashboard column than the tablet.
    { width: 1440, hasTouch: false, inline: false, maxHeight: 210 },
];
const touchHeight = 44;
const desktopHeight = 32;
const setupPlaceholderCount = 3;
type Screen = (typeof screens)[number];
type Bounds = NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>;

test.use({ serviceWorkers: 'block', timezoneId: 'UTC', locale: 'ru-RU', reducedMotion: 'reduce' });

async function boundsAsync(locator: Locator): Promise<Bounds> {
    const box = await locator.boundingBox();
    if (box === null) {
        throw new Error(`Missing visible element: ${locator.toString()}`);
    }
    return box;
}

async function openDashboardAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<number> {
    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    const user = userFixture({ uiStyle, language: 'ru', dashboardLayout: { setupHintDismissed: true } });
    const session = await installClientAuthApiAsync(page, user);
    session.authenticated = true;
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route('**/api/v1/dashboard?**', async route => {
        const response = jsonFixture(contract, 'GET', route.request().url(), { ...createDashboardSnapshot(), tdeeInsight: null });
        await pending;
        await route.fulfill(response);
    });
    try {
        await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        const placeholder = page.locator('[data-skeleton="tdee"] .tdee-card[aria-busy="true"]');
        await expect(placeholder).toBeVisible();
        await expect(placeholder.locator('.tdee-card__empty fd-skeleton')).toHaveCount(setupPlaceholderCount);
        await expect(placeholder.locator('.tdee-card__empty button')).toHaveCount(0);
        await page.evaluate(async () => document.fonts.ready);
        const frame = await boundsAsync(placeholder);
        return frame.height;
    } finally {
        release();
    }
}

async function checkEnergyAsync(page: Page, screen: Screen, reservedHeight: number): Promise<void> {
    const card = page.locator('.tdee-card[aria-busy="false"]');
    const body = card.locator('.tdee-card__empty');
    const profile = body.getByRole('button', { name: 'Заполнить профиль', exact: true });
    await expect(profile).toBeEnabled();
    await expect(profile.locator('fd-ui-icon')).toHaveText('chevron_right');
    await page.evaluate(async () => document.fonts.ready);
    const [frame, content, emblem, copy, button] = await Promise.all([
        boundsAsync(card),
        boundsAsync(body),
        boundsAsync(body.locator('fd-tdee-emblem')),
        boundsAsync(body.locator('.fd-ui-empty-state__message')),
        boundsAsync(profile),
    ]);
    expect(Math.abs(frame.height - reservedHeight)).toBeLessThanOrEqual(1);
    expect(frame.height).toBeLessThanOrEqual(screen.maxHeight);
    expect(await body.evaluate(node => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight)).toBe(false);
    expect(emblem.x + emblem.width).toBeLessThan(copy.x);
    const center = emblem.y + emblem.height / 2;
    expect(copy.y + copy.height / 2).toBeCloseTo(center, 0);
    expect(button.height).toBe(screen.hasTouch ? touchHeight : desktopHeight);
    expect(button.x + button.width).toBeCloseTo(content.x + content.width, 0);
    if (screen.inline) {
        expect(copy.x + copy.width).toBeLessThan(button.x);
        expect(button.y + button.height / 2).toBeCloseTo(center, 0);
    } else {
        expect(button.y).toBeGreaterThan(Math.max(emblem.y + emblem.height, copy.y + copy.height));
    }
    await profile.press('Enter');
    await expect(page).toHaveURL(/\/profile(?:[?#]|$)/u);
}

for (const screen of screens) {
    test.describe(`dashboard empty energy at ${screen.width}px`, () => {
        test.use({ hasTouch: screen.hasTouch, viewport: { width: screen.width, height: 960 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`keeps the reserved height and offers profile setup in ${uiStyle}`, async ({ page }) => {
                const reservedHeight = await openDashboardAsync(page, uiStyle);
                await checkEnergyAsync(page, screen, reservedHeight);
            });
        }
    });
}
