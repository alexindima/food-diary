import { expect, type Locator, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { createClientApiResponse } from '../support/client-api-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const goalsPath = '/api/v1/goals';
const goals = {
    revision: '1',
    calorieCyclingEnabled: false,
    dailyCalorieTarget: 2100,
    proteinTarget: 140,
    fatTarget: 68,
    carbTarget: 232,
    waterGoal: 2200,
    desiredWeightKg: 65,
    desiredWaistCm: 74,
};
const layouts = [
    { width: 320, height: 720, modern: '6px', classic: '8px' },
    { width: 390, height: 844, modern: '6px', classic: '8px' },
    { width: 1024, height: 1024, modern: '12px 16px', classic: '12px 24px' },
];
const touchSize = 40;
const maxHeightShift = 8;
const panelCount = 4;

async function expectTouchTargetAsync(control: Locator): Promise<void> {
    await expect(control).toBeEnabled();
    // Test actual hit regions, including transparent extensions around the visible switch.
    const hits = await control.evaluate(
        (element, offset) => {
            element.scrollIntoView({ block: 'center', behavior: 'instant' });
            const rect = element.getBoundingClientRect();
            const x = rect.left + rect.width / 2;
            const y = rect.top + rect.height / 2;
            return [y - offset, y + offset].map(point => element.contains(document.elementFromPoint(x, point)));
        },
        touchSize / 2 - 1,
    );
    expect(hits, control.toString()).toEqual([true, true]);
}

type SideHeights = { water: number; body: number };

async function sideHeightsAsync(cards: Locator): Promise<SideHeights> {
    await expect(cards).toHaveCount(2);
    return cards.evaluateAll(async ([water, body]) => {
        if (water === undefined || body === undefined) {
            throw new Error('Expected water and body cards');
        }
        await document.fonts.ready;
        return { water: water.getBoundingClientRect().height, body: body.getBoundingClientRect().height };
    });
}

test.use({ hasTouch: true, isMobile: true, serviceWorkers: 'block' });

for (const uiStyle of ['modern', 'classic'] as const) {
    for (const layout of layouts) {
        test(`goals page preserves card spacing, focus and touch targets in ${uiStyle} at ${layout.width}px`, async ({ page }) => {
            const { width, height } = layout;
            await page.setViewportSize({ width, height });
            const session = await installClientAuthApiAsync(page, userFixture({ uiStyle }));
            session.authenticated = true;
            await page.route(/\/api\/v1\/(?:weight|waist)-entries\/latest(?:\?|$)/u, async route => {
                await route.fulfill(createClientApiResponse(contract, 'GET', new URL(route.request().url()).pathname));
            });
            let release!: () => void;
            const pending = new Promise<void>(resolve => {
                release = resolve;
            });
            await page.route(
                url => url.pathname === goalsPath,
                async route => {
                    await pending;
                    await route.fulfill(jsonFixture(contract, 'GET', goalsPath, goals));
                },
            );

            const cards = page.locator('.goals-editor__side > fd-ui-card');
            const ring = page.locator('.goals-editor__nutrition .orbit__ring');
            let diameter: number;
            let reserved: SideHeights;
            try {
                await page.goto('/goals', { waitUntil: 'domcontentloaded' });
                await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
                await expect(page.locator('fd-page-skeleton .portions')).toBeVisible();
                reserved = await sideHeightsAsync(cards);
                diameter = await ring.evaluate(element => element.getBoundingClientRect().width);
            } finally {
                release();
            }
            const water = page.locator('#goals-editor-water');
            await expect(water).toHaveValue(String(goals.waterGoal));
            const loaded = await sideHeightsAsync(cards);
            expect(await ring.evaluate(element => element.getBoundingClientRect().width)).toBe(diameter);
            expect(Math.abs(loaded.water - reserved.water)).toBeLessThanOrEqual(maxHeightShift);
            expect(Math.abs(loaded.body - reserved.body)).toBeLessThanOrEqual(maxHeightShift);
            const panels = page.locator('.goals-editor .fd-ui-card');
            await expect(panels).toHaveCount(panelCount);
            for (const card of await panels.all()) {
                await expect(card).toHaveCSS('padding', layout[uiStyle]);
            }

            await water.focus();
            const inset = await page.locator('.water .metric:focus-within').evaluate(metric => {
                const card = metric.closest('.fd-ui-card');
                if (card === null) {
                    throw new Error('Expected a card around the water field');
                }
                const frame = card.getBoundingClientRect();
                const field = metric.getBoundingClientRect();
                const style = getComputedStyle(metric);
                const outline = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
                return Math.min(field.left - frame.left, frame.right - field.right) - outline;
            });
            expect(inset).toBeGreaterThanOrEqual(0);

            const units = page.locator('fd-goals-nutrition-card').getByRole('radio');
            await expect(units).toHaveCount(2);
            for (const unit of await units.all()) {
                await expectTouchTargetAsync(unit);
            }
            const plan = page.locator('.week-heading').getByRole('switch');
            await expectTouchTargetAsync(plan);
            await plan.tap();
            await expect(page.locator('.week-content fd-ui-trend-chart')).toHaveCSS('height', '176px');
            const inPanel = await page.locator('.day-panel__macros').evaluate(element => {
                const panel = element.closest('.day-panel')?.getBoundingClientRect();
                const macros = element.getBoundingClientRect();
                return panel !== undefined && macros.left >= panel.left && macros.right <= panel.right;
            });
            expect(inPanel).toBe(true);
            await expectTouchTargetAsync(page.locator('.week-link').getByRole('switch'));
        });
    }
}
