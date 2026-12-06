import { TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { beforeEach, describe, expect, expectTypeOf, it } from 'vitest';

import { type AdminCalendarDate, adminCalendarDate, type AdminUtcInstant, adminUtcInstant } from '../models/semantics/admin-meaning';
import { AdminCalendarDatePipe } from './admin-calendar-date.pipe';
import { AdminUtcDateTimePipe } from './admin-utc-date-time.pipe';

describe('Admin date display', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    });

    it('keeps the day and time of registration in UTC', () => {
        const pipe = TestBed.runInInjectionContext(() => new AdminUtcDateTimePipe());
        expect(pipe.transform(adminUtcInstant('2026-12-02T21:19:09Z'), 'yyyy-MM-dd HH:mm')).toBe('2026-12-02 21:19');
        expect(pipe.transform(adminUtcInstant('2026-12-03T01:19:09+04:00'), 'yyyy-MM-dd HH:mm')).toBe('2026-12-02 21:19');
    });

    it('renders date-only and legacy calendar dates as the same day', () => {
        const pipe = TestBed.runInInjectionContext(() => new AdminCalendarDatePipe());
        expect(pipe.transform(adminCalendarDate('2026-12-02'), 'yyyy-MM-dd')).toBe('2026-12-02');
        expect(pipe.transform(adminCalendarDate('2026-12-02T00:00:00Z'), 'yyyy-MM-dd')).toBe('2026-12-02');
        expect(pipe.transform(adminCalendarDate('2026-02-29'))).toBeNull();
    });

    it('leaves an absent or malformed calendar date blank', () => {
        const pipe = TestBed.runInInjectionContext(() => new AdminCalendarDatePipe());
        expect(pipe.transform(undefined)).toBeNull();
        expect(pipe.transform(adminCalendarDate('12/02/2026'))).toBeNull();
    });

    it('uses Russian date labels and still uses the UTC day', async () => {
        await firstValueFrom(TestBed.inject(TranslateService).use('ru'));
        const instant = TestBed.runInInjectionContext(() => new AdminUtcDateTimePipe());
        const calendar = TestBed.runInInjectionContext(() => new AdminCalendarDatePipe());
        expect(instant.transform(adminUtcInstant('2026-12-03T01:19:09+04:00'), 'd MMMM HH:mm')).toBe('2 декабря 21:19');
        expect(calendar.transform(adminCalendarDate('2026-12-02'), 'd MMMM')).toBe('2 декабря');
    });

    it('uses separate types for instants and days', () => {
        expectTypeOf<AdminCalendarDate>().not.toExtend<Parameters<AdminUtcDateTimePipe['transform']>[0]>();
        expectTypeOf<AdminUtcInstant>().not.toExtend<Parameters<AdminCalendarDatePipe['transform']>[0]>();
    });
});
