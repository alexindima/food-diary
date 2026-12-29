import { describe, expect, it } from 'vitest';

import { fastingDateTime, fastingDayKey, resolveFastingStart } from './fasting-time';

describe('Fasting start in the profile time zone', () => {
    it.each([null, '', '24:00', '02:60'])('rejects an incomplete or impossible local time %s', time => {
        expect(resolveFastingStart(new Date('2026-12-27T21:10:00Z'), false, time, 'UTC')).toBeNull();
    });

    it('uses yesterday across a profile midnight while UTC still has the same date', () => {
        const now = new Date('2026-12-27T21:10:00Z');
        const zone = 'Europe/Moscow';
        expect(fastingDayKey(now, zone)).toBe('2026-12-28');
        expect(resolveFastingStart(now, false, '00:11', zone)).toBeNull();
        const yesterday = resolveFastingStart(now, true, '23:40', zone);
        expect(yesterday?.toISOString()).toBe('2026-12-27T20:40:00.000Z');
        expect(fastingDateTime(yesterday ?? now, now, 'ru', zone)).toBe('Вчера, 23:40');
    });
    it('rejects the skipped local hour and selects the latest past occurrence of a repeated minute', () => {
        const zone = 'Europe/Berlin';
        expect(resolveFastingStart(new Date('2026-03-29T12:00:00Z'), false, '02:30', zone)).toBeNull();
        expect(resolveFastingStart(new Date('2026-10-25T12:00:00Z'), false, '02:30', zone)?.toISOString()).toBe('2026-10-25T01:30:00.000Z');
    });
});
