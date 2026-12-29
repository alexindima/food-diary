import { DOCUMENT, PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatDateInputValue } from '../lib/local-date.utils';
import { MS_PER_HOUR, MS_PER_SECOND } from '../lib/time.constants';
import { injectProfileCalendarDay, untilNextProfileDay } from './profile-calendar-day';

const SPRING_DAY_HOURS = 23;
const AUTUMN_DAY_HOURS = 25;

describe('Profile calendar day for measurement history', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ['Asia/Kathmandu', '2027-01-01'],
        ['America/Los_Angeles', '2026-12-31'],
    ])('keeps the profile date for %s even when the device uses another zone', (zone, date) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-31T18:30:00Z'));
        const today = TestBed.runInInjectionContext(() => injectProfileCalendarDay(signal(zone)));
        expect(formatDateInputValue(today())).toBe(date);
    });

    it('refreshes a suspended profile clock on return without waiting for a delayed midnight timer', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-08T19:59:00Z'));
        const today = TestBed.runInInjectionContext(() => injectProfileCalendarDay(signal('Asia/Dubai')));
        TestBed.tick();
        expect(formatDateInputValue(today())).toBe('2026-03-08');
        vi.setSystemTime(new Date('2026-03-08T20:10:00Z'));
        TestBed.inject(DOCUMENT).dispatchEvent(new Event('visibilitychange'));
        expect(formatDateInputValue(today())).toBe('2026-03-09');
    });

    it.each([
        ['2026-03-08T05:00:00Z', SPRING_DAY_HOURS],
        ['2026-11-01T04:00:00Z', AUTUMN_DAY_HOURS],
    ] as const)('schedules midnight across daylight saving changes from %s', (time, hours) => {
        const zone = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
        const delay = untilNextProfileDay(zone, Date.parse(time));
        expect(delay).toBeGreaterThanOrEqual(hours * MS_PER_HOUR);
        expect(delay).toBeLessThan(hours * MS_PER_HOUR + MS_PER_SECOND);
    });
});

it('rolls the calendar forward at local midnight', () => {
    vi.useFakeTimers();
    try {
        vi.setSystemTime(new Date('2026-10-01T14:59:59Z'));
        const today = TestBed.runInInjectionContext(() => injectProfileCalendarDay(signal('Asia/Tokyo')));
        TestBed.tick();
        expect(formatDateInputValue(today())).toBe('2026-10-01');
        vi.advanceTimersByTime(MS_PER_SECOND * 2);
        TestBed.tick();
        expect(formatDateInputValue(today())).toBe('2026-10-02');
    } finally {
        vi.useRealTimers();
    }
});
it('can render the profile date on a server without a midnight timer', () => {
    TestBed.configureTestingModule({ providers: [{ provide: PLATFORM_ID, useValue: 'server' }] });
    const today = TestBed.runInInjectionContext(() => injectProfileCalendarDay(signal('UTC')));
    expect(formatDateInputValue(today())).toBe(new Date().toISOString().split('T')[0]);
});
