import { ApplicationRef, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MealService } from '../../api/meal.service';
import { injectDiaryRepeatSuggestion } from './diary-repeat-suggestion';

const day = new Date('2027-01-04T00:00:00');
const zone = 'Asia/Kathmandu';
const earlier = { allMeals: { data: [{ date: '2026-12-29T18:15:00Z' }] } };

type DayContext = { day: Date; zone: string; recorded: string[] };
function setup(recorded: string[]): {
    queryOverview: Mock;
    context: WritableSignal<DayContext | undefined>;
    suggestion: ReturnType<typeof injectDiaryRepeatSuggestion>;
} {
    const context = signal<DayContext | undefined>({ day, zone, recorded });
    const queryOverview = vi.fn().mockReturnValue(of(earlier));
    TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: MealService, useValue: { queryOverview } }] });
    const suggestion = TestBed.runInInjectionContext(() => injectDiaryRepeatSuggestion(context));
    return { queryOverview, context, suggestion };
}

describe('Empty diary repeat suggestion', () => {
    it('uses the nearest earlier recorded day, ignores future dates and avoids another request', () => {
        const { queryOverview, context, suggestion } = setup(['2027-01-03', '2027-01-05', '2027-01-01']);
        TestBed.tick();
        expect(suggestion()).toEqual({ labelKey: 'MEAL_LIST.REPEAT_DAY.YESTERDAY', sourceDate: '2027-01-03' });
        context.set({ day, zone, recorded: ['2027-01-01', '2027-01-02'] });
        TestBed.tick();
        expect(suggestion()).toMatchObject({ labelKey: 'MEAL_LIST.REPEAT_DAY.PREVIOUS', sourceDate: '2027-01-02' });
        expect(queryOverview).not.toHaveBeenCalled();
    });

    it('searches before profile midnight and uses the date in the profile zone across a year boundary', async () => {
        const { queryOverview, suggestion } = setup(['2027-01-05']);
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(queryOverview).toHaveBeenCalledWith(
            1,
            1,
            {
                dateTo: '2027-01-03T18:15:00.000Z',
                dateToExclusive: true,
                timeZoneId: zone,
            },
            { include: false },
        );
        expect(suggestion()?.sourceDate).toBe('2026-12-30');
        expect(suggestion()?.includeYear).toBe(true);
    });

    it('leaves the date up to the user on missing history or unavailable suggestions', async () => {
        const { queryOverview, context, suggestion } = setup([]);
        queryOverview.mockReturnValueOnce(throwError(() => new Error('unavailable'))).mockReturnValueOnce(of({ allMeals: { data: [] } }));
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(suggestion()?.sourceDate).toBe('');
        context.set({ day, zone, recorded: [] });
        TestBed.tick();
        await TestBed.inject(ApplicationRef).whenStable();
        expect(suggestion()?.sourceDate).toBe('');
    });

    it('cancels the search on navigation and never suggests a stale date', () => {
        const { queryOverview, context, suggestion } = setup([]);
        const pending = new Subject<typeof earlier>();
        queryOverview.mockReturnValueOnce(pending);
        TestBed.tick();
        expect(pending.observed).toBe(true);
        context.set(undefined);
        TestBed.tick();
        expect(pending.observed).toBe(false);
        expect(suggestion()).toBeUndefined();
    });
});
