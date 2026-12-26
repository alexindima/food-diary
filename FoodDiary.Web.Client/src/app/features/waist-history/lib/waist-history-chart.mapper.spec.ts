import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { WaistEntrySummaryPoint } from '../../../shared/models/waist-entry.data';
import { buildWaistEntryViewModels, buildWaistHistoryChartPoints } from './waist-history-chart.mapper';

const AVERAGE_CIRCUMFERENCE = 82;
const POINTS: WaistEntrySummaryPoint[] = [
    {
        startDate: calendarDate('2026-05-02T00:00:00Z'),
        endDate: calendarDate('2026-05-02T23:59:59Z'),
        averageCircumferenceCm: AVERAGE_CIRCUMFERENCE,
    },
    { startDate: calendarDate('2026-05-01T00:00:00Z'), endDate: calendarDate('2026-05-01T23:59:59Z'), averageCircumferenceCm: 0 },
];

describe('waist history chart mapper', () => {
    it('uses actual dated centimetres in chronological order, without zero-valued gaps', () => {
        const day = calendarDate('2026-04-30');
        const points = buildWaistHistoryChartPoints(
            [...POINTS, { startDate: day, endDate: day, averageCircumferenceCm: AVERAGE_CIRCUMFERENCE + 1 }],
            'en',
        );
        expect(points.map(point => [point.date, point.value])).toEqual([
            [day, AVERAGE_CIRCUMFERENCE + 1],
            ['2026-05-02', AVERAGE_CIRCUMFERENCE],
        ]);
    });

    it('builds entry view models with localized numeric dates', () => {
        const items = buildWaistEntryViewModels(
            [
                {
                    revision: 'original-revision',
                    id: entityId<'waist-entry'>('wa-1'),
                    userId: entityId<'user'>('u-1'),
                    date: calendarDate('2026-05-15T00:00:00Z'),
                    circumferenceCm: 81.5,
                },
            ],
            'en',
        );

        expect(items).toEqual([
            {
                entry: {
                    revision: 'original-revision',
                    id: entityId<'waist-entry'>('wa-1'),
                    userId: entityId<'user'>('u-1'),
                    date: calendarDate('2026-05-15T00:00:00Z'),
                    circumferenceCm: 81.5,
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
            id: entityId<'waist-entry'>('invalid'),
            userId: entityId<'user'>('u'),
            date: calendarDate('invalid'),
            circumferenceCm: 80,
        };
        expect(requiredItem(buildWaistEntryViewModels([entry], 'ru'), 0).dateLabel).toBe('invalid');
        expect(
            buildWaistHistoryChartPoints(
                [{ startDate: calendarDate('invalid'), endDate: calendarDate('invalid'), averageCircumferenceCm: 0 }],
                'ru',
            ),
        ).toEqual([]);
        expect(buildWaistHistoryChartPoints([], 'ru')).toEqual([]);
    });
    it.each([
        { locale: 'en', date: '2025-09-01', expected: 'September 1, 2025' },
        { locale: 'ru', date: '2025-09-01', expected: '1 сентября 2025 г.' },
        { locale: 'ru', date: '2025-03-01', expected: '1 марта 2025 г.' },
        { locale: 'en', date: '2025-05-01', expected: 'May 1, 2025' },
    ])('labels $locale dates from earlier years', ({ locale, date, expected }) => {
        expect(
            requiredItem(
                buildWaistHistoryChartPoints(
                    [{ startDate: calendarDate(date), endDate: calendarDate(date), averageCircumferenceCm: 80 }],
                    locale,
                ),
                0,
            ).label,
        ).toBe(expected);
    });
});

describe('waist calendar date regressions', () => {
    it.each(['2026-09-30', '2026-09-30T00:00:00', '2026-09-30T00:00:00Z'])('preserves calendar day %s independently of timezone', date => {
        expect(
            requiredItem(
                buildWaistEntryViewModels(
                    [
                        {
                            revision: 'original-revision',
                            id: entityId<'waist-entry'>('entry'),
                            userId: entityId<'user'>('user'),
                            date: calendarDate(date),
                            circumferenceCm: 68.5,
                        },
                    ],
                    'ru',
                ),
                0,
            ).dateLabel,
        ).toBe('30.09.2026');
    });
    it('never treats a multi-day aggregate as a measurement', () => {
        const points = buildWaistHistoryChartPoints(
            [
                {
                    startDate: calendarDate('2026-09-29T00:00:00'),
                    endDate: calendarDate('2026-09-30T00:00:00'),
                    averageCircumferenceCm: 68.5,
                },
            ],
            'ru',
        );
        expect(points).toEqual([]);
    });
});
