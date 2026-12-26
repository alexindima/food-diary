import { describe, expect, it } from 'vitest';

import {
    buildDefaultWeightHistoryCustomRange,
    buildWeightHistoryFiltersForRange,
    calculateWeightHistoryRangeDates,
    formatWeightHistoryDateInput,
    isWeightHistoryRange,
    normalizeEndOfDay,
    normalizeStartOfDay,
} from './weight-history-range.utils';

const NOW = new Date('2026-05-15T12:00:00Z');

describe('weight history range utils', () => {
    it('validates supported range values', () => {
        expect(isWeightHistoryRange('week')).toBe(true);
        expect(isWeightHistoryRange('month')).toBe(true);
        expect(isWeightHistoryRange('quarter')).toBe(true);
        expect(isWeightHistoryRange('halfYear')).toBe(true);
        expect(isWeightHistoryRange('year')).toBe(true);
        expect(isWeightHistoryRange('custom')).toBe(true);
        expect(isWeightHistoryRange('decade')).toBe(false);
    });

    it('calculates preset ranges from the current date', () => {
        const localNoon = new Date('2026-05-15T12:00:00');
        expect(calculateWeightHistoryRangeDates('week', null, localNoon).start).toEqual(new Date('2026-05-09T12:00:00'));
        expect(calculateWeightHistoryRangeDates('month', null, localNoon).start).toEqual(new Date('2026-05-01T00:00:00'));
        expect(calculateWeightHistoryRangeDates('quarter', null, localNoon).start).toEqual(new Date('2026-02-15T12:00:00'));
        expect(calculateWeightHistoryRangeDates('halfYear', null, localNoon).start).toEqual(new Date('2025-11-15T12:00:00'));
        expect(calculateWeightHistoryRangeDates('year', null, localNoon).start).toEqual(new Date('2025-05-16T12:00:00'));
    });

    it('expands both sides of a quarter request to full measurement days', () => {
        const { summaryParams } = buildWeightHistoryFiltersForRange('quarter', null, new Date('2026-12-26T00:30:00'));
        expect(summaryParams).toEqual({
            dateFrom: '2026-09-26T00:00:00.000Z',
            dateTo: '2026-12-26T23:59:59.999Z',
            quantizationDays: 1,
        });
    });

    it('uses custom dates when provided', () => {
        const range = calculateWeightHistoryRangeDates(
            'custom',
            { start: new Date('2026-01-01T00:00:00Z'), end: new Date('2026-02-01T00:00:00Z') },
            NOW,
        );

        expect(range.start.toISOString()).toBe('2026-01-01T00:00:00.000Z');
        expect(range.end.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    });

    it('builds normalized filters and summary quantization', () => {
        const filters = buildWeightHistoryFiltersForRange('custom', {
            start: new Date('2026-05-01T15:00:00'),
            end: new Date('2026-05-15T10:00:00'),
        });

        expect(filters.summaryParams).toEqual({
            dateFrom: '2026-05-01T00:00:00.000Z',
            dateTo: '2026-05-15T23:59:59.999Z',
            quantizationDays: 1,
        });
    });

    it.each(['week', 'month', 'quarter', 'halfYear', 'year', 'custom'] as const)('preserves measurement dates for %s', range => {
        const period = { start: new Date('2024-01-01T00:00:00'), end: new Date('2024-12-31T00:00:00') };
        const { summaryParams } = buildWeightHistoryFiltersForRange(range, period, NOW);
        expect(summaryParams.quantizationDays).toBe(1);
    });

    it('normalizes day boundaries and date input format', () => {
        const date = new Date('2026-05-15T12:34:56');

        expect(normalizeStartOfDay(date).toISOString()).toBe('2026-05-15T00:00:00.000Z');
        expect(normalizeEndOfDay(date).toISOString()).toBe('2026-05-15T23:59:59.999Z');
        expect(formatWeightHistoryDateInput(date)).toBe('2026-05-15');
    });

    it('builds default custom range around now', () => {
        const range = buildDefaultWeightHistoryCustomRange(NOW);

        expect(range.start.toISOString()).toBe('2026-04-15T12:00:00.000Z');
        expect(range.end.toISOString()).toBe('2026-05-15T12:00:00.000Z');
    });
});
