import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ClientPeriodComparison } from '../../../../../shared/models/dashboard.data';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { DEFAULT_CLIENT_VALUE_FORMATTING } from '../../../lib/client-value-formatting';
import { compareNutrition, recordedCalories } from './client-nutrition-comparison';
import { nutritionDays, nutritionWeek, periodLabel } from './client-nutrition-days';
import { clientMeasures } from './client-nutrition-summary';
import { clientPeriodMetrics } from './client-period-metrics';

const WEEK = 7;
const periods: ClientPeriodComparison = {
    previousFrom: calendarDate('2026-12-24'),
    previousTo: calendarDate('2026-12-30'),
    averageProteins: null,
    averageCarbs: null,
    averageFats: null,
    averageFiber: null,
    days: [],
    currentMetrics: {
        weight: { average: 72.4, count: 3 },
        waist: { average: 81, count: 2 },
        hydration: null,
        fasting: { average: 840, count: 4 },
    },
    previousMetrics: {
        weight: { average: 72.9, count: 2 },
        waist: null,
        hydration: { average: 1560, count: 2 },
        fasting: { average: 810, count: 3 },
    },
};
const formatting = {
    system: new MeasurementSystemService(),
    format: DEFAULT_CLIENT_VALUE_FORMATTING,
    locale: 'ru',
    translate: (key: string, params?: Record<string, string | number>): string =>
        key === 'CLIENT_PERIODS.MINUTES' ? `${params?.['count']} min` : key,
};

describe('client period metric cards', () => {
    it('keeps zero changes neutral and shows metric weights', () => {
        const metrics = clientPeriodMetrics(
            { ...periods, previousMetrics: periods.currentMetrics },
            DEFAULT_DIETOLOGIST_PERMISSIONS,
            WEEK,
            formatting,
        );
        expect(metrics[0]).toMatchObject({ value: '72.4 kg', delta: '0 kg' });
    });
    it('converts body goals without changing the water and step targets', () => {
        const system = new MeasurementSystemService();
        system.setSystem('imperial');
        const measures = clientMeasures(
            null,
            DEFAULT_DIETOLOGIST_PERMISSIONS,
            { id: entityId<'user'>('client'), desiredWeightKg: 72.4, stepGoal: 9000, hydrationGoal: 2000 },
            { ...formatting, system },
        );
        expect(measures.map(item => item.target)).toEqual(['159.6 lb', '2000 ml', '9000']);
    });
    it('rejects reversed or excessive ranges, and keeps missing averages distinct from zero', () => {
        const start = '2026-01-02';
        const end = '2026-01-01';
        expect(periodLabel(start, end, 'en')).toBe('');
        expect(nutritionDays(start, end, [], 'en')).toEqual([]);
        expect(nutritionDays('2020-01-01', end, [], 'en')).toEqual([]);
        expect(compareNutrition([], periods, 'en', formatting.format)).toBeNull();
        const days = nutritionDays(
            end,
            start,
            [
                { date: end, calories: 0 },
                { date: start, calories: 0, fiber: 2 },
            ],
            'en',
        );
        expect(days.map(day => day.hasMeals)).toEqual([false, true]);
        expect(recordedCalories(days[1])).toBe(0);
        expect(recordedCalories({ ...requiredItem(days, 1), hasMeals: true, point: undefined })).toBeNull();
        expect(nutritionWeek(days, 'unknown').days).toEqual(days);
    });
    it('only shows changes for authorized metrics with two values', () => {
        const metrics = clientPeriodMetrics(periods, { ...DEFAULT_DIETOLOGIST_PERMISSIONS, shareWeight: false }, WEEK, formatting);
        expect(metrics.map(metric => metric.key)).toEqual(['waist', 'hydration', 'fasting']);
        expect(metrics[0]).toMatchObject({ value: '81 cm', previous: 'CLIENT_PERIODS.NO_PREVIOUS', delta: null });
        expect(metrics[1]).toMatchObject({ value: null, delta: null });
        expect(metrics[2]).toMatchObject({ value: '14 h', delta: '+30 min', count: 'CLIENT_PERIODS.SESSIONS.FEW' });
    });

    it('does not reveal history for hidden metrics or calculate changes against missing values', () => {
        const access = { ...DEFAULT_DIETOLOGIST_PERMISSIONS, shareWeight: false, shareHydration: false, shareFasting: false };
        expect(clientPeriodMetrics(periods, access, WEEK, formatting)).toEqual([
            expect.objectContaining({ key: 'waist', previous: null, delta: null }),
        ]);
    });

    it('subtracts displayed measurements in the selected units', () => {
        const system = new MeasurementSystemService();
        system.setSystem('imperial');
        const metrics = clientPeriodMetrics(periods, DEFAULT_DIETOLOGIST_PERMISSIONS, WEEK, { ...formatting, system });
        expect(metrics[0]).toMatchObject({ value: '159.6 lb', delta: '−1.1 lb', count: 'CLIENT_PERIODS.MEASUREMENTS.FEW' });
    });
});
