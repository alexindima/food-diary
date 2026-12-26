import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import { buildWeightEntryViewModels, buildWeightHistoryChartPoints, buildWeightHistoryTrend } from './weight-history-chart.mapper';

const START = 76.2;
const END = 75;
const BEFORE_END = 75.2;
const DECEMBER_FIRST = '2026-12-01';
const DECEMBER_LAST = '2026-12-22';
const EXPECTED_DELTA = -1.2;
const EXPECTED_AVERAGE = 75.46667;
const Y_TICKS = 5;
const PERCENT = 100;
const DAY_COUNT = 21;

function point(day: string, averageWeightKg: number): WeightEntrySummaryPoint {
    return { startDate: calendarDate(day), endDate: calendarDate(day), averageWeightKg };
}

function trend(points: WeightEntrySummaryPoint[]): ReturnType<typeof buildWeightHistoryTrend> {
    return buildWeightHistoryTrend(buildWeightHistoryChartPoints(points, 'ru'), 'ru', value => value, null);
}

describe('weight history chart mapper', () => {
    it('uses valid measurements in date order without empty days or multi-day averages', () => {
        const points = buildWeightHistoryChartPoints(
            [
                point(DECEMBER_LAST, END),
                point('invalid', END),
                point('2026-12-08', 0),
                { ...point('2026-12-09', START), endDate: calendarDate('2026-12-11') },
                point(DECEMBER_FIRST, START),
            ],
            'en',
        );
        expect(points.map(p => p.date)).toEqual([DECEMBER_FIRST, DECEMBER_LAST]);
        expect(points.map(p => p.value)).toEqual([START, END]);
    });

    it('does not infer a trend from an empty period or a single weight', () => {
        expect(trend([])).toBeNull();
        expect(trend([point(DECEMBER_LAST, END)])).toBeNull();
    });

    it('keeps both consecutive measurements and their signed change', () => {
        const result = trend([point('2026-12-21', START), point(DECEMBER_LAST, END)]);
        expect(result?.points).toHaveLength(2);
        expect(result?.ticks).toHaveLength(2);
        expect(result?.delta).toBeCloseTo(EXPECTED_DELTA);
        expect(result?.icon).toBe('trending_down');
        expect(result?.line).toContain(' L100,');
    });

    it('computes statistics from measurements, positioning them by elapsed days across a break', () => {
        const result = trend([point(DECEMBER_LAST, END), point('2026-12-21', BEFORE_END), point(DECEMBER_FIRST, START)]);
        expect(result?.minimum).toBe(END);
        expect(result?.maximum).toBe(START);
        expect(result?.average).toBeCloseTo(EXPECTED_AVERAGE);
        expect(result?.delta).toBeCloseTo(EXPECTED_DELTA);
        expect(result?.points[1]?.x).toBeCloseTo((PERCENT * (DAY_COUNT - 1)) / DAY_COUNT);
        expect(result?.line.startsWith('M0,')).toBe(false);
        expect(result?.dateRange).toContain('декабря');
    });

    it.each([
        [END, 'trending_flat'],
        [START, 'trending_up'],
    ] as const)('handles gains and flat trends at %s', (weight, icon) => {
        const result = trend([point('2026-12-21', END), point(DECEMBER_LAST, weight)]);
        expect(result?.icon).toBe(icon);
        expect(result?.grid).toHaveLength(Y_TICKS);
        expect(result?.points).toHaveLength(2);
        expect(result?.points.every(p => Number.isFinite(p.y))).toBe(true);
    });

    it('includes both years when the period crosses a year boundary', () => {
        const result = trend([point('2025-12-31', START), point('2026-01-02', END)]);
        expect(result?.dateRange).toContain('2025');
        expect(result?.dateRange).toContain('2026');
    });
});

describe('weight calendar date regressions', () => {
    it.each(['2026-09-30', '2026-09-30T00:00:00', '2026-09-30T00:00:00Z'])('preserves calendar day %s independently of timezone', date => {
        const chart = requiredItem(buildWeightHistoryChartPoints([point(date, START)], 'en'), 0);
        expect(chart.date).toBe('2026-09-30');
        expect(chart.label).toContain('September 30, 2026');
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('entry'),
            userId: entityId<'user'>('user'),
            date: calendarDate(date),
            weightKg: START,
        };
        expect(requiredItem(buildWeightEntryViewModels([entry], 'ru'), 0)).toEqual({ entry, dateLabel: '30.09.2026' });
        expect(requiredItem(buildWeightEntryViewModels([entry], 'en'), 0).dateLabel).toBe('09/30/2026');
    });

    it('leaves malformed entry labels visible without plotting them', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('invalid'),
            userId: entityId<'user'>('u'),
            date: calendarDate('invalid'),
            weightKg: START,
        };
        expect(requiredItem(buildWeightEntryViewModels([entry], 'ru'), 0).dateLabel).toBe('invalid');
    });
});
