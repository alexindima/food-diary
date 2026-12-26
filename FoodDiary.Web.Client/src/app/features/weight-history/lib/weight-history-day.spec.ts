import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { MS_PER_HOUR, MS_PER_SECOND } from '../../../shared/lib/time.constants';
import { injectWeightHistoryDay, untilNextWeightDay } from './weight-history-day';

const SPRING_DAY_HOURS = 23;
const AUTUMN_DAY_HOURS = 25;

describe('Profile calendar day for weight history', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it.each([
        ['Asia/Kathmandu', '2027-01-01'],
        ['America/Los_Angeles', '2026-12-31'],
    ])('keeps the profile date for %s even when the device uses another zone', (zone, date) => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-31T18:30:00Z'));
        const today = TestBed.runInInjectionContext(() => injectWeightHistoryDay(signal(zone)));
        expect(formatDateInputValue(today())).toBe(date);
    });

    it.each([
        ['2026-03-08T05:00:00Z', SPRING_DAY_HOURS],
        ['2026-11-01T04:00:00Z', AUTUMN_DAY_HOURS],
    ] as const)('schedules midnight across daylight saving changes from %s', (time, hours) => {
        const zone = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
        const delay = untilNextWeightDay(zone, Date.parse(time));
        expect(delay).toBeGreaterThanOrEqual(hours * MS_PER_HOUR);
        expect(delay).toBeLessThan(hours * MS_PER_HOUR + MS_PER_SECOND);
    });
});
