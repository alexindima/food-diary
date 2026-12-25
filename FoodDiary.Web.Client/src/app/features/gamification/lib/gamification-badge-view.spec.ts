import { describe, expect, it } from 'vitest';

import type { Badge } from '../models/gamification.data';
import { buildBadgeCollection } from './gamification-badge-view';

const CURRENT_STREAK = 3;
const LOGGED_MEALS = 100;
const FIRST: Badge = { key: 'meals_1', category: 'meals', metric: 'TotalMeals', threshold: 1, progress: 0, isEarned: false };
const STREAK: Badge = { key: 'streak_7', category: 'streak', metric: 'LongestStreak', threshold: 7, progress: 0, isEarned: false };
const ARTICLE: Badge = {
    key: 'academy_articles_5',
    category: 'academy',
    metric: 'TotalAcademyArticlesRead',
    threshold: 5,
    progress: 0,
    isEarned: false,
};
const RECIPE: Badge = { key: 'recipes_1', category: 'habits', metric: 'TotalRecipes', threshold: 1, progress: 0, isEarned: false };

describe('buildBadgeCollection', () => {
    it('recommends the first meal on a tie and keeps the configured medal order', () => {
        const larger = { ...FIRST, key: 'meals_250', threshold: 250 };
        const catalog = [STREAK, larger, RECIPE, ARTICLE, FIRST];
        const result = buildBadgeCollection(catalog, 0, 0, 'ru');

        expect(result.next?.key).toBe(FIRST.key);
        expect(result.groups.map(group => group.key)).toEqual(['meals', 'streak', 'habits', 'academy']);
        expect(result.groups.find(group => group.key === 'meals')?.badges.map(badge => badge.key)).toEqual([larger.key, FIRST.key]);
        expect(catalog.map(item => item.key)).toEqual([STREAK.key, larger.key, RECIPE.key, ARTICLE.key, FIRST.key]);
    });

    it('ranks real unearned medals by fraction complete with their own metric, excluding earned and pending ones', () => {
        const result = buildBadgeCollection(
            [
                { ...FIRST, isEarned: true },
                { ...RECIPE, progress: 1 },
                { ...STREAK, progress: 5 },
                { ...ARTICLE, progress: 4 },
            ],
            0,
            0,
            'ru',
        );

        expect(result).toMatchObject({ earned: 1, total: 4 });
        expect(result.next).toMatchObject({
            key: ARTICLE.key,
            current: 4,
            remaining: 1,
            remainingKey: 'GAMIFICATION.UNITS.ARTICLES.ONE',
            unitKey: 'GAMIFICATION.UNITS.ARTICLES.MANY',
        });
        expect(result.groups.find(group => group.key === 'meals')?.badges).toMatchObject([
            { current: 1, statusKey: 'GAMIFICATION.RECEIVED' },
        ]);
        expect(result.groups.find(group => group.key === 'habits')?.badges).toMatchObject([
            { current: 1, statusKey: 'GAMIFICATION.PENDING' },
        ]);
    });

    it('uses the current streak as a fallback and never infers academy progress from meals', () => {
        const result = buildBadgeCollection(
            [
                { ...STREAK, metric: undefined, progress: undefined },
                { ...ARTICLE, metric: undefined, progress: undefined },
            ],
            CURRENT_STREAK,
            LOGGED_MEALS,
            'ru',
        );

        expect(result.next).toMatchObject({ key: STREAK.key, current: 3, remaining: 4, remainingKey: 'GAMIFICATION.UNITS.DAYS.FEW' });
        expect(result.groups.find(group => group.key === 'academy')?.badges).toMatchObject([
            { current: null, statusKey: 'GAMIFICATION.LOCKED' },
        ]);
    });

    it('keeps diary days, water days and recipes in one group with independent conditions', () => {
        const diary = { ...STREAK, key: 'diary_days_7', category: 'habits', metric: 'TotalDiaryDays', progress: 4 };
        const water = { ...diary, key: 'water_days_7', metric: 'TotalWaterDays', progress: 2 };
        const result = buildBadgeCollection([diary, water, RECIPE], 0, 0, 'en');

        expect(result.groups).toHaveLength(1);
        expect(result.groups.flatMap(group => group.badges.map(badge => badge.conditionKey))).toEqual([
            'GAMIFICATION.CONDITIONS.DIARY',
            'GAMIFICATION.CONDITIONS.WATER',
            'GAMIFICATION.CONDITIONS.RECIPES',
        ]);
        expect(result.next?.key).toBe(diary.key);
    });

    it('cannot synthesize a goal from an empty, fully earned or unmeasured collection', () => {
        expect(buildBadgeCollection([], CURRENT_STREAK, LOGGED_MEALS, 'en').next).toBeNull();
        expect(buildBadgeCollection([{ ...STREAK, isEarned: true }], 0, 0, 'en').next).toBeNull();
        const unknown = { ...RECIPE, category: 'custom', metric: 'ExtraActivity', progress: undefined };
        const result = buildBadgeCollection([unknown], 0, 0, 'en');
        expect(result.next).toBeNull();
        expect(result.groups).toMatchObject([{ key: 'other', earned: 0 }]);
    });
});
