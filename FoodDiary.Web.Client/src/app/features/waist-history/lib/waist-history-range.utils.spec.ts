import { describe, expect, it } from 'vitest';

import {
    buildDefaultWaistHistoryCustomRange,
    buildWaistHistoryFiltersForRange,
    calculateWaistHistoryRangeDates,
    formatWaistHistoryDateInput,
    isWaistHistoryRange,
    normalizeEndOfDay,
    normalizeStartOfDay,
} from './waist-history-range.utils';

const NOW = new Date('2026-05-15T12:00:00Z');

describe('waist history range utils', () => {
    it('validates supported range values', () => {
        expect(isWaistHistoryRange('week')).toBe(true);
        expect(isWaistHistoryRange('month')).toBe(true);
        expect(isWaistHistoryRange('quarter')).toBe(true);
        expect(isWaistHistoryRange('halfYear')).toBe(true);
        expect(isWaistHistoryRange('year')).toBe(true);
        expect(isWaistHistoryRange('custom')).toBe(true);
        expect(isWaistHistoryRange('unsupported')).toBe(false);
    });

    it('calculates preset ranges from the current date', () => {
        const localNoon = new Date('2026-05-15T12:00:00');
        expect(calculateWaistHistoryRangeDates('week', null, localNoon).start).toEqual(new Date('2026-05-09T12:00:00'));
        expect(calculateWaistHistoryRangeDates('month', null, localNoon).start).toEqual(new Date('2026-05-01T00:00:00'));
        expect(calculateWaistHistoryRangeDates('quarter', null, localNoon).start).toEqual(new Date('2026-02-15T12:00:00'));
        expect(calculateWaistHistoryRangeDates('halfYear', null, localNoon).start).toEqual(new Date('2025-11-15T12:00:00'));
        expect(calculateWaistHistoryRangeDates('year', null, localNoon).start).toEqual(new Date('2025-05-16T12:00:00'));
    });

    it('uses custom dates when provided', () => {
        const range = calculateWaistHistoryRangeDates(
            'custom',
            { start: new Date('2026-01-01T00:00:00Z'), end: new Date('2026-02-01T00:00:00Z') },
            NOW,
        );

        expect(range.start.toISOString()).toBe('2026-01-01T00:00:00.000Z');
        expect(range.end.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    });

    it('builds normalized filters and summary quantization', () => {
        const filters = buildWaistHistoryFiltersForRange('custom', {
            start: new Date('2026-05-01T15:00:00'),
            end: new Date('2026-05-15T10:00:00'),
        });

        expect(filters.summaryParams).toEqual({
            dateFrom: '2026-05-01T00:00:00.000Z',
            dateTo: '2026-05-15T23:59:59.999Z',
            quantizationDays: 1,
        });
    });

    it('preserves daily measurement dates when widening a month to three months', () => {
        const filters = buildWaistHistoryFiltersForRange('quarter', null, new Date('2026-12-26T12:00:00'));
        expect(filters.summaryParams).toEqual({
            dateFrom: '2026-09-26T00:00:00.000Z',
            dateTo: '2026-12-26T23:59:59.999Z',
            quantizationDays: 1,
        });
    });

    it('normalizes day boundaries and date input format', () => {
        const date = new Date('2026-05-15T12:34:56');

        expect(normalizeStartOfDay(date).toISOString()).toBe('2026-05-15T00:00:00.000Z');
        expect(normalizeEndOfDay(date).toISOString()).toBe('2026-05-15T23:59:59.999Z');
        expect(formatWaistHistoryDateInput(date)).toBe('2026-05-15');
    });

    it('builds default custom range around now', () => {
        const range = buildDefaultWaistHistoryCustomRange(NOW);

        expect(range.start.toISOString()).toBe('2026-04-15T12:00:00.000Z');
        expect(range.end.toISOString()).toBe('2026-05-15T12:00:00.000Z');
    });
});
