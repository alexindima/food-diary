import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { calendarDate } from '../models/semantics/date-value';
import { MEASUREMENT_CALENDAR_FETCH_LIMIT } from './measurement-history.constants';
import { MeasurementHistoryCalendar } from './measurement-history-calendar';

it.each([null, '2025-02-29', '2025-02-01T00:00:00Z', '2025-2-1', '2027-05-01'])(
    'keeps the profile month when the dashboard date is absent, invalid or in the future (%s)',
    date => {
        const today = signal(new Date('2026-04-15T12:00:00'));
        const calendar = TestBed.runInInjectionContext(() => new MeasurementHistoryCalendar(today, signal([]), () => of([])));
        calendar.showInitialMonth(date);
        expect(calendar.month()).toBe('2026-04-01');
        expect(calendar.currentRange().end).toEqual(today());
    },
);

it('caps a future custom range at today and ignores unsupported month jumps', () => {
    const date = new Date('2026-04-15T12:00:00');
    const calendar = TestBed.runInInjectionContext(() => new MeasurementHistoryCalendar(signal(date), signal([]), () => of([])));
    calendar.changeRange('custom');
    calendar.customRangeModel.set({ range: { start: date, end: new Date('2026-06-01T12:00:00') } });
    expect(calendar.month()).toBe('2026-04-01');
    const unsupportedJump = -2;
    calendar.shiftMonth(unsupportedJump);
    expect(calendar.selectedRange()).toBe('custom');
    expect(calendar.month()).toBe('2026-04-01');
});

it('avoids a malformed paging cursor if the device calendar leaves the four-digit year range', () => {
    const entries = Array.from({ length: MEASUREMENT_CALENDAR_FETCH_LIMIT }, () => ({ date: calendarDate('2026-04-15') }));
    const fetchPage = vi.fn(() => of(entries));
    const calendar = TestBed.runInInjectionContext(
        () => new MeasurementHistoryCalendar(signal(new Date('+010000-01-01T12:00:00')), signal(entries), fetchPage),
    );
    calendar.shiftMonth(-1);
    TestBed.tick();
    expect(calendar.visibleEntries()).toEqual(entries);
    expect(fetchPage).not.toHaveBeenCalled();
});
