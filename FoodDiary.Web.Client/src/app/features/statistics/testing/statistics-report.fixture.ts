import type { StatisticsBucket, StatisticsReport } from '../models/statistics-report';

const BREAKFAST = 450;
const LUNCH = 800;
const DINNER = 500;
const SNACK = 150;

export function statisticsBucketFixture(overrides: Partial<StatisticsBucket> = {}): StatisticsBucket {
    return {
        start: new Date('2026-12-22T00:00:00'),
        end: new Date('2026-12-22T23:59:59'),
        days: 1,
        tracked: 1,
        values: { calories: 1900, protein: 110, fat: 60, carbs: 230, fiber: 20, water: 1900 },
        goals: { calories: 2000, protein: 125, fat: 60, carbs: 240, fiber: 25, water: 2000 },
        previous: { calories: 1850, protein: 105, fat: 60, carbs: 225, fiber: 22, water: 1750 },
        parts: [BREAKFAST, LUNCH, DINNER, SNACK, 0],
        ...overrides,
    };
}

export function statisticsReportFixture(overrides: Partial<StatisticsReport> = {}): StatisticsReport {
    const day = statisticsBucketFixture();
    return {
        metric: 'calories',
        mode: 'bars',
        compare: false,
        comparisonAvailable: true,
        grain: 'day',
        buckets: [day],
        selectedIndex: 0,
        selected: day,
        overall: day,
        mean: false,
        drilled: false,
        chartRange: { start: day.start, end: day.end },
        weekdays: { average: day.values.calories, tracked: 1, days: 1 },
        weekends: { average: null, tracked: 0, days: 0 },
        currentPeriod: { average: day.values.calories, tracked: 1, days: 1 },
        previousPeriod: { average: day.previous.calories, tracked: 1, days: 1 },
        ...overrides,
    };
}
