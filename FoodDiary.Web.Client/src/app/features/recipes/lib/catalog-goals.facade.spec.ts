import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import { UserService } from '../../../shared/api/user.service';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { DAILY_NUTRITION } from '../../statistics/contracts/daily-nutrition';
import { CatalogGoalsFacade } from './catalog-goals.facade';

async function stabilizeAsync(): Promise<void> {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
}

it('preserves a resolved day, even without goals, only for the same day and profile', async () => {
    const user = signal({ id: 'owner', timeZoneId: null });
    const today = signal(new Date('2026-12-01T00:00:00'));
    const next = new Subject<null>();
    const readDay = vi.fn().mockReturnValueOnce(of(null)).mockReturnValue(next);
    TestBed.configureTestingModule({
        providers: [
            CatalogGoalsFacade,
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => true, getUserId: (): string => user().id } },
            { provide: UserService, useValue: { user } },
            { provide: CurrentLocalDayService, useValue: { today } },
            { provide: DAILY_NUTRITION, useValue: readDay },
        ],
    });
    const facade = TestBed.inject(CatalogGoalsFacade);
    await stabilizeAsync();
    expect(facade.displayed()).toBeNull();
    TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
    TestBed.tick();
    expect(facade.loading()).toBe(true);
    expect(facade.remaining()).toBeNull();
    expect(facade.displayed()).toBeNull();
    today.set(new Date('2026-12-02T00:00:00'));
    TestBed.tick();
    expect(facade.displayed()).toBeUndefined();
    next.next(null);
    next.complete();
    await stabilizeAsync();
});

describe('CatalogGoalsFacade', () => {
    it('keeps goals private across anonymous visits, session changes and failed loads, then refreshes after logging food', async () => {
        const owner = signal<string | null>(null);
        const user = signal({ id: 'first', timeZoneId: null });
        const today = signal(new Date('2026-12-01T00:00:00'));
        const remaining = { calorieGoal: 1800, calories: 200, protein: 14, fat: 5, carbs: 25 };
        const readDay = vi
            .fn()
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValue(of(remaining));
        const getInfoSilently = vi.fn().mockReturnValue(of(null));
        TestBed.configureTestingModule({
            providers: [
                CatalogGoalsFacade,
                { provide: AuthService, useValue: { isAuthenticated: (): boolean => owner() !== null, getUserId: owner } },
                { provide: UserService, useValue: { user, getInfoSilently } },
                { provide: CurrentLocalDayService, useValue: { today } },
                { provide: DAILY_NUTRITION, useValue: readDay },
            ],
        });
        const facade = TestBed.inject(CatalogGoalsFacade);
        await stabilizeAsync();
        expect(readDay).not.toHaveBeenCalled();
        expect(getInfoSilently).not.toHaveBeenCalled();
        owner.set('first');
        await stabilizeAsync();
        expect(facade.failed()).toBe(true);
        expect(facade.remaining()).toBeNull();
        facade.refresh();
        await stabilizeAsync();
        expect(facade.remaining()).toEqual(remaining);
        readDay.mockReturnValueOnce(of({ ...remaining, calories: 0 }));
        TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
        await stabilizeAsync();
        expect(facade.remaining()?.calories).toBe(0);
        readDay.mockReturnValueOnce(of('incomplete'));
        TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
        await stabilizeAsync();
        expect(facade.incompleteDay()).toBe(true);
        expect(facade.remaining()).toBeNull();
        expect(facade.failed()).toBe(false);
        today.set(new Date('2026-12-02T00:00:00'));
        await stabilizeAsync();
        expect(facade.incompleteDay()).toBe(false);
        expect(facade.remaining()).toEqual(remaining);
        expect(readDay).toHaveBeenLastCalledWith(today(), expect.any(String));
        readDay.mockClear();
        owner.set('second');
        await stabilizeAsync();
        expect(readDay).not.toHaveBeenCalled();
        expect(facade.remaining()).toBeNull();
        expect(getInfoSilently).toHaveBeenCalledOnce();
        expect(facade.failed()).toBe(true);
        getInfoSilently.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.refresh();
        await stabilizeAsync();
        expect(getInfoSilently).toHaveBeenCalledTimes(2);
        expect(facade.failed()).toBe(true);
        expect(facade.remaining()).toBeNull();
        expect(readDay).not.toHaveBeenCalled();
        user.set({ id: 'second', timeZoneId: null });
        await stabilizeAsync();
        expect(facade.remaining()).toEqual(remaining);
        owner.set(null);
        expect(facade.remaining()).toBeNull();
    });
});

it('keeps the balance unresolved when the daily nutrition request returns no content', async () => {
    const readDay = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
        providers: [
            CatalogGoalsFacade,
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => true, getUserId: (): string => 'owner' } },
            { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: 'UTC' }) } },
            { provide: DAILY_NUTRITION, useValue: readDay },
        ],
    });
    const facade = TestBed.inject(CatalogGoalsFacade);
    await stabilizeAsync();
    expect(readDay).toHaveBeenCalledOnce();
    expect(facade.loading()).toBe(false);
    expect(facade.displayed()).toBeUndefined();
    expect(facade.remaining()).toBeNull();
});
