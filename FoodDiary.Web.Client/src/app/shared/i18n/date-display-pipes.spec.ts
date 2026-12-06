import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../testing/translate-testing.module';
import { type CalendarDate, calendarDate, type UtcInstant, utcInstant } from '../models/semantics/date-value';
import { CalendarDatePipe } from './calendar-date.pipe';
import { injectCurrentLanguage } from './inject-current-language';
import { UserDateTimePipe } from './user-date-time.pipe';

type TranslateServiceStub = {
    getCurrentLang: ReturnType<typeof vi.fn<() => string>>;
};

const TEST_YEAR = 2026;
const JANUARY_INDEX = 0;
const TEST_DAY = 15;
const EXPECTED_CUSTOM_DATE = '2026-01-15';

describe('UserDateTimePipe and CalendarDatePipe', () => {
    let pipe: UserDateTimePipe;

    beforeEach(() => {
        const translateSpy: TranslateServiceStub = {
            getCurrentLang: vi.fn().mockReturnValue('en'),
        };

        TestBed.configureTestingModule({
            providers: [UserDateTimePipe, CalendarDatePipe, { provide: TranslateService, useValue: translateSpy }],
        });

        pipe = TestBed.inject(UserDateTimePipe);
    });

    it('should transform Date to formatted string', () => {
        const date = new Date(TEST_YEAR, JANUARY_INDEX, TEST_DAY);
        const result = pipe.transform(date);
        expect(result).toBeDefined();
        expect(typeof result).toBe('string');
        expect(result?.length).toBeGreaterThan(0);
    });

    it('keeps the explicit calendar day in date-only and stored midnight values', () => {
        const calendar = TestBed.inject(CalendarDatePipe);
        expect(calendar.transform(calendarDate('2026-01-01'), 'yyyy-MM-dd')).toBe('2026-01-01');
        expect(calendar.transform(calendarDate('2024-02-29T00:00:00Z'), 'yyyy-MM-dd')).toBe('2024-02-29');
        expect(calendar.transform(calendarDate('2026-02-29'))).toBeUndefined();
    });

    it('formats UTC instants in the local timezone', () => {
        const instant = utcInstant('2026-12-02T21:19:09Z');
        const browserTime = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
            new Date(instant),
        );
        expect(pipe.transform(instant, 'HH:mm')).toBe(browserTime);
    });

    it('keeps the instant and calendar pipe types distinct', () => {
        expectTypeOf<CalendarDate>().not.toExtend<Parameters<UserDateTimePipe['transform']>[0]>();
        expectTypeOf<UtcInstant>().not.toExtend<Parameters<CalendarDatePipe['transform']>[0]>();
    });

    it('should return undefined for null input', () => {
        const result = pipe.transform(null);
        expect(result).toBeUndefined();
    });

    it('should return undefined for undefined input', () => {
        const result = pipe.transform(void 0);
        expect(result).toBeUndefined();
    });

    it('leaves an invalid instant from the API blank', () => {
        expect(pipe.transform(utcInstant('invalid-date'))).toBeUndefined();
    });

    it("should use default pattern 'mediumDate'", () => {
        const date = new Date(TEST_YEAR, JANUARY_INDEX, TEST_DAY);
        const defaultResult = pipe.transform(date);
        const explicitResult = pipe.transform(date, 'mediumDate');
        expect(defaultResult).toBe(explicitResult);
    });

    it('should use custom pattern when provided', () => {
        const date = new Date(TEST_YEAR, JANUARY_INDEX, TEST_DAY);
        const result = pipe.transform(date, 'yyyy-MM-dd');
        expect(result).toBe(EXPECTED_CUSTOM_DATE);
    });
});

@Component({
    template: '<time [attr.datetime]="date">{{ date | calendarDate: "d MMMM y" : locale() }}</time>',
    imports: [CalendarDatePipe],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
class LocalizedDateHostComponent {
    protected readonly date = calendarDate('2026-08-09T00:00:00Z');
    protected readonly locale = injectCurrentLanguage();
}

describe('Mounted localized date', () => {
    it('updates an OnPush calendar date using its requested UTC day after changing language', async () => {
        registerLocaleData(localeRu);
        TestBed.configureTestingModule({
            imports: [LocalizedDateHostComponent],
            providers: [provideTranslateTesting()],
        });
        const translate = TestBed.inject(TranslateService);
        translate.use('en');
        const fixture = TestBed.createComponent(LocalizedDateHostComponent);
        fixture.autoDetectChanges();
        await fixture.whenStable();

        const date = (fixture.nativeElement as HTMLElement).querySelector('time');
        expect(date?.textContent).toBe('9 August 2026');

        translate.use('ru');
        await fixture.whenStable();

        expect(date?.textContent).toBe('9 августа 2026');
        expect(date?.getAttribute('datetime')).toBe('2026-08-09T00:00:00Z');
    });
});
