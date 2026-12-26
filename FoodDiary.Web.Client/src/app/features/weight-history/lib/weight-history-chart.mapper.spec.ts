import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { buildMeasurementTrend, formatMeasurementPeriod } from '../../../shared/measurements/measurement-chart.mapper';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import { buildWeightEntryViewModels, buildWeightHistoryChartPeriod, buildWeightHistoryChartPoints } from './weight-history-chart.mapper';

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

function trend(
    points: WeightEntrySummaryPoint[],
    dateFrom = DECEMBER_FIRST,
    dateTo = DECEMBER_LAST,
): ReturnType<typeof buildMeasurementTrend> {
    return buildMeasurementTrend(buildWeightHistoryChartPoints(points, 'ru'), buildWeightHistoryChartPeriod({ dateFrom, dateTo }), {
        locale: 'ru',
        displayValue: value => value,
        goal: null,
    });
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

    it('shows a single measurement on its date without inferring a change', () => {
        expect(trend([])).toBeNull();
        const single = trend([point(DECEMBER_LAST, END)]);
        expect(single?.points).toHaveLength(1);
        expect(single?.points[0]?.x).toBe(PERCENT);
        expect(single?.delta).toBeNull();
        expect(single?.line).toBe('');
    });

    it('keeps both consecutive measurements and their signed change', () => {
        const result = trend([point('2026-12-21', START), point(DECEMBER_LAST, END)], '2026-12-21');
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
        expect(result?.line).toContain(' L100,');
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
        const period = buildWeightHistoryChartPeriod({ dateFrom: '2025-12-31', dateTo: '2026-01-02' });
        const label = formatMeasurementPeriod(period, 'ru');
        expect(label).toContain('2025');
        expect(label).toContain('2026');
    });
});

describe('weight chart period', () => {
    it('extends the axis even when no extra measurements exist in the larger request', () => {
        const points = [point(DECEMBER_FIRST, START), point(DECEMBER_LAST, END)];
        const month = trend(points, DECEMBER_FIRST, '2026-12-26');
        const quarter = trend(points, '2026-09-26T00:00:00.000Z', '2026-12-26T23:59:59.999Z');
        if (month === null || quarter === null) {
            throw new Error('Both periods should show the December measurements');
        }
        expect(month.points[0]?.x).toBe(0);
        expect(quarter.points[0]?.x).toBeGreaterThan(PERCENT / 2);
        expect(quarter.points[1]?.x).toBeLessThan(PERCENT);
        expect(quarter.ticks[0]?.label).toContain('сент');
        expect(quarter.ticks.at(-1)?.label).toContain('26 дек');
        expect(quarter.delta).toBeCloseTo(EXPECTED_DELTA);
        expect(quarter.average).toBe(month.average);
    });

    it('does not connect points across a single day without a measurement', () => {
        const result = trend([point(DECEMBER_FIRST, START), point('2026-12-02', 0), point('2026-12-03', END)]);
        expect(result?.points).toHaveLength(2);
        expect(result?.line).toBe('');
        expect(result?.area).toBe('');
    });

    it('centres a lone point for a one-day custom range', () => {
        const result = trend([point(DECEMBER_FIRST, START)], DECEMBER_FIRST, DECEMBER_FIRST);
        expect(result?.ticks).toHaveLength(1);
        expect(result?.ticks[0]?.x).toBe(PERCENT / 2);
        expect(result?.points[0]?.x).toBe(PERCENT / 2);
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
