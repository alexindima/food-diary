import { describe, expect, it } from 'vitest';

import type { WeekSummary, WeekTrend } from '../models/weekly-check-in.data';
import { buildWeeklyReview } from './weekly-check-in.mapper';

describe('weekly review mapper', () => {
    it('recognizes the server low-protein suggestion exactly once alongside its legacy keys', () => {
        const review = buildWeeklyReview(createWeek(), createTrends(), ['suggestion.low_protein']);
        expect(review?.insights).toContainEqual(
            expect.objectContaining({ key: 'protein', labelKey: 'WEEKLY_CHECK_IN.INSIGHTS.PROTEIN_LOW' }),
        );

        const legacy = buildWeeklyReview(createWeek(), createTrends(), ['suggestion.low_protein', 'suggestion.add_protein', 'ADD_PROTEIN']);
        expect(legacy?.insights).toEqual(review?.insights);
    });

    it('prioritizes data sufficiency and a logging focus for sparse weeks', () => {
        const review = buildWeeklyReview(createWeek({ daysLogged: 2 }), createTrends({ hydrationChange: 271 }), ['ADD_PROTEIN']);

        expect(review).toMatchObject({
            daysLogged: 2,
            hasEnoughData: false,
            summaryKey: 'WEEKLY_CHECK_IN.SUMMARY.LIMITED',
            focusTarget: 5,
            focusTitleKey: 'WEEKLY_CHECK_IN.FOCUS.LOGGING_TITLE',
        });
        expect(review?.insights.map(insight => insight.key)).toEqual(['hydration', 'protein', 'logging']);
    });

    it.each([
        { daysLogged: 3, reliable: false, target: 5, focus: 'LOGGING' },
        { daysLogged: 4, reliable: true, target: 5, focus: 'LOGGING' },
        { daysLogged: 5, reliable: true, target: 7, focus: 'CONSISTENCY' },
    ])('evaluates data sufficiency and focus independently at $daysLogged days', ({ daysLogged, reliable, target, focus }) => {
        const review = buildWeeklyReview(createWeek({ daysLogged }), createTrends(), []);

        expect(review).toMatchObject({
            hasEnoughData: reliable,
            summaryKey: reliable ? 'WEEKLY_CHECK_IN.SUMMARY.RELIABLE' : 'WEEKLY_CHECK_IN.SUMMARY.LIMITED',
            focusTarget: target,
            focusTitleKey: `WEEKLY_CHECK_IN.FOCUS.${focus}_TITLE`,
        });
    });

    it('does not claim nutrition signals for a week without meal entries', () => {
        const review = buildWeeklyReview(createWeek({ daysLogged: 0, mealsLogged: 0 }), createTrends({ hydrationChange: 271 }), []);
        expect(review?.summaryKey).toBe('WEEKLY_CHECK_IN.SUMMARY.EMPTY');
        expect(review?.insights.map(insight => insight.key)).toEqual(['hydration']);
    });

    it('returns null until weekly data is available', () => {
        expect(buildWeeklyReview(void 0, void 0, [])).toBeNull();
    });
});

function createWeek(overrides: Partial<WeekSummary> = {}): WeekSummary {
    return {
        totalCalories: 1740,
        avgDailyCalories: 870,
        avgProteins: 34.6,
        avgFats: 33.6,
        avgCarbs: 111.4,
        mealsLogged: 3,
        daysLogged: 2,
        weightStart: 113,
        weightEnd: 113,
        waistStart: null,
        waistEnd: null,
        totalHydrationMl: 542,
        avgDailyHydrationMl: 271,
        ...overrides,
    };
}

function createTrends(overrides: Partial<WeekTrend> = {}): WeekTrend {
    return {
        calorieChange: -182,
        proteinChange: -1.2,
        fatChange: 0,
        carbChange: 0,
        weightChange: 0,
        waistChange: null,
        hydrationChange: 0,
        mealsLoggedChange: 0,
        ...overrides,
    };
}
