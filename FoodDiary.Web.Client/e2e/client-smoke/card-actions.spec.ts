import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const screens = [
    { width: 320, hasTouch: true },
    { width: 390, hasTouch: true },
    { width: 768, hasTouch: true },
    { width: 1440, hasTouch: false },
];
const desktopFrom = 768;
const touchHeight = 44;
const waterActions = { count: 2, phone: 32, desktop: 44 };
const presets = { count: 4, phone: 32, desktop: 36 };
const saveAction = { count: 1, phone: 32, desktop: 42 };
const outlineAction = { count: 1, phone: 36, desktop: 32 };
type Screen = (typeof screens)[number];

test.use({ serviceWorkers: 'block', timezoneId: 'UTC' });

async function openDashboardAsync(page: Page, uiStyle: 'modern' | 'classic'): Promise<void> {
    await page.clock.setFixedTime(new Date('2026-04-19T12:00:00Z'));
    const session = await installClientAuthApiAsync(page, userFixture({ uiStyle, dashboardLayout: { setupHintDismissed: true } }));
    session.authenticated = true;
    await page.route(/\/api\/v1\/dashboard(?:\?|$)/u, async route => {
        const request = route.request();
        await route.fulfill(createClientApiResponse(contract, request.method(), new URL(request.url()).pathname));
    });
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
}

async function checkRowAsync(buttons: Locator, screen: Screen, size: typeof waterActions): Promise<{ top: number; bottom: number }> {
    await expect(buttons).toHaveCount(size.count);
    const row = await buttons.evaluateAll(elements =>
        elements.map(element => {
            const card = element.closest('.hydration-card, .weight-trend-card, .cycle-summary-card')?.getBoundingClientRect();
            const content = element.querySelector('.fd-ui-button__content')?.getBoundingClientRect();
            if (card === undefined || content === undefined) {
                throw new Error('Expected a button with a visible surface in a dashboard card');
            }
            const hit = element.getBoundingClientRect();
            return {
                top: hit.top - card.top,
                bottom: hit.bottom - card.top,
                left: hit.left - card.left,
                right: hit.right - card.left,
                width: hit.width,
                height: hit.height,
                overflow: Math.max(hit.right - card.right, hit.bottom - card.bottom),
                surface: content.height,
                offset: content.top - hit.top,
            };
        }),
    );
    const [first] = row;
    if (first === undefined) {
        throw new Error('Missing action row');
    }
    let previousRight = 0;
    for (const item of row) {
        expect(item.top).toBeGreaterThan(0);
        expect(item.left).toBeGreaterThan(previousRight);
        expect(item.overflow).toBeLessThanOrEqual(0);
        expect(item.top).toBeCloseTo(first.top, 0);
        expect(item.width).toBeCloseTo(first.width, 0);
        expect(item.height).toBe(screen.hasTouch ? touchHeight : size.desktop);
        if (screen.width < desktopFrom) {
            expect(item.surface).toBe(size.phone);
            expect(item.offset).toBeCloseTo((item.height - size.phone) / 2, 0);
        }
        previousRight = item.right;
    }
    return first;
}

async function checkWaterAsync(page: Page, screen: Screen): Promise<void> {
    const card = page.locator('.hydration-card[aria-busy="false"]');
    const group = card.getByRole('group', { name: 'Quick water amounts' });
    const quick = group.getByRole('button', { name: 'Add 250 ml of water' });
    const custom = group.getByRole('button', { name: 'Custom' });
    await checkRowAsync(group.getByRole('button'), screen, waterActions);
    await quick.press('Tab');
    await expect(custom).toBeFocused();
    await custom.press('Enter');
    const input = card.getByRole('textbox', { name: 'Portion size in milliliters' });
    await expect(input).toBeFocused();
    const choices = card.getByRole('button', { name: /^\d+ ml$/u });
    const save = card.getByRole('button', { name: 'Add and remember' });
    const row = await checkRowAsync(choices, screen, presets);
    const submit = await checkRowAsync(save, screen, saveAction);
    expect(submit.top).toBeGreaterThan(row.bottom);
    const choice = card.getByRole('button', { name: '350 ml', exact: true });
    if (screen.hasTouch) {
        // On phones the first few pixels belong only to the transparent hit area.
        await choice.tap({ position: { x: 20, y: 2 } });
    } else {
        await choice.press('Space');
    }
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await expect(input).toHaveValue('350');
    await choices.last().press('Tab');
    await expect(save).toBeFocused();
    await save.press('Escape');
    await expect(custom).toBeFocused();
}

async function checkBodyActionsAsync(page: Page, screen: Screen): Promise<void> {
    const setup = page.getByRole('button', { name: 'Set up cycle', exact: true });
    await checkRowAsync(setup, screen, outlineAction);
    await expect(setup.locator('fd-ui-icon:last-child')).toHaveText('chevron_right');
    const weight = page.locator('.weight-trend-card[data-measurement-kind="weight"]');
    const add = weight.getByRole('button', { name: 'Add weight' });
    await checkRowAsync(add, screen, outlineAction);
    await expect(add.locator('fd-ui-icon')).toHaveText('add');
    await add.press('Enter');
    await weight.getByRole('button', { name: 'Close' }).press('Escape');
    await expect(add).toBeFocused();
}

for (const screen of screens) {
    test.describe(`dashboard actions at ${screen.width}px`, () => {
        test.use({ hasTouch: screen.hasTouch, viewport: { width: screen.width, height: 960 } });
        for (const uiStyle of ['modern', 'classic'] as const) {
            test(`card buttons keep separate targets and restore focus in ${uiStyle}`, async ({ page }) => {
                await openDashboardAsync(page, uiStyle);
                await checkWaterAsync(page, screen);
                await checkBodyActionsAsync(page, screen);
            });
        }
    });
}
