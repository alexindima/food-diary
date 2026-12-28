import { describe, expect, it } from 'vitest';

import { HOURS_PER_DAY } from '../../../../shared/lib/time.constants';
import { DEFAULT_FASTING_PLAN } from '../../lib/fasting-plan';
import { dialPosition, scheduleFor } from './fasting-schedule';

const language = 'en';

describe('Fasting schedule preview', () => {
    it('uses the profile clock for an overnight window across New Year in a fractional offset zone', () => {
        const timeZone = 'Asia/Kathmandu';
        const start = new Date('2026-12-31T14:15:00Z');
        const schedule = scheduleFor(DEFAULT_FASTING_PLAN, start, start, { language, timeZone });
        expect(schedule.rows.map(row => row.time)).toEqual(['Today, 20:00 – Tomorrow, 12:00', 'Tomorrow, 12:00 – 20:00']);
        const startHour = 20;
        expect(dialPosition(start, timeZone)).toBeCloseTo(startHour / HOURS_PER_DAY);
    });

    it('counts elapsed hours through the daylight saving transition and uses the local time for the end pin', () => {
        const timeZone = 'America/New_York';
        const start = new Date('2026-03-08T01:00:00Z');
        const schedule = scheduleFor(DEFAULT_FASTING_PLAN, start, start, { language, timeZone });
        expect(schedule.rows.map(row => row.time)).toEqual(['Today, 20:00 – Tomorrow, 13:00', 'Tomorrow, 13:00 – 21:00']);
        const endHour = 13;
        expect(dialPosition(new Date('2026-03-08T17:00:00Z'), timeZone)).toBeCloseTo(endHour / HOURS_PER_DAY);
    });

    it('opens the first planned eating window at the end of the fasting days, including a midnight crossing', () => {
        const timeZone = 'UTC';
        const start = new Date('2026-08-20T19:00:00Z');
        const plan = { ...DEFAULT_FASTING_PLAN, mode: 'cyclic' as const, fastDays: 2, eatDays: 3, eatWindowHours: 11 };
        const schedule = scheduleFor(plan, start, start, { language, timeZone });
        expect(schedule.rows.map(row => row.value)).toEqual([plan.fastDays, plan.eatDays]);
        expect(schedule.firstWindow).toBe('Aug 22, 19:00 – Aug 23, 06:00');
    });

    it('does not add a recurring eating window to a single extended timer', () => {
        const start = new Date('2026-08-20T06:00:00Z');
        const plan = { ...DEFAULT_FASTING_PLAN, mode: 'extended' as const, extendedHours: 36 };
        const schedule = scheduleFor(plan, start, start, { language, timeZone: 'UTC' });
        expect(schedule.rows.map(row => row.time)).toEqual(['Today, 06:00', 'Tomorrow, 18:00']);
        expect(schedule.firstWindow).toBeUndefined();
    });
});
