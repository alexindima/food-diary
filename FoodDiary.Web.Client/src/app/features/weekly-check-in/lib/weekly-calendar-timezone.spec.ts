import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../shared/api/user.service';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import { WeeklyCheckInService } from '../api/weekly-check-in.service';
import { WeeklyGoalService } from '../api/weekly-goal.service';
import { WeeklyCheckInFacade } from './weekly-check-in.facade';
import { reminderOffsetMinutes } from './weekly-dates';

afterEach(() => vi.useRealTimers());

function setup(instant: string, timeZoneId?: string): WeeklyCheckInFacade {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(instant));
    TestBed.configureTestingModule({
        providers: [
            WeeklyCheckInFacade,
            { provide: UserService, useValue: { user: signal({ timeZoneId }) } },
            { provide: WeeklyCheckInService, useValue: { getData: vi.fn((_week: CalendarDate) => NEVER) } },
            { provide: WeeklyGoalService, useValue: { getGoal: vi.fn((_week: CalendarDate) => of(null)) } },
            { provide: MeasurementSystemService, useValue: { system: signal<'metric' | 'imperial'>('metric') } },
        ],
    });
    return TestBed.inject(WeeklyCheckInFacade);
}

describe('weekly goal calendar boundaries in the active timezone', () => {
    it.each([
        { local: '2024-02-29T00:05:00', selected: '2024-02-26', next: '2024-03-04' },
        { local: '2025-12-31T23:55:00', selected: '2025-12-29', next: '2026-01-05' },
        { local: '2026-01-01T00:05:00', selected: '2025-12-29', next: '2026-01-05' },
        { local: '2026-03-08T01:55:00', selected: '2026-03-02', next: '2026-03-09' },
        { local: '2026-03-29T01:55:00', selected: '2026-03-23', next: '2026-03-30' },
        { local: '2026-11-01T01:55:00', selected: '2026-10-26', next: '2026-11-02' },
    ])('keeps local Monday $selected and next Monday $next', ({ local, selected, next }) => {
        const facade = setup(local);
        expect(facade.zone()).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        expect(facade.selectedWeekStartIso()).toBe(selected);
        expect(facade.goalWeekStartIso()).toBe(next);
    });

    it.each([
        { zone: 'Asia/Tokyo', selected: '2026-03-23', next: '2026-03-30' },
        { zone: 'America/New_York', selected: '2026-03-16', next: '2026-03-23' },
    ])('anchors both weeks at Monday in $zone for the same instant', ({ zone, selected, next }) => {
        const facade = setup('2026-03-22T23:30:00Z', zone);
        expect(facade.zone()).toBe(zone);
        expect(facade.selectedWeekStartIso()).toBe(selected);
        expect(facade.goalWeekStartIso()).toBe(next);
    });

    it('falls back to the device zone if the browser cannot resolve the profile zone', () => {
        const facade = setup('2026-03-22T23:30:00', 'Invalid/TimeZone');
        expect(facade.zone()).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        expect(facade.selectedWeekStartIso()).toBe('2026-03-16');
    });
});

describe('weekly reminder time zone offsets', () => {
    it('uses a neutral offset when the formatter omits the zone name', () => {
        const parts = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValueOnce([{ type: 'hour', value: '10' }]);
        try {
            expect(reminderOffsetMinutes('Europe/Berlin', new Date('2026-03-01T09:00:00Z'))).toBe(0);
        } finally {
            parts.mockRestore();
        }
    });

    it.each([
        { zone: 'UTC', at: '2026-03-01T12:00:00Z', minutes: 0 },
        { zone: 'Asia/Kathmandu', at: '2026-03-01T12:00:00Z', minutes: 345 },
        { zone: 'America/New_York', at: '2026-03-08T06:59:00Z', minutes: -300 },
        { zone: 'America/New_York', at: '2026-03-08T07:00:00Z', minutes: -240 },
    ])('uses minutes east of UTC in $zone at $at', ({ zone, at, minutes }) => {
        expect(reminderOffsetMinutes(zone, new Date(at))).toBe(minutes);
    });
});
