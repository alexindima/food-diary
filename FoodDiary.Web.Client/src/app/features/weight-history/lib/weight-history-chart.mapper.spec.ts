import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import { buildWeightEntryViewModels, buildWeightHistoryChartPoints } from './weight-history-chart.mapper';

const AVERAGE_WEIGHT = 72;
const CURRENT_YEAR = 2026;
const POINTS: WeightEntrySummaryPoint[] = [
    { startDate: calendarDate('2026-05-02T00:00:00Z'), endDate: calendarDate('2026-05-02T23:59:59Z'), averageWeightKg: AVERAGE_WEIGHT },
    { startDate: calendarDate('2026-05-01T00:00:00Z'), endDate: calendarDate('2026-05-01T23:59:59Z'), averageWeightKg: 0 },
];

describe('weight history chart mapper', () => {
    it('sorts summary points and maps empty averages to gaps', () => {
        const points = buildWeightHistoryChartPoints(POINTS, 'en', CURRENT_YEAR);

        expect(points).toEqual([
            { label: '01\nMay', value: null },
            { label: '02\nMay', value: AVERAGE_WEIGHT },
        ]);
    });

    it('adds the year when the range is not entirely within the current year', () => {
        const points = buildWeightHistoryChartPoints(
            [
                {
                    startDate: calendarDate('2025-12-31T00:00:00Z'),
                    endDate: calendarDate('2025-12-31T23:59:59Z'),
                    averageWeightKg: AVERAGE_WEIGHT,
                },
                {
                    startDate: calendarDate('2026-01-01T00:00:00Z'),
                    endDate: calendarDate('2026-01-01T23:59:59Z'),
                    averageWeightKg: AVERAGE_WEIGHT,
                },
            ],
            'en',
            CURRENT_YEAR,
        );

        expect(points.map(point => point.label)).toEqual(['31\nDec\n2025', '01\nJan\n2026']);
    });

    it('uses short localized month labels', () => {
        const points = buildWeightHistoryChartPoints(
            [
                {
                    startDate: calendarDate('2026-07-05T00:00:00Z'),
                    endDate: calendarDate('2026-07-05T23:59:59Z'),
                    averageWeightKg: AVERAGE_WEIGHT,
                },
            ],
            'ru',
            CURRENT_YEAR,
        );

        expect(points[0]?.label).toBe('05\nиюл.');
    });

    it('builds entry view models with localized numeric dates', () => {
        const items = buildWeightEntryViewModels(
            [
                {
                    revision: 'original-revision',
                    id: entityId<'weight-entry'>('w-1'),
                    userId: entityId<'user'>('u-1'),
                    date: calendarDate('2026-05-15T00:00:00Z'),
                    weightKg: 71.5,
                },
            ],
            'en',
        );

        expect(items).toEqual([
            {
                entry: {
                    revision: 'original-revision',
                    id: entityId<'weight-entry'>('w-1'),
                    userId: entityId<'user'>('u-1'),
                    date: calendarDate('2026-05-15T00:00:00Z'),
                    weightKg: 71.5,
                },
                dateLabel: '05/15/2026',
            },
        ]);
    });
});

describe('Chart date boundaries', () => {
    it('keeps malformed dates visible rather than crashing and preserves gaps', () => {
        const entry = {
            revision: 'original-revision',
            id: entityId<'weight-entry'>('invalid'),
            userId: entityId<'user'>('u'),
            date: calendarDate('invalid'),
            weightKg: 80,
        };
        expect(requiredItem(buildWeightEntryViewModels([entry], 'ru'), 0).dateLabel).toBe('invalid');
        expect(
            buildWeightHistoryChartPoints(
                [{ startDate: calendarDate('invalid'), endDate: calendarDate('invalid'), averageWeightKg: 0 }],
                'ru',
            ),
        ).toEqual([{ label: 'invalid', value: null }]);
        expect(buildWeightHistoryChartPoints([], 'ru')).toEqual([]);
    });
    it.each([
        { locale: 'en', date: '2025-09-01', expected: '01\nSep\n2025' },
        { locale: 'ru', date: '2025-09-01', expected: '01\nсент.\n2025' },
        { locale: 'en', date: '2025-05-01', expected: '01\nMay\n2025' },
    ])('labels $locale dates from earlier years', ({ locale, date, expected }) => {
        expect(
            requiredItem(
                buildWeightHistoryChartPoints(
                    [{ startDate: calendarDate(date), endDate: calendarDate(date), averageWeightKg: 80 }],
                    locale,
                    CURRENT_YEAR,
                ),
                0,
            ).label,
        ).toBe(expected);
    });
});

describe('weight calendar date regressions', () => {
    it.each(['2026-09-30', '2026-09-30T00:00:00', '2026-09-30T00:00:00Z'])('preserves calendar day %s independently of timezone', date => {
        expect(
            requiredItem(
                buildWeightEntryViewModels(
                    [
                        {
                            revision: 'original-revision',
                            id: entityId<'weight-entry'>('entry'),
                            userId: entityId<'user'>('user'),
                            date: calendarDate(date),
                            weightKg: 68.5,
                        },
                    ],
                    'ru',
                ),
                0,
            ).dateLabel,
        ).toBe('30.09.2026');
    });
    it('labels both ends of an aggregate bucket', () => {
        const points = buildWeightHistoryChartPoints(
            [{ startDate: calendarDate('2026-09-29T00:00:00'), endDate: calendarDate('2026-09-30T00:00:00'), averageWeightKg: 68.5 }],
            'ru',
            CURRENT_YEAR,
        );
        expect(requiredItem(points, 0).label).toBe('29\nсент. – 30\nсент.');
    });
});
