import { describe, expect, it } from 'vitest';

import { parseProfileInput, profileInputFields, profileMealInstant, profileStartOfDay, profileWallTime } from './profile-instant';

describe('profile date and time fields', () => {
    it.each([
        ['Asia/Kathmandu', '2026-12-31T18:30:00Z', '2027-01-01', '00:15'],
        ['America/New_York', '2024-03-01T02:15:00Z', '2024-02-29', '21:15'],
        ['Pacific/Kiritimati', '2026-02-28T10:00:00Z', '2026-03-01', '00:00'],
    ])('round-trips a minute in %s', (zone, value, date, time) => {
        const instant = new Date(value);
        expect(profileInputFields(instant, zone)).toEqual({ date, time });
        expect(parseProfileInput(date, time, zone)).toEqual(instant);
    });
    it.each(['2026-11-01T05:30:13.123Z', '2026-11-01T06:30:56.000Z'])('keeps the original repeated minute %s', value => {
        const original = new Date(value);
        expect(parseProfileInput('2026-11-01', '01:30', 'America/New_York', original)).toEqual(original);
    });
    it('validates clock gaps in the profile zone only and rejects invalid calendar dates', () => {
        expect(parseProfileInput('2026-03-08', '02:30', 'America/New_York')).toBeNull();
        expect(parseProfileInput('2026-03-08', '02:30', 'UTC')).toEqual(new Date('2026-03-08T02:30Z'));
        expect(parseProfileInput('2026-02-29', '02:30', 'UTC')).toBeNull();
        expect(parseProfileInput('2026-03-08', '24:16', 'UTC')).toBeNull();
    });
});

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
