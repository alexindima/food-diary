import { expect, type Locator, type Page, test } from '@playwright/test';

import { userFixture } from '../../src/testing/api-fixtures';
import { installClientAuthApiAsync } from '../support/auth-flow-fixtures';
import { jsonFixture, OpenApiFixtures } from '../support/openapi-fixtures.mjs';

const contract = new OpenApiFixtures();
const path = '/api/v1/gamification';
const styles = [
    { uiStyle: 'modern', phoneInset: 6, desktopInset: '16px' },
    { uiStyle: 'classic', phoneInset: 8, desktopInset: '24px' },
] as const;
const touchSize = 40;
const layoutTolerance = 3;
const phones = [
    { width: 320, height: 720 },
    { width: 390, height: 844 },
];

// A new diary still has the full catalogue, with zero progress on every medal.
const milestones = [
    ['meals', 'TotalMeals', { meals_1: 1, meals_10: 10, meals_50: 50, meals_100: 100, meals_250: 250, meals_500: 500 }],
    ['streak', 'LongestStreak', { streak_3: 3, streak_7: 7, streak_14: 14, streak_30: 30, streak_60: 60, streak_100: 100 }],
    ['habits', 'TotalDiaryDays', { diary_days_7: 7, diary_days_30: 30 }],
    ['habits', 'TotalWaterDays', { water_days_7: 7 }],
    ['habits', 'TotalRecipes', { recipes_1: 1 }],
    [
        'academy',
        'TotalAcademyArticlesRead',
        { academy_articles_1: 1, academy_articles_5: 5, academy_articles_10: 10, academy_articles_25: 25 },
    ],
] as const;
const emptyDiary = {
    currentStreak: 0,
    longestStreak: 0,
    totalMealsLogged: 0,
    healthScore: 0,
    weeklyAdherence: 0,
    badges: milestones.flatMap(([category, metric, thresholds]) =>
        Object.entries(thresholds).map(([key, threshold]) => ({ key, category, metric, threshold, progress: 0, isEarned: false })),
    ),
};

async function openAchievementsAsync(page: Page, uiStyle: 'modern' | 'classic', onLoading?: () => Promise<void>): Promise<void> {
    const session = await installClientAuthApiAsync(page, userFixture({ language: 'ru', uiStyle }));
    session.authenticated = true;
    const response = jsonFixture(contract, 'GET', path, emptyDiary);
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
        release = resolve;
    });
    await page.route(
        url => url.pathname === path,
        async route => {
            await pending;
            await route.fulfill(response);
        },
    );
    try {
        await page.goto('/gamification', { waitUntil: 'domcontentloaded' });
        await expect(page.locator('html')).toHaveAttribute('data-ui-style', uiStyle);
        await expect(page.locator('html')).toHaveAttribute('data-i18n-ready', 'ru');
        await onLoading?.();
    } finally {
        release();
    }
    await expect(page.locator('button.medal')).toHaveCount(emptyDiary.badges.length);
    await page.evaluate(async () => document.fonts.ready);
}

async function measureLayoutAsync(root: Locator): Promise<{ statsHeight: number; collectionTop: number }> {
    const stats = root.locator('.habit-path__stats');
    await expect(stats).toBeVisible();
    await stats.evaluate(async () => document.fonts.ready);
    const statsHeight = await stats.evaluate(element => element.getBoundingClientRect().height);
    const collectionTop = await root.locator('.collection').evaluate(element => element.getBoundingClientRect().top);
    return { statsHeight, collectionTop };
}

test.use({ serviceWorkers: 'block', locale: 'ru-RU' });

test.describe('gamification touch layout', () => {
    test.use({ hasTouch: true, isMobile: true });

    for (const { uiStyle, phoneInset } of styles) {
        for (const { width, height } of phones) {
            test(`medal disclosure supports taps and keyboard in ${uiStyle} at ${width}px`, async ({ page }) => {
                await page.setViewportSize({ width, height });
                await openAchievementsAsync(page, uiStyle);
                const medal = page.locator('[data-badge="academy_articles_5"]');
                const details = page.locator('.medal-details');
                const close = details.getByRole('button');
                const resting = await medal.evaluate(element => getComputedStyle(element).backgroundColor);
                await medal.tap();
                await expect(medal).toHaveAttribute('aria-expanded', 'true');
                await expect(details).toContainText('Любознательный читатель');
                const inset = await details.evaluate(element => {
                    const shelf = element.closest('.shelf');
                    if (shelf === null) {
                        throw new Error('Expected a medal shelf');
                    }
                    return shelf.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
                });
                expect(inset).toBeCloseTo(phoneInset);
                const size = await close.evaluate(element => {
                    const frame = element.closest('.medal-details')?.getBoundingClientRect();
                    const rect = element.getBoundingClientRect();
                    return {
                        inside:
                            frame !== undefined &&
                            rect.left >= frame.left &&
                            rect.right <= frame.right &&
                            rect.top >= frame.top &&
                            rect.bottom <= frame.bottom,
                        target: Math.min(rect.width, rect.height),
                    };
                });
                expect(size.inside).toBe(true);
                expect(size.target).toBeGreaterThanOrEqual(touchSize);
                await medal.tap();
                await expect(details).toBeHidden();
                await expect(medal).toHaveCSS('background-color', resting);
                await medal.press('Enter');
                await expect(details).toBeVisible();
                await page.keyboard.press('Escape');
                await expect(details).toBeHidden();
                await expect(medal).toBeFocused();
                await medal.tap();
                await close.tap();
                await expect(medal).toHaveAttribute('aria-expanded', 'false');
            });
        }

        test(`empty diary stats stay on one row through loading in ${uiStyle} at 928px`, async ({ page }) => {
            await page.setViewportSize({ width: 928, height: 1024 });
            let skeleton!: Awaited<ReturnType<typeof measureLayoutAsync>>;
            await openAchievementsAsync(page, uiStyle, async () => {
                skeleton = await measureLayoutAsync(page.locator('fd-gamification-skeleton'));
            });
            const content = page.locator('fd-gamification-habit-path');
            const loaded = await measureLayoutAsync(content);
            expect(Math.abs(loaded.statsHeight - skeleton.statsHeight)).toBeLessThanOrEqual(layoutTolerance);
            expect(Math.abs(loaded.collectionTop - skeleton.collectionTop)).toBeLessThanOrEqual(layoutTolerance);
            const centers = await content.locator('.habit-path__stats > span:visible').evaluateAll(elements =>
                elements.map(element => {
                    const rect = element.getBoundingClientRect();
                    return rect.top + rect.height / 2;
                }),
            );
            expect(centers.length).toBeGreaterThan(1);
            expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
        });
    }
});

for (const { uiStyle, desktopInset } of styles) {
    test(`gamification banner and collection share ${uiStyle} desktop insets`, async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 950 });
        await openAchievementsAsync(page, uiStyle);
        await expect(page.locator('.habit-path__next')).toHaveCSS('padding-left', desktopInset);
        for (const section of ['.habit-path__stats', '.collection .fd-ui-card']) {
            await expect(page.locator(section)).toHaveCSS('padding-inline', desktopInset);
        }
    });
}
