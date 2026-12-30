import { describe, expect, it } from 'vitest';

import { profileMealInstant, profileStartOfDay, profileWallTime } from './profile-instant';

describe('profile timestamps for diary navigation', () => {
    it.each([
        ['2026-03-08', 'America/New_York', '2026-03-08T05:00:00.000Z'],
        ['2026-03-09', 'America/New_York', '2026-03-09T04:00:00.000Z'],
        ['2026-11-01', 'America/New_York', '2026-11-01T04:00:00.000Z'],
        ['2026-11-02', 'America/New_York', '2026-11-02T05:00:00.000Z'],
        ['2018-11-04', 'America/Sao_Paulo', '2018-11-04T03:00:00.000Z'],
        ['2026-01-01', 'Pacific/Kiritimati', '2025-12-31T10:00:00.000Z'],
    ])('starts %s in %s at the first actual instant', (date, zone, expected) => {
        expect(profileStartOfDay(new Date(`${date}T00:00:00`), zone).toISOString()).toBe(expected);
    });
    it('never carries skipped minutes onto another date', () => {
        const date = new Date('2026-03-08T00:00:00');
        const minutes = 30;
        expect(profileWallTime(date, 'America/New_York', 2, minutes)).toBeNull();
        expect(profileMealInstant(date, 'America/New_York', new Date('2026-03-07T07:30:00Z')).toISOString()).toBe(
            '2026-03-08T16:00:00.000Z',
        );
    });
});
