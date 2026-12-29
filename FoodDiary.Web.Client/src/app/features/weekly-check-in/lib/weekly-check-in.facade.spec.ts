import { DOCUMENT } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UserService } from '../../../shared/api/user.service';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { WeeklyCheckInService } from '../api/weekly-check-in.service';
import { WeeklyGoalService } from '../api/weekly-goal.service';
import type { WeeklyCheckInData } from '../models/weekly-check-in.data';
import type { UpsertWeeklyGoalPayload, WeeklyGoal } from '../models/weekly-goal.data';
import { WeeklyCheckInFacade } from './weekly-check-in.facade';

const WEEKLY_CALORIES = 14000;
const DAYS_PER_WEEK = 7;
const TEST_YEAR = 2026;
const CURRENT_DAY = 18;
const NOON_HOUR = 12;
const PREVIOUS_MONDAY = 9;
const OLD_WEEK_CALORIES = 7000;
const PROFILE_ZONE = 'Europe/Paris';

const GOAL: WeeklyGoal = {
    id: 'goal',
    weekStart: calendarDate('2026-03-23'),
    type: 'DiaryLogging',
    targetDays: 5,
    progressDays: 2,
    isCompleted: false,
    reminderEnabled: false,
    reminderTime: null,
    timeZoneOffsetMinutes: null,
};
const PAYLOAD: UpsertWeeklyGoalPayload = {
    weekStart: GOAL.weekStart,
    targetDays: 5,
    reminderEnabled: false,
    reminderTime: null,
    timeZoneOffsetMinutes: null,
};

function createData(calories = WEEKLY_CALORIES): WeeklyCheckInData {
    const week = {
        totalCalories: calories,
        avgDailyCalories: calories / DAYS_PER_WEEK,
        avgProteins: 100,
        avgFats: 60,
        avgCarbs: 200,
        mealsLogged: 14,
        daysLogged: 7,
        weightStart: 80,
        weightEnd: 79,
        waistStart: 85,
        waistEnd: 84,
        totalHydrationMl: 14000,
        hydrationDaysLogged: 7,
        avgDailyHydrationMl: 2000,
    };
    return {
        thisWeek: week,
        lastWeek: { ...week, totalCalories: OLD_WEEK_CALORIES, avgDailyCalories: OLD_WEEK_CALORIES / DAYS_PER_WEEK },
        suggestions: [],
        trends: {
            calorieChange: 0,
            proteinChange: 0,
            fatChange: 0,
            carbChange: 0,
            weightChange: -1,
            waistChange: -1,
            hydrationChange: 0,
            mealsLoggedChange: 0,
        },
    };
}

function setup(timeZoneId = PROFILE_ZONE): {
    facade: WeeklyCheckInFacade;
    dataService: { getData: ReturnType<typeof vi.fn> };
    goals: { getGoal: ReturnType<typeof vi.fn>; upsertGoal: ReturnType<typeof vi.fn> };
    measurementSystem: ReturnType<typeof signal<'metric' | 'imperial'>>;
    user: ReturnType<typeof signal<{ timeZoneId: string }>>;
} {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(TEST_YEAR, 2, CURRENT_DAY, NOON_HOUR));
    TestBed.resetTestingModule();
    const dataService = { getData: vi.fn((_week: CalendarDate) => of(createData())) };
    const goals = {
        getGoal: vi.fn((_week: CalendarDate) => of<WeeklyGoal | null>(GOAL)),
        upsertGoal: vi.fn((_payload: UpsertWeeklyGoalPayload) => of<WeeklyGoal | null>(GOAL)),
    };
    const measurementSystem = signal<'metric' | 'imperial'>('metric');
    const user = signal({ timeZoneId });
    TestBed.configureTestingModule({
        providers: [
            WeeklyCheckInFacade,
            { provide: UserService, useValue: { user } },
            { provide: WeeklyCheckInService, useValue: dataService },
            { provide: WeeklyGoalService, useValue: goals },
            { provide: MeasurementSystemService, useValue: { system: measurementSystem } },
        ],
    });
    return { facade: TestBed.inject(WeeklyCheckInFacade), dataService, goals, measurementSystem, user };
}

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    TestBed.tick();
}

afterEach(() => vi.useRealTimers());

describe('WeeklyCheckInFacade calendar boundaries and resume', () => {
    it('does not fetch another weekly report or its goals while the tab is hidden', async () => {
        const { dataService, goals } = setup();
        await settleAsync();
        const browserDocument = TestBed.inject(DOCUMENT);
        const hidden = vi.spyOn(browserDocument, 'hidden', 'get').mockReturnValue(true);
        try {
            dataService.getData.mockClear();
            goals.getGoal.mockClear();
            browserDocument.dispatchEvent(new Event('visibilitychange'));
            await settleAsync();
            expect(dataService.getData).not.toHaveBeenCalled();
            expect(goals.getGoal).not.toHaveBeenCalled();
        } finally {
            hidden.mockRestore();
        }
    });

    it('keeps the selected week and closes editing as Mondays pass while suspended', () => {
        const { facade } = setup(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        const selected = facade.selectedWeekStartIso();
        const browserDocument = TestBed.inject(DOCUMENT);
        vi.setSystemTime(new Date('2026-03-22T23:59:59'));
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        expect(facade.isSelectedWeekPast()).toBe(false);

        vi.setSystemTime(new Date('2026-03-23T00:00:00'));
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        expect(facade.selectedWeekStartIso()).toBe(selected);
        expect(facade.isSelectedWeekPast()).toBe(true);
        expect(facade.isGoalPeriodClosed()).toBe(false);

        vi.setSystemTime(new Date('2026-03-30T00:00:00'));
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        expect(facade.isGoalPeriodClosed()).toBe(true);
    });

    it('rechecks the summary and both goals when visible, retaining the displayed data until the refresh completes', async () => {
        const { facade, dataService, goals } = setup();
        await settleAsync();
        const previous = facade.data();
        const pending = new Subject<WeeklyCheckInData>();
        const progressDays = 4;
        dataService.getData.mockClear().mockReturnValueOnce(pending);
        goals.getGoal.mockClear().mockReturnValue(of({ ...GOAL, progressDays }));
        const browserDocument = TestBed.inject(DOCUMENT);
        browserDocument.dispatchEvent(new Event('visibilitychange'));
        await settleAsync();
        expect(dataService.getData).toHaveBeenCalledExactlyOnceWith('2026-03-16', PROFILE_ZONE);
        expect(goals.getGoal).toHaveBeenCalledTimes(2);
        expect(facade.data()).toBe(previous);
        expect(facade.isRefreshing()).toBe(true);
        expect(facade.weeklyGoal()?.progressDays).toBe(progressDays);
        expect(facade.selectedWeekGoal()?.progressDays).toBe(progressDays);
        pending.next(createData(OLD_WEEK_CALORIES));
        pending.complete();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(OLD_WEEK_CALORIES);
    });
});

describe('WeeklyCheckInFacade request lifetime', () => {
    it('discards the previous zone’s cached summary and refreshes both goals after a profile zone change', async () => {
        const { facade, dataService, goals, user } = setup();
        await settleAsync();
        expect(facade.thisWeek()).toBeDefined();
        const pending = new Subject<WeeklyCheckInData>();
        dataService.getData.mockReturnValueOnce(pending);
        goals.getGoal.mockClear();
        user.set({ timeZoneId: 'Asia/Tokyo' });
        await settleAsync();

        expect(facade.data()).toBeNull();
        expect(facade.lastWeek()).toBeUndefined();
        expect(dataService.getData).toHaveBeenLastCalledWith('2026-03-16', 'Asia/Tokyo');
        expect(goals.getGoal).toHaveBeenCalledWith('2026-03-16', 'Asia/Tokyo');
        expect(goals.getGoal).toHaveBeenCalledWith('2026-03-23', 'Asia/Tokyo');
        pending.next(createData(OLD_WEEK_CALORIES));
        pending.complete();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(OLD_WEEK_CALORIES);
    });

    it('unsubscribes all three resource reads when their owner is destroyed', async () => {
        const { facade, dataService, goals } = setup();
        const data = new Subject<WeeklyCheckInData>();
        const nextGoal = new Subject<WeeklyGoal | null>();
        const selectedGoal = new Subject<WeeklyGoal | null>();
        dataService.getData.mockReturnValue(data);
        goals.getGoal.mockImplementation((week: CalendarDate) => (week === facade.selectedWeekStartIso() ? selectedGoal : nextGoal));
        await settleAsync();
        expect([data.observed, nextGoal.observed, selectedGoal.observed]).toEqual([true, true, true]);

        TestBed.resetTestingModule();

        expect([data.observed, nextGoal.observed, selectedGoal.observed]).toEqual([false, false, false]);
    });

    it('cancels obsolete week reads before accepting the newly selected week', async () => {
        const { facade, dataService, goals } = setup();
        const data = new Subject<WeeklyCheckInData>();
        const nextGoal = new Subject<WeeklyGoal | null>();
        const selectedGoal = new Subject<WeeklyGoal | null>();
        dataService.getData.mockReturnValueOnce(data);
        goals.getGoal.mockReturnValueOnce(nextGoal).mockReturnValueOnce(selectedGoal);
        await settleAsync();
        expect(data.observed).toBe(true);

        facade.selectedWeek.set(new Date(TEST_YEAR, 2, PREVIOUS_MONDAY));
        await settleAsync();

        expect([data.observed, nextGoal.observed, selectedGoal.observed]).toEqual([false, false, false]);
        expect(facade.selectedWeekStartIso()).toBe('2026-03-09');
        expect(facade.thisWeek()?.totalCalories).toBe(WEEKLY_CALORIES);
    });

    it('keeps one pending read when retry is requested before it finishes', async () => {
        const { facade, dataService } = setup();
        const pending = new Subject<WeeklyCheckInData>();
        dataService.getData.mockReturnValueOnce(pending);
        await settleAsync();
        expect(pending.observed).toBe(true);

        facade.retryData();
        await settleAsync();

        expect(pending.observed).toBe(true);
        expect(dataService.getData).toHaveBeenCalledTimes(1);
        pending.next(createData());
        pending.complete();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(WEEKLY_CALORIES);
    });
});

describe('WeeklyCheckInFacade (1)', () => {
    it('loads both summaries and separates this week from next week goals in the profile zone', async () => {
        const { facade, dataService, goals } = setup();
        expect(facade.selectedWeekStartIso()).toBe('2026-03-16');
        expect(facade.goalWeekStartIso()).toBe('2026-03-23');
        expect(facade.data()).toBeNull();
        expect(facade.suggestions()).toEqual([]);
        expect(facade.weeklyGoal()).toBeNull();
        facade.initialize();
        await settleAsync();
        expect(dataService.getData).toHaveBeenCalledWith('2026-03-16', PROFILE_ZONE);
        expect(goals.getGoal).toHaveBeenCalledWith('2026-03-16', PROFILE_ZONE);
        expect(goals.getGoal).toHaveBeenCalledWith('2026-03-23', PROFILE_ZONE);
        expect(facade.thisWeek()).toEqual(createData().thisWeek);
        expect(facade.lastWeek()).toEqual(createData().lastWeek);
        expect(facade.trends()).toEqual(createData().trends);
        expect(facade.weeklyGoal()).toEqual(GOAL);
        expect(facade.selectedWeekGoal()).toEqual(GOAL);
        expect(facade.isLoading()).toBe(false);
        expect(facade.isGoalLoading()).toBe(false);
        expect(facade.isSelectedWeekGoalLoading()).toBe(false);
        expect(facade.review()).toBeDefined();
        expect(facade.suggestionRows()).toEqual([]);
        expect(facade.trendCards().length).toBeGreaterThan(0);
    });
    it('does not show another selected week during loading or after a failed request', async () => {
        const { facade, dataService } = setup();
        await settleAsync();
        const previous = facade.data();
        const pending = new Subject<WeeklyCheckInData>();
        dataService.getData.mockReturnValueOnce(pending);
        facade.selectedWeek.set(new Date(TEST_YEAR, 2, PREVIOUS_MONDAY));
        await settleAsync();
        expect(previous).not.toBeNull();
        expect(facade.isRefreshing()).toBe(false);
        expect(facade.isLoading()).toBe(true);
        expect(facade.data()).toBeNull();
        pending.error(new Error('offline'));
        await settleAsync();
        expect(facade.isRefreshing()).toBe(false);
        expect(facade.data()).toBeNull();
        expect(facade.hasDataError()).toBe(true);
        expect(facade.isSelectedWeekPast()).toBe(true);
        expect(facade.isGoalPeriodClosed()).toBe(false);
        facade.selectedWeek.set(new Date(TEST_YEAR, 2, 2));
        expect(facade.isGoalPeriodClosed()).toBe(true);
        dataService.getData.mockReturnValueOnce(of(createData(OLD_WEEK_CALORIES)));
        facade.retryData();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(OLD_WEEK_CALORIES);
        expect(facade.hasDataError()).toBe(false);
    });
    it('retains data for a same-week reload and recovers after failure', async () => {
        const { facade, dataService, goals } = setup();
        await settleAsync();
        const previous = facade.data();
        const pending = new Subject<WeeklyCheckInData>();
        dataService.getData.mockReturnValueOnce(pending);
        goals.getGoal.mockClear();
        facade.retryData();
        await settleAsync();
        expect(facade.isRefreshing()).toBe(true);
        expect(facade.data()).toEqual(previous);
        pending.error(new Error('offline'));
        await settleAsync();
        expect(facade.data()).toEqual(previous);
        expect(facade.hasDataError()).toBe(true);
        dataService.getData.mockReturnValueOnce(of(createData(OLD_WEEK_CALORIES)));
        facade.retryData();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(OLD_WEEK_CALORIES);
        expect(facade.hasDataError()).toBe(false);
        expect(goals.getGoal).not.toHaveBeenCalled();
    });
});

describe('WeeklyCheckInFacade (2)', () => {
    it('ignores the result of a previously selected week', async () => {
        const { facade, dataService } = setup();
        const old = new Subject<WeeklyCheckInData>();
        dataService.getData.mockReturnValueOnce(old);
        await settleAsync();
        expect(facade.isLoading()).toBe(true);
        facade.selectedWeek.set(new Date(TEST_YEAR, 2, PREVIOUS_MONDAY));
        await settleAsync();
        old.next(createData(OLD_WEEK_CALORIES));
        old.complete();
        await settleAsync();
        expect(facade.thisWeek()?.totalCalories).toBe(WEEKLY_CALORIES);
        expect(facade.selectedWeekStartIso()).toBe('2026-03-09');
    });
});

describe('WeeklyCheckInFacade saved goals', () => {
    it.each(['current', 'next'] as const)('applies the saved %s goal and cancels only its older read', async selected => {
        const { facade, goals } = setup();
        const weekStart = selected === 'current' ? facade.selectedWeekStartIso() : facade.goalWeekStartIso();
        const otherWeekStart = selected === 'current' ? facade.goalWeekStartIso() : facade.selectedWeekStartIso();
        const pending = new Subject<WeeklyGoal | null>();
        const otherPending = new Subject<WeeklyGoal | null>();
        const savedGoal = { ...GOAL, weekStart, targetDays: DAYS_PER_WEEK };
        const otherGoal = { ...GOAL, weekStart: otherWeekStart };
        const payload = { ...PAYLOAD, weekStart, targetDays: savedGoal.targetDays };
        goals.upsertGoal.mockReturnValueOnce(of(savedGoal));
        goals.getGoal.mockImplementation(week => (week === weekStart ? pending : otherPending));
        await settleAsync();
        expect(pending.observed).toBe(true);
        expect(otherPending.observed).toBe(true);
        goals.getGoal.mockClear();

        await expect(facade.saveGoalAsync(payload)).resolves.toEqual(savedGoal);
        expect(goals.upsertGoal).toHaveBeenCalledExactlyOnceWith(payload, PROFILE_ZONE);
        expect(pending.observed).toBe(false);
        expect(otherPending.observed).toBe(true);

        pending.next({ ...GOAL, weekStart });
        pending.complete();
        otherPending.next(otherGoal);
        otherPending.complete();
        await settleAsync();
        expect(goals.getGoal).not.toHaveBeenCalled();
        expect(facade.selectedWeekGoal()).toEqual(selected === 'current' ? savedGoal : otherGoal);
        expect(facade.weeklyGoal()).toEqual(selected === 'next' ? savedGoal : otherGoal);
    });

    it('does not apply a saved goal to the visible cards after its week is no longer shown', async () => {
        const { facade, goals } = setup();
        const saving = new Subject<WeeklyGoal>();
        goals.getGoal.mockImplementation((week: CalendarDate) => of({ ...GOAL, weekStart: week }));
        goals.upsertGoal.mockReturnValueOnce(saving);
        await settleAsync();
        const save = facade.saveGoalAsync(PAYLOAD);
        facade.selectedWeek.set(new Date(TEST_YEAR, 2, PREVIOUS_MONDAY));
        await settleAsync();
        goals.getGoal.mockClear();

        saving.next({ ...GOAL, targetDays: DAYS_PER_WEEK });
        saving.complete();
        await save;
        await settleAsync();
        expect(facade.selectedWeekGoal()?.weekStart).toBe(facade.selectedWeekStartIso());
        expect(facade.weeklyGoal()?.weekStart).toBe(facade.goalWeekStartIso());
        expect(goals.getGoal).not.toHaveBeenCalled();
    });
});

describe('WeeklyCheckInFacade (3)', () => {
    it.each(['current', 'next'] as const)('isolates a failed %s goal and retries only that week', async failedWeek => {
        const { facade, goals } = setup();
        const weekStart = failedWeek === 'current' ? facade.selectedWeekStartIso() : facade.goalWeekStartIso();
        goals.getGoal.mockImplementation(week => (week === weekStart ? throwError(() => new Error('offline')) : of(GOAL)));
        await settleAsync();
        expect(facade.hasSelectedWeekGoalError()).toBe(failedWeek === 'current');
        expect(facade.hasGoalError()).toBe(failedWeek === 'next');
        expect(failedWeek === 'current' ? facade.weeklyGoal() : facade.selectedWeekGoal()).toEqual(GOAL);
        expect(facade.review()).toBeDefined();
        goals.getGoal.mockClear();
        goals.getGoal.mockReturnValue(of(GOAL));
        if (failedWeek === 'current') {
            facade.retrySelectedWeekGoal();
        } else {
            facade.retryNextWeekGoal();
        }
        await settleAsync();
        expect(goals.getGoal).toHaveBeenCalledExactlyOnceWith(weekStart, PROFILE_ZONE);
        expect(facade.hasSelectedWeekGoalError()).toBe(false);
        expect(facade.hasGoalError()).toBe(false);
        expect(facade.selectedWeekGoal()).toEqual(GOAL);
        expect(facade.weeklyGoal()).toEqual(GOAL);
    });

    it('does not reload goals when saving rejects', async () => {
        const { facade, goals } = setup();
        await settleAsync();
        goals.getGoal.mockClear();
        goals.upsertGoal.mockReturnValueOnce(throwError(() => new Error('offline')));
        await expect(facade.saveGoalAsync(PAYLOAD)).rejects.toThrow('offline');
        expect(goals.getGoal).not.toHaveBeenCalled();
        expect(facade.weeklyGoal()).toEqual(GOAL);
    });
    it('recalculates display cards when measurement units change', async () => {
        const { facade, measurementSystem } = setup();
        await settleAsync();
        const metric = facade.trendCards();
        measurementSystem.set('imperial');
        expect(facade.trendCards()).not.toEqual(metric);
        expect(facade.trends()?.weightChange).toBe(-1);
    });
});
