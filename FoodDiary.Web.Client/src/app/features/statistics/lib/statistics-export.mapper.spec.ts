import { describe, expect, it } from 'vitest';

import { buildStatisticsExportRequest } from './statistics-export.mapper';

const TIME_ZONE_ID = 'America/Los_Angeles';

describe('statistics-export.mapper', () => {
    it('builds export request with normalized range and current locale', () => {
        const request = buildStatisticsExportRequest({
            range: {
                start: new Date('2026-05-01T12:00:00'),
                end: new Date('2026-05-07T12:00:00'),
            },
            format: 'pdf',
            currentLang: 'ru',
            fallbackLang: 'en',
            timeZoneId: TIME_ZONE_ID,
        });

        expect(request.dateFrom).toContain('T');
        expect(request.dateTo).toContain('T');
        expect(request.format).toBe('pdf');
        expect(request.locale).toBe('ru');
        expect(request.timeZoneId).toBe(TIME_ZONE_ID);
        expect(request.dateToExclusive).toBe(true);
    });

    it('uses fallback locale when current language is empty', () => {
        const request = buildStatisticsExportRequest({
            range: {
                start: new Date('2026-05-01T12:00:00'),
                end: new Date('2026-05-07T12:00:00'),
            },
            format: 'csv',
            currentLang: '',
            fallbackLang: 'en',
            timeZoneId: TIME_ZONE_ID,
        });

        expect(request.locale).toBe('en');
    });

    it.each([
        ['2026-03-08', '2026-03-09'],
        ['2026-11-01', '2026-11-02'],
        ['2026-12-31', '2027-01-01'],
    ])('sends the next local midnight after %s as an exclusive boundary', (day, nextDay) => {
        const date = new Date(`${day}T12:00:00`);
        const timeZoneId = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const request = buildStatisticsExportRequest({
            range: { start: date, end: date },
            format: 'csv',
            currentLang: 'en',
            fallbackLang: null,
            timeZoneId,
        });

        expect(request).toMatchObject({
            dateFrom: new Date(`${day}T00:00:00`).toISOString(),
            dateTo: new Date(`${nextDay}T00:00:00`).toISOString(),
            dateToExclusive: true,
            timeZoneId,
        });
    });

    it.each([null, ''])('leaves locale unset before a language has loaded when fallback is %j', fallbackLang => {
        const request = buildStatisticsExportRequest({
            range: {
                start: new Date('2026-05-01T12:00:00'),
                end: new Date('2026-05-07T12:00:00'),
            },
            format: 'pdf',
            currentLang: '',
            fallbackLang,
            timeZoneId: TIME_ZONE_ID,
        });

        expect(request.locale).toBeUndefined();
        expect(request.dateFrom).toBe(new Date('2026-05-01T00:00:00.000').toISOString());
        expect(request.dateTo).toBe(new Date('2026-05-08T00:00:00.000').toISOString());
    });
});
