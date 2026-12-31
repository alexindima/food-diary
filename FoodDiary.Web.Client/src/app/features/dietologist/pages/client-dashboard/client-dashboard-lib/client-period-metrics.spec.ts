import { describe, expect, it } from 'vitest';

import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ClientPeriodComparison } from '../../../../../shared/models/dashboard.data';
import { DEFAULT_DIETOLOGIST_PERMISSIONS } from '../../../../../shared/models/dietologist.data';
import { calendarDate } from '../../../../../shared/models/semantics/date-value';
import { DEFAULT_CLIENT_VALUE_FORMATTING } from '../../../lib/client-value-formatting';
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
