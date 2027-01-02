import { HttpContext, HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defer, type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { NavigationService } from '../../../services/navigation.service';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { HydrationEntry } from '../../../shared/models/hydration.data';
import type { FavoriteMeal, Meal } from '../../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { GoalsService } from '../../goals/api/goals.service';
import { CALORIE_GOAL_ACTIONS } from '../../goals/contracts/calorie-goal-actions';
import { HydrationService } from '../../hydration/api/hydration.service';
import { HYDRATION_ACTIONS } from '../../hydration/contracts/hydration-actions';
import { FavoriteMealService } from '../../meals/api/favorite-meal.service';
import { MealService } from '../../meals/api/meal.service';
import { FAVORITE_MEAL_ACTIONS, MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import { DashboardService } from '../api/dashboard.service';
import { DashboardFacade } from './dashboard.facade';
import { HYDRATION_UNDO_TOAST_DURATION_MS } from './dashboard-facade.config';
import { DashboardLayoutService } from './dashboard-layout.service';
import { DashboardLocalDayFacade } from './dashboard-local-day.facade';
import { NUTRITION_DAY_PAGE_SIZE } from './nutrition-details.loader';

const UPDATED_HYDRATION_ML = 750;
const TEST_YEAR = 2026;
const SELECTED_DAY = 10;
const EVENING_HOUR = 19;
const NEXT_DAY = 11;
const CUSTOM_REDUCE_HOURS = 8;
const OTHER_DAY = 20;
const LATEST_WEIGHT = 78;
const PREVIOUS_WEIGHT = 79;
const DESIRED_WEIGHT = 75;
const LATEST_WAIST = 85;
const PREVIOUS_WAIST = 86;
const DESIRED_WAIST = 80;
const DAILY_CALORIE_GOAL = 2100;
const BURNED_CALORIES = 300;
const WEEKLY_CALORIES = 2800;

const HYDRATION_AMOUNT_ML = 250;
const CREATED_WATER_ENTRY: HydrationEntry = {
    id: entityId<'hydration-entry'>('water-created'),
    timestampUtc: utcInstant('2026-03-15T12:00:00Z'),
    amountMl: HYDRATION_AMOUNT_ML,
};
const SECOND_HYDRATION_AMOUNT_ML = 150;
const TDEE_TARGET = 2300;
const ENERGY_ESTIMATE: DashboardSnapshot['tdeeInsight'] = {
    estimatedTdee: TDEE_TARGET,
    adaptiveTdee: null,
    bmr: null,
    suggestedCalorieTarget: null,
    currentCalorieTarget: DAILY_CALORIE_GOAL,
    weightTrendPerWeek: null,
    confidence: 'none',
    dataDaysUsed: 0,
    goalAdjustmentHint: null,
};
const DEFAULT_SNAPSHOT_CALORIES = 1200;
const UPDATED_SNAPSHOT_CALORIES = 1800;
const MIDNIGHT_DELAY_MS = 1000;
const TOAST_ANIMATION_BUFFER_MS = 500;

describe('Dashboard nutrition timeline', () => {
    it('reuses page one and checks the entire day before adding missing meal slots', () => {
        const { facade, dashboardService, snapshot } = setupFacade();
        const meals = Array.from({ length: NUTRITION_DAY_PAGE_SIZE + 1 }, (_, index) => ({
            ...createMeal(),
            id: entityId<'meal'>(`meal-${index}`),
            mealType: index === NUTRITION_DAY_PAGE_SIZE ? 'BREAKFAST' : 'SNACK',
            date: utcInstant(index === NUTRITION_DAY_PAGE_SIZE ? '2026-03-15T08:00:00Z' : '2026-03-15T11:00:00Z'),
        }));
        const page = (items: Meal[]): DashboardSnapshot => ({
            ...snapshot,
            statistics: {
                totalCalories: meals.reduce((sum, meal) => sum + meal.totalCalories, 0),
                averageProteins: 0,
                averageFats: 0,
                averageCarbs: 0,
                averageFiber: 0,
            },
            meals: { items, total: meals.length },
        });
        dashboardService.getSnapshot.mockReturnValueOnce(of(page(meals.slice(0, NUTRITION_DAY_PAGE_SIZE))));
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(of(page(meals.slice(NUTRITION_DAY_PAGE_SIZE))));
        facade.initialize();
        TestBed.tick();
        expect(dashboardService.getSnapshot).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ page: 1, pageSize: NUTRITION_DAY_PAGE_SIZE }),
            expect.any(HttpContext),
        );
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ page: 2, pageSize: NUTRITION_DAY_PAGE_SIZE }),
            expect.any(HttpContext),
        );
        expect(facade.snapshot()?.meals.items).toEqual(meals);
        expect(facade.meals()).toHaveLength(meals.length);
        const entries = facade.mealPreviewEntries();
        expect(requiredItem(entries, 0).meal).toEqual(requiredItem(meals, NUTRITION_DAY_PAGE_SIZE));
        expect(entries.filter(entry => entry.meal !== null)).toHaveLength(meals.length);
        expect(entries.filter(entry => entry.meal === null).map(entry => entry.slot)).toEqual(['LUNCH', 'DINNER']);
    });
});

describe('Dashboard profile time zone', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('follows the profile day when the profile arrives, and preserves the actual instant of a water entry', () => {
        vi.useFakeTimers();
        const now = new Date('2026-03-15T11:23:00Z');
        vi.setSystemTime(now);
        const user = signal({ timeZoneId: 'America/Los_Angeles' });
        const { facade, dashboardService, hydrationService } = setupFacade(user);
        facade.initialize();
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date('2026-03-15T00:00:00'));
        user.set({ timeZoneId: 'Pacific/Kiritimati' });
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date('2026-03-16T00:00:00'));
        expect(facade.isTodaySelected()).toBe(true);
        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(2);
        expect(dashboardService.getSnapshot).toHaveBeenLastCalledWith(
            expect.objectContaining({
                date: new Date('2026-03-16T00:00:00Z'),
                timeZoneId: 'Pacific/Kiritimati',
                timeZoneOffsetMinutes: 840,
            }),
            expect.any(HttpContext),
        );
        facade.addHydration(HYDRATION_AMOUNT_ML);
        expect(hydrationService.addEntry).toHaveBeenCalledExactlyOnceWith(HYDRATION_AMOUNT_ML, now);
    });

    it('refreshes the boundaries of a historical day on zone change but never changes its date', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-15T03:00:00Z'));
        const user = signal({ timeZoneId: 'Asia/Tokyo' });
        const { facade, dashboardService } = setupFacade(user);
        const historical = new Date('2026-01-11T00:00:00');
        facade.initialize(historical);
        TestBed.tick();
        expect(facade.hasSnapshot()).toBe(true);
        dashboardService.getSnapshot.mockReturnValueOnce(new Subject<DashboardSnapshot>());
        user.set({ timeZoneId: 'Asia/Kolkata' });
        TestBed.tick();
        expect(facade.hasSnapshot()).toBe(false);
        expect(facade.isLoading()).toBe(true);
        expect(facade.selectedDate()).toEqual(historical);
        expect(facade.isTodaySelected()).toBe(false);
        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(2);
        expect(dashboardService.getSnapshot).toHaveBeenLastCalledWith(
            expect.objectContaining({ date: new Date('2026-01-11T00:00:00Z'), timeZoneId: 'Asia/Kolkata', timeZoneOffsetMinutes: 330 }),
            expect.any(HttpContext),
        );
    });

    it('only deletes entries inside the profile day even when the UTC date is the same', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-15T11:30:00Z'));
        const { facade, hydrationService, snapshot } = setupFacade(() => ({ timeZoneId: 'Pacific/Kiritimati' }));
        const current = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant('2026-01-15T10:00:00Z') };
        const previous = { ...current, id: entityId<'hydration-entry'>('previous'), timestampUtc: utcInstant('2026-01-15T09:59:59Z') };
        snapshot.hydrationHistory = { entries: [current, previous], hasMore: false };
        facade.initialize();
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'delete', id: previous.id });
        facade.changeHydrationEntry({ type: 'delete', id: current.id });
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(current.id);
    });
});

describe('Dashboard midnight rollover', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('reloads implicit today at local midnight', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-02T23:59:59'));
        const { facade, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        vi.advanceTimersByTime(MIDNIGHT_DELAY_MS);
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date('2026-10-03T00:00:00'));
        expect(facade.isTodaySelected()).toBe(true);
        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(2);
        expect(dashboardService.getSnapshot).toHaveBeenLastCalledWith(
            expect.objectContaining({ date: new Date('2026-10-03T00:00:00Z') }),
            expect.any(HttpContext),
        );
    });

    it('keeps an explicitly selected date and removes today-only actions at midnight', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-02T23:59:59'));
        const { facade, dashboardService } = setupFacade();
        facade.initialize(new Date('2026-10-02T00:00:00'));
        TestBed.tick();
        expect(facade.isTodaySelected()).toBe(true);
        vi.advanceTimersByTime(MIDNIGHT_DELAY_MS);
        expect(facade.selectedDate()).toEqual(new Date('2026-10-02T00:00:00'));
        expect(facade.isTodaySelected()).toBe(false);
        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(1);
        facade.setSelectedDate();
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date('2026-10-03T00:00:00'));
        expect(facade.isTodaySelected()).toBe(true);
    });

    it('uses the new day for the first hydration click when the midnight timer was delayed', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-02T23:59:59'));
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const afterMidnight = new Date('2026-10-03T00:01:00');
        vi.setSystemTime(afterMidnight);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date('2026-10-03T00:00:00'));
        expect(hydrationService.addEntry).toHaveBeenCalledExactlyOnceWith(HYDRATION_AMOUNT_ML, afterMidnight);
    });
});

describe('Dashboard hydration retries', () => {
    it.each([
        [HttpStatusCode.BadGateway, '', 1],
        [HttpStatusCode.Conflict, 'Idempotency.InProgress', 1],
        [HttpStatusCode.Conflict, 'Idempotency.LeaseLost', 1],
        [HttpStatusCode.Conflict, 'Idempotency.Conflict', 0],
        [HttpStatusCode.BadRequest, '', 0],
    ] as const)('refreshes water only for uncertain outcomes (%i %s)', (status, code, loads) => {
        const { facade, dashboardService, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        TestBed.tick();
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status, error: { error: code } })));
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        TestBed.tick();
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(1);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(loads);
        expect(facade.lastHydrationUndo()).toBeNull();
    });
});

describe('Dashboard hydration after a lost response', () => {
    it('keeps a late unconfirmed water entry scoped to the original day', () => {
        const { facade, dashboardService, hydrationService } = setupFacade();
        const toast = TestBed.inject(FdUiToastService);
        const pending = new Subject<HydrationEntry>();
        const send = vi.fn().mockReturnValueOnce(pending).mockReturnValueOnce(of(CREATED_WATER_ENTRY));
        hydrationService.addEntry.mockReturnValueOnce(defer(send));
        facade.initialize();
        TestBed.tick();
        const originalDay = facade.selectedDate();
        const previousDay = new Date(originalDay);
        previousDay.setDate(previousDay.getDate() - 1);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        expect(pending.observed).toBe(true);
        facade.setSelectedDate(previousDay);
        TestBed.tick();
        expect(pending.observed).toBe(true);

        pending.error(new HttpErrorResponse({ status: HttpStatusCode.GatewayTimeout }));
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(previousDay);
        expect(facade.isHydrationLoading()).toBe(false);
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
        expect(toast.toasts().map(item => item.message)).not.toContain('HYDRATION_CARD.ADD_UNCONFIRMED');
        expect(facade.lastHydrationUndo()).toBeNull();

        facade.setSelectedDate(originalDay);
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(send).toHaveBeenCalledTimes(2);
        expect(hydrationService.addEntry).toHaveBeenCalledOnce();
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
    });

    it('retries the same portion after a lost response and failed refresh until the write is confirmed', () => {
        const { facade, dashboardService, hydrationService } = setupFacade();
        const submit = vi
            .fn()
            .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.GatewayTimeout })))
            .mockReturnValueOnce(
                throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Idempotency.InProgress' } })),
            )
            .mockReturnValue(of(CREATED_WATER_ENTRY));
        hydrationService.addEntry.mockReturnValueOnce(defer(submit));
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.initialize();
        TestBed.tick();
        const add = (amount: number): void => {
            facade.addHydration(amount);
            TestBed.tick();
            TestBed.tick();
        };
        add(HYDRATION_AMOUNT_ML);
        expect(facade.lastHydrationUndo()).toBeNull();
        add(SECOND_HYDRATION_AMOUNT_ML);
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(2);
        expect(submit).toHaveBeenCalledOnce();
        hydrationService.addEntry.mockClear();
        submit.mockClear();
        add(HYDRATION_AMOUNT_ML);
        add(HYDRATION_AMOUNT_ML);
        expect(submit).toHaveBeenCalledTimes(2);
        expect(hydrationService.addEntry).not.toHaveBeenCalled();
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
        add(HYDRATION_AMOUNT_ML);
        expect(hydrationService.addEntry).toHaveBeenCalledExactlyOnceWith(HYDRATION_AMOUNT_ML, expect.any(Date));
    });
});

describe('Dashboard live updates', () => {
    it('defers a nutrition refresh until the dashboard has an initial date', () => {
        const { facade, dashboardService } = setupFacade();
        TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
        TestBed.tick();

        expect(dashboardService.getSnapshot).not.toHaveBeenCalled();
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();

        facade.initialize(new Date(TEST_YEAR, 2, SELECTED_DAY));
        TestBed.tick();
        TestBed.tick();
        expect(dashboardService.getSnapshot).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ date: new Date(Date.UTC(TEST_YEAR, 2, SELECTED_DAY)) }),
            expect.any(HttpContext),
        );
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
    });

    it.each(['reportMealMutation', 'reportBodyMetricMutation'] as const)(
        'refreshes the selected day and energy estimate after %s',
        report => {
            const { facade, dashboardService, snapshot } = setupFacade();
            facade.initialize(new Date(TEST_YEAR, 2, SELECTED_DAY));
            TestBed.tick();
            TestBed.tick();
            expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
            expect(facade.tdeeInsight()).toBeNull();

            const updated: DashboardSnapshot = { ...snapshot, tdeeInsight: ENERGY_ESTIMATE };
            dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(of(updated));
            TestBed.inject(NutritionDataInvalidationService)[report]();
            TestBed.tick();

            expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ date: new Date(Date.UTC(TEST_YEAR, 2, SELECTED_DAY)) }),
                expect.any(HttpContext),
            );
            expect(facade.selectedDate()).toEqual(new Date(TEST_YEAR, 2, SELECTED_DAY));
            expect(facade.tdeeInsight()).toEqual(updated.tdeeInsight);
            expect(facade.isLoading()).toBe(false);
        },
    );
});

function pendingDashboardDialog(): { close: ReturnType<typeof vi.fn>; closed: Subject<unknown> } {
    const closed = new Subject<unknown>();
    const close = vi.fn<() => void>();
    const dialog = {
        close: (): void => {
            close();
        },
        afterClosed: (): Observable<unknown> => closed,
    };
    vi.spyOn(TestBed.inject(FdUiDialogService), 'open').mockReturnValue(dialog as ReturnType<FdUiDialogService['open']>);
    return { close, closed };
}

describe('Dashboard dialog ownership', () => {
    it('skips the meal dialog if its page is destroyed while loading the component', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        mockMealDialog({ action: 'Edit', id: meal.id });
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        const pending = facade.openMealDetailsAsync(meal.id, meal);
        TestBed.resetTestingModule();
        await pending;
        expect(open).not.toHaveBeenCalled();
    });

    it('closes a pending meal dialog and ignores a late delete', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        const { close, closed } = pendingDashboardDialog();
        const remove = vi.spyOn(TestBed.inject(MealService), 'deleteById').mockReturnValue(of(void 0));
        const pending = facade.openMealDetailsAsync(meal.id, meal);
        await vi.waitFor(() => {
            expect(closed.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        expect(closed.observed).toBe(false);
        closed.next({ action: 'Delete', id: meal.id });
        await pending;
        expect(remove).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledOnce();
    });

    it('skips an edit when the page leaves between the dialog result and its continuation', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        const { close, closed } = pendingDashboardDialog();
        const edit = vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync');
        const pending = facade.openMealDetailsAsync(meal.id, meal);
        await vi.waitFor(() => {
            expect(closed.observed).toBe(true);
        });
        closed.next({ action: 'Edit', id: meal.id });
        TestBed.resetTestingModule();
        await pending;
        expect(edit).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });
});

describe('Dashboard writes on teardown', () => {
    it('does not submit a goal from a stale TDEE callback', async () => {
        const { facade, goalsService } = setupFacade();
        TestBed.resetTestingModule();
        await expect(facade.applyTdeeGoalAsync(TDEE_TARGET)).resolves.toBe(false);
        expect(goalsService.updateGoals).not.toHaveBeenCalled();
    });

    it('does not show a late meal deletion error on a different page', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        mockMealDialog({ action: 'Delete', id: meal.id });
        const response = new Subject<void>();
        vi.spyOn(TestBed.inject(MealService), 'deleteById').mockReturnValue(response);
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const pending = facade.openMealDetailsAsync(meal.id, meal);
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        response.error(new Error('offline'));
        await pending;
        expect(error).not.toHaveBeenCalled();
    });

    it('invalidates nutrition without refreshing a destroyed dashboard after a confirmed meal deletion', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        mockMealDialog({ action: 'Delete', id: meal.id });
        const response = new Subject<void>();
        vi.spyOn(TestBed.inject(MealService), 'deleteById').mockReturnValue(response);
        const reload = vi.spyOn(facade, 'reload');
        const invalidate = vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation');
        const pending = facade.openMealDetailsAsync(meal.id, meal);
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });
        TestBed.resetTestingModule();
        response.next();
        await pending;
        expect(invalidate).toHaveBeenCalledOnce();
        expect(reload).not.toHaveBeenCalled();
    });
});

describe('Dashboard meal details', () => {
    it('shows the full record before confirming deletion of a revisionless preview', async () => {
        const { facade } = setupFacade();
        const current = { ...createMeal(), comment: 'Edited since preview', revision: 'shown' };
        const service = TestBed.inject(MealService);
        const read = vi.spyOn(service, 'getById').mockReturnValue(of(current));
        const remove = vi.spyOn(service, 'deleteById').mockReturnValue(of(undefined));
        mockMealDialog({ action: 'Delete', id: current.id });

        await facade.openMealDetailsAsync(current.id, { ...createMeal(), revision: null });

        expect(read).toHaveBeenCalledExactlyOnceWith(current.id);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({ data: { ...current, repeatDate: facade.selectedDate(), displayZone: facade.timeZoneId() } }),
        );
        expect(remove).toHaveBeenCalledExactlyOnceWith(current.id, 'shown');
    });

    it('does not offer stale actions when the full record is unavailable', async () => {
        const { facade } = setupFacade();
        const meal = { ...createMeal(), revision: undefined };
        vi.spyOn(TestBed.inject(MealService), 'getById').mockReturnValue(of(null));
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        await facade.openMealDetailsAsync(meal.id, meal);
        expect(open).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith('ERRORS.LOAD_FAILED_TITLE');
    });

    it('ignores a detail response after switching to another day', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        const read = new Subject<Meal>();
        vi.spyOn(TestBed.inject(MealService), 'getById').mockReturnValue(read);
        const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
        const pending = facade.openMealDetailsAsync(meal.id, { ...meal, revision: null });
        const next = new Date(facade.selectedDate());
        next.setDate(next.getDate() + 1);
        facade.setSelectedDate(next);
        read.next(meal);
        await pending;
        expect(open).not.toHaveBeenCalled();
    });
});

describe('Dashboard meal detail navigation', () => {
    it('opens a full-day source meal that is absent from the dashboard preview', async () => {
        const { facade } = setupFacade();
        const meal = createMeal();
        facade.initialize();
        TestBed.tick();
        expect(facade.meals()).toEqual([]);
        mockMealDialog({ action: 'Edit', id: meal.id });

        await facade.openMealDetailsAsync(meal.id, meal);

        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({
                preset: 'detail',
                data: { ...meal, repeatDate: facade.selectedDate(), displayZone: facade.timeZoneId() },
            }),
        );
        expect(vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync')).toHaveBeenCalledWith(meal.id, facade.selectedDate());
    });
    it('opens the detail dialog and navigates only when Edit is selected', async () => {
        const { facade, snapshot } = setupFacade();
        const meal = {
            id: entityId<'meal'>('meal-details'),
            revision: 'shown',
            date: utcInstant('2026-03-15'),
            totalCalories: 100,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
        };
        snapshot.meals.items.push(meal);
        facade.initialize();
        TestBed.tick();
        const dialog = TestBed.inject(FdUiDialogService);
        const open = vi.spyOn(dialog, 'open');
        const closedDialog = { afterClosed: (): Observable<undefined> => of(undefined) };
        open.mockReturnValue(closedDialog as ReturnType<FdUiDialogService['open']>);
        const navigate = vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync');
        await facade.openMealDetailsAsync(meal.id);
        expect(open).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({
                preset: 'detail',
                data: { ...meal, repeatDate: facade.selectedDate(), displayZone: facade.timeZoneId() },
            }),
        );
        expect(navigate).not.toHaveBeenCalled();
        const editDialog = { afterClosed: (): Observable<{ action: string; id: string }> => of({ action: 'Edit', id: meal.id }) };
        open.mockReturnValue(editDialog as ReturnType<FdUiDialogService['open']>);
        await facade.openMealDetailsAsync(meal.id);
        expect(navigate).toHaveBeenCalledWith(meal.id, facade.selectedDate());
    });
});
describe('Dashboard measurement dates', () => {
    it.each([true, false])('exposes the latest measurement dates or the empty state (present=%s)', present => {
        const { facade, snapshot } = setupFacade();
        const date = calendarDate('2026-03-15');
        snapshot.weight.latest = present ? { date, weightKg: LATEST_WEIGHT } : null;
        snapshot.waist.latest = present ? { date, circumferenceCm: LATEST_WAIST } : null;
        expect(facade.latestWeightDate()).toBeNull();
        expect(facade.latestWaistDate()).toBeNull();

        facade.initialize();
        TestBed.tick();

        expect(facade.latestWeightDate()).toBe(present ? date : null);
        expect(facade.latestWaistDate()).toBe(present ? date : null);
    });
});

describe('DashboardFacade favorites', () => {
    it('toggles a dashboard meal favorite and ignores duplicate clicks while saving', () => {
        const { facade, snapshot } = setupFacade();
        snapshot.meals.items.push({
            id: entityId<'meal'>('meal-1'),
            date: utcInstant('2026-03-15'),
            totalCalories: 100,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
        });
        facade.initialize();
        TestBed.tick();
        const service = TestBed.inject(FavoriteMealService);
        const pending = new Subject<FavoriteMeal>();
        const add = vi.spyOn(service, 'add').mockReturnValue(pending);
        const remove = vi.spyOn(service, 'remove').mockReturnValue(of(undefined));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(add).toHaveBeenCalledTimes(1);
        expect(facade.favoriteLoadingIds().has('meal-1')).toBe(true);
        pending.next({
            id: entityId<'favorite-meal'>('favorite-1'),
            mealId: entityId<'meal'>('meal-1'),
            name: null,
            createdAtUtc: utcInstant('2026-03-15'),
            mealDate: utcInstant('2026-03-15'),
            mealType: null,
            totalCalories: 100,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            itemCount: 0,
        });
        pending.complete();
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(true);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(remove).toHaveBeenCalledWith('favorite-1');
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(false);
    });
});

describe('DashboardFacade loading (1)', () => {
    it('should load snapshot on initialize', () => {
        const { facade, dashboardService, layout, snapshot } = setupFacade();

        facade.initialize();
        TestBed.tick();

        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(1);
        expect(facade.snapshot()).toEqual(snapshot);
        expect(layout.initializeLayout).toHaveBeenCalledWith(snapshot.dashboardLayout);
    });
    it('should reload snapshot when selected date changes', () => {
        const { facade, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const initialCallCount = dashboardService.getSnapshot.mock.calls.length;

        facade.setSelectedDate(new Date('2026-03-20T12:00:00Z'));
        TestBed.tick();

        expect(dashboardService.getSnapshot.mock.calls).toHaveLength(initialCallCount + 1);
    });
});

describe('Dashboard energy estimate during loading', () => {
    it('hides the retained estimate until the selected day has loaded', () => {
        const { facade, dashboardService, snapshot } = setupFacade();
        snapshot.tdeeInsight = ENERGY_ESTIMATE;
        facade.initialize(new Date(TEST_YEAR, 2, SELECTED_DAY));
        TestBed.tick();
        expect(facade.tdeeInsight()).toBe(ENERGY_ESTIMATE);

        const nextDay = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshot.mockReturnValueOnce(nextDay);
        facade.setSelectedDate(new Date(TEST_YEAR, 2, NEXT_DAY));
        TestBed.tick();
        expect(facade.tdeeInsight()).toBeNull();
        expect(facade.hasSnapshot()).toBe(false);

        nextDay.next({ ...snapshot, tdeeInsight: null });
        nextDay.complete();
        expect(facade.tdeeInsight()).toBeNull();
    });

    it('keeps the estimate during a same-day refresh and clears it on a confirmed empty result', () => {
        const { facade, dashboardService, snapshot } = setupFacade();
        snapshot.tdeeInsight = ENERGY_ESTIMATE;
        facade.initialize(new Date(TEST_YEAR, 2, SELECTED_DAY));
        TestBed.tick();

        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshot.mockReturnValueOnce(refresh);
        facade.reload();
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.tdeeInsight()).toBe(ENERGY_ESTIMATE);

        refresh.next({ ...snapshot, tdeeInsight: null });
        refresh.complete();
        expect(facade.isLoading()).toBe(false);
        expect(facade.tdeeInsight()).toBeNull();
    });
});

describe('DashboardFacade retained results', () => {
    it('preserves a settled result through a failed refresh and retry, including empty fields', () => {
        const { facade, dashboardService, snapshot } = setupFacade();
        snapshot.advice = null;
        facade.initialize();
        TestBed.tick();
        const current = facade.snapshot();
        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshot.mockReturnValueOnce(refresh);
        facade.reload();
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.isHydrationLoading()).toBe(false);
        expect(facade.snapshot()).toBe(current);
        refresh.error(new Error('offline'));
        TestBed.tick();
        expect(facade.loadError()).toBe('DASHBOARD.LOAD_ERROR');
        expect(facade.isLoading()).toBe(false);
        expect(facade.snapshot()).toBe(current);
        facade.reload();
        TestBed.tick();
        expect(facade.loadError()).toBeNull();
        expect(facade.hasSnapshot()).toBe(true);
    });

    it('never falls back to a previous day on failure or a silent retry', () => {
        const { facade, dashboardService } = setupFacade();
        facade.initialize(new Date(TEST_YEAR, 2, SELECTED_DAY));
        TestBed.tick();
        dashboardService.getSnapshot.mockReturnValueOnce(throwError(() => new Error('day offline')));
        facade.setSelectedDate(new Date(TEST_YEAR, 2, NEXT_DAY));
        TestBed.tick();
        expect(facade.loadError()).toBe('DASHBOARD.LOAD_ERROR');
        expect(facade.snapshot()).toBeNull();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(new Subject<DashboardSnapshot>());
        facade.reload(false);
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.hasSnapshot()).toBe(false);
    });
});

describe('DashboardFacade loading (2)', () => {
    it('hides all previous-day data while loading a different date', () => {
        const { facade, dashboardService } = setupFacade();
        const reload$ = new Subject<DashboardSnapshot>();
        facade.initialize();
        TestBed.tick();
        dashboardService.getSnapshot.mockReturnValueOnce(reload$);

        facade.setSelectedDate(new Date('2026-03-20T12:00:00Z'));
        TestBed.tick();

        expect(facade.isLoading()).toBe(true);
        expect(facade.hasSnapshot()).toBe(false);
        expect(facade.snapshot()).toBeNull();
        expect(facade.todayCalories()).toBe(0);

        reload$.next(createSnapshot(UPDATED_SNAPSHOT_CALORIES));
        reload$.complete();
        expect(facade.isLoading()).toBe(false);
        expect(facade.hasSnapshot()).toBe(true);
    });
    it('should use normalized fallback locale for snapshot requests', () => {
        const { facade, dashboardService, translateService } = setupFacade();
        translateService.getCurrentLang.mockReturnValue('');
        translateService.getFallbackLang.mockReturnValue('ru-RU');

        facade.initialize();
        TestBed.tick();

        expect(dashboardService.getSnapshot).toHaveBeenCalledWith(expect.objectContaining({ locale: 'ru' }), expect.any(HttpContext));
    });
});

describe('DashboardFacade loading (3)', () => {
    it('should reload silently without toggling full dashboard loading', () => {
        const { facade, dashboardService, snapshot } = setupFacade();
        const reload$ = new Subject<DashboardSnapshot>();
        facade.initialize();
        TestBed.tick();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(reload$);

        facade.reload(false);
        TestBed.tick();

        expect(facade.isLoading()).toBe(false);

        reload$.next(snapshot);
        reload$.complete();
        expect(facade.snapshot()).toEqual(snapshot);
    });
    it('should keep current snapshot when silent reload fails', () => {
        const { facade, dashboardService, snapshot, layout } = setupFacade();
        facade.initialize();
        TestBed.tick();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('snapshot failed')));

        facade.reload(false);
        TestBed.tick();

        expect(facade.snapshot()).toEqual(snapshot);
        expect(layout.initializeLayout).toHaveBeenCalledTimes(1);
    });
});

describe('DashboardFacade loading (4)', () => {
    it('should record an error and preserve current data when silent reload returns null', () => {
        const { facade, dashboardService, snapshot, layout } = setupFacade();
        facade.initialize();
        TestBed.tick();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(of(null));

        facade.reload(false);
        TestBed.tick();

        expect(facade.loadError()).toBe('DASHBOARD.LOAD_ERROR');
        expect(facade.snapshot()).toEqual(snapshot);
        expect(layout.initializeLayout).toHaveBeenCalledTimes(1);
    });
    it('should ignore stale snapshot responses after selected date changes', () => {
        const { facade, dashboardService } = setupFacade();
        const firstRequest$ = new Subject<DashboardSnapshot>();
        const secondRequest$ = new Subject<DashboardSnapshot>();
        const firstSnapshot = createSnapshot(DEFAULT_SNAPSHOT_CALORIES);
        const secondSnapshot = createSnapshot(UPDATED_SNAPSHOT_CALORIES);
        dashboardService.getSnapshot.mockReturnValueOnce(firstRequest$).mockReturnValueOnce(secondRequest$);

        facade.initialize();
        TestBed.tick();
        facade.setSelectedDate(new Date('2026-03-20T12:00:00Z'));
        TestBed.tick();
        secondRequest$.next(secondSnapshot);
        secondRequest$.complete();
        firstRequest$.next(firstSnapshot);
        firstRequest$.complete();

        expect(facade.snapshot()).toEqual(secondSnapshot);
        expect(facade.todayCalories()).toBe(UPDATED_SNAPSHOT_CALORIES);
        expect(facade.hasSnapshot()).toBe(true);
    });
});

describe('DashboardFacade actions', () => {
    it('keeps water controls busy until the refreshed total arrives', () => {
        const { facade, hydrationService, dashboardService, snapshot } = setupFacade();
        const write = new Subject<HydrationEntry>();
        const refresh = new Subject<DashboardSnapshot>();
        hydrationService.addEntry.mockReturnValueOnce(write);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(facade.isHydrationLoading()).toBe(true);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(1);
        write.next(CREATED_WATER_ENTRY);
        write.complete();
        expect(facade.isHydrationLoading()).toBe(true);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(1);
        refresh.next({ ...snapshot, hydration: { dateUtc: calendarDate('2026-03-15T00:00:00.000Z'), goalMl: 2000, totalMl: 750 } });
        refresh.complete();
        expect(facade.hydration()?.totalMl).toBe(UPDATED_HYDRATION_ML);
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it('should reload snapshot after hydration update succeeds', () => {
        const { facade, dashboardService, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();

        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();

        expect(hydrationService.addEntry).toHaveBeenCalled();
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(1);
    });

    it('should send every sequential hydration action', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();

        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        facade.addHydration(SECOND_HYDRATION_AMOUNT_ML);
        TestBed.tick();

        expect(hydrationService.addEntry).toHaveBeenCalledTimes(2);
        expect(hydrationService.addEntry).toHaveBeenNthCalledWith(1, HYDRATION_AMOUNT_ML, expect.any(Date));
        expect(hydrationService.addEntry).toHaveBeenNthCalledWith(2, SECOND_HYDRATION_AMOUNT_ML, expect.any(Date));
    });

    it('should update calorie goal and reload snapshot after applying TDEE suggestion', async () => {
        const { facade, dashboardService, goalsService, snapshot } = setupFacade();
        snapshot.tdeeInsight = {
            goalsRevision: 'seen-on-dashboard',
            estimatedTdee: null,
            adaptiveTdee: null,
            bmr: null,
            suggestedCalorieTarget: TDEE_TARGET,
            currentCalorieTarget: null,
            weightTrendPerWeek: null,
            confidence: 'low',
            dataDaysUsed: 0,
            goalAdjustmentHint: null,
        };
        facade.initialize();
        TestBed.tick();

        facade.applyTdeeGoal(TDEE_TARGET);

        expect(goalsService.updateGoals).toHaveBeenCalledWith({
            dailyCalorieTarget: TDEE_TARGET,
            expectedRevision: 'seen-on-dashboard',
        });
        await vi.waitFor(() => {
            expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(1);
        });
    });
});

describe('Dashboard hydration refresh recovery', () => {
    it('should keep snapshot when hydration refresh fails after update succeeds', () => {
        const { facade, dashboardService, hydrationService, snapshot } = setupFacade();
        facade.initialize();
        TestBed.tick();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('snapshot failed')));

        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();

        expect(hydrationService.addEntry).toHaveBeenCalled();
        expect(facade.snapshot()).toEqual(snapshot);
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it('reports a failed hydration update without changing the total and allows retry', () => {
        const { facade, hydrationService, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const originalTotal = facade.hydration()?.totalMl;
        const toast = TestBed.inject(FdUiToastService);
        const initialLoads = dashboardService.getSnapshotSilentlyStrict.mock.calls.length;
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new Error('hydration failed')));

        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();

        expect(facade.isHydrationLoading()).toBe(false);
        expect(facade.hydration()?.totalMl).toBe(originalTotal);
        const retry = requiredItem(toast.toasts(), 0);
        expect(retry).toMatchObject({
            message: 'HYDRATION_CARD.ADD_ERROR',
            detail: 'HYDRATION_CARD.ADD_ERROR_DETAIL',
            action: 'ERRORS.RETRY',
            duration: 0,
        });
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(initialLoads);

        toast.triggerAction(retry.id);
        toast.triggerAction(retry.id);
        TestBed.tick();

        expect(hydrationService.addEntry).toHaveBeenCalledTimes(2);
        expect(hydrationService.addEntry).toHaveBeenLastCalledWith(HYDRATION_AMOUNT_ML, expect.any(Date));
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(initialLoads + 1);
    });
});

describe('DashboardFacade request lifecycle', () => {
    it('initializes once with the requested local day and ignores a time change within that day', () => {
        const { facade, dashboardService } = setupFacade();
        const date = new Date(TEST_YEAR, 2, SELECTED_DAY, EVENING_HOUR);
        facade.initialize(date);
        TestBed.tick();
        facade.initialize(new Date(TEST_YEAR, 2, NEXT_DAY));
        TestBed.tick();
        facade.setSelectedDate(new Date(TEST_YEAR, 2, SELECTED_DAY, CUSTOM_REDUCE_HOURS));
        TestBed.tick();
        expect(facade.selectedDate()).toEqual(new Date(TEST_YEAR, 2, SELECTED_DAY));
        expect(facade.isTodaySelected()).toBe(false);
        expect(dashboardService.getSnapshot).toHaveBeenCalledTimes(1);
    });

    it('refreshes in the new language without clearing the current snapshot', () => {
        const { facade, dashboardService, translateService, snapshot } = setupFacade();
        facade.initialize();
        TestBed.tick();
        translateService.getCurrentLang.mockReturnValue('ru-RU');
        translateService.onLangChange.next({ lang: 'ru-RU' });
        TestBed.tick();
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledWith(
            expect.objectContaining({ locale: 'ru' }),
            expect.any(HttpContext),
        );
        expect(facade.snapshot()).toEqual(snapshot);
        expect(facade.isLoading()).toBe(false);
    });

    it.each(['null', 'error'] as const)('finishes initial loading with an error for %s and recovers on retry', failure => {
        const { facade, dashboardService, layout, snapshot } = setupFacade();
        dashboardService.getSnapshot.mockReturnValueOnce(failure === 'null' ? of(null) : throwError(() => new Error('offline')));
        facade.initialize();
        TestBed.tick();
        expect(facade.loadError()).toBe('DASHBOARD.LOAD_ERROR');
        expect(facade.isLoading()).toBe(false);
        expect(facade.hasSnapshot()).toBe(false);
        expect(layout.initializeLayout).not.toHaveBeenCalled();
        facade.reload();
        TestBed.tick();
        expect(facade.loadError()).toBeNull();
        expect(facade.snapshot()).toEqual(snapshot);
        expect(layout.initializeLayout).toHaveBeenCalledExactlyOnceWith(snapshot.dashboardLayout);
    });

    it.each(['null', 'error'] as const)('ignores a stale %s after a newer day succeeds', failure => {
        const { facade, dashboardService, snapshot, layout } = setupFacade();
        const pending = new Subject<DashboardSnapshot | null>();
        dashboardService.getSnapshot.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        facade.setSelectedDate(new Date(TEST_YEAR, 2, OTHER_DAY));
        TestBed.tick();
        if (failure === 'null') {
            pending.next(null);
        } else {
            pending.error(new Error('late error'));
        }
        expect(facade.snapshot()).toEqual(snapshot);
        expect(facade.loadError()).toBeNull();
        expect(layout.initializeLayout).toHaveBeenCalledTimes(1);
    });

    it('unsubscribes pending loads and language changes on destruction', () => {
        const { facade, dashboardService, translateService, layout } = setupFacade();
        const pending = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshot.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        translateService.onLangChange.next({ lang: 'ru' });
        pending.next(createSnapshot());
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
        expect(layout.initializeLayout).not.toHaveBeenCalled();
    });
});

describe('DashboardFacade meal mutations (1)', () => {
    it('ignores actions for a missing meal', async () => {
        const { facade } = setupFacade();
        await facade.openMealDetailsAsync('missing');
        facade.toggleMealFavorite(entityId<'meal'>('missing'));
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(vi.spyOn(TestBed.inject(FavoriteMealService), 'add')).not.toHaveBeenCalled();
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
    it('invalidates nutrition and refreshes after a successful deletion', async () => {
        const { facade, snapshot, dashboardService } = setupFacade();
        snapshot.meals.items.push(createMeal());
        facade.initialize();
        TestBed.tick();
        mockMealDialog({ action: 'Delete', id: 'meal-1' });
        const remove = vi.spyOn(TestBed.inject(MealService), 'deleteById').mockReturnValue(of(undefined));
        await facade.openMealDetailsAsync('meal-1');
        TestBed.tick();
        expect(remove).toHaveBeenCalledExactlyOnceWith('meal-1', 'dashboard-revision');
        expect(vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation')).toHaveBeenCalledTimes(1);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(1);
    });
});

describe('DashboardFacade meal mutations (2)', () => {
    it('does not navigate when a repeat lands on the currently selected profile day', async () => {
        const { facade, snapshot } = setupFacade(() => ({ timeZoneId: 'Pacific/Kiritimati' }));
        const meal = createMeal();
        snapshot.meals.items.push(meal);
        facade.initialize(new Date('2026-03-15T00:00:00'));
        TestBed.tick();
        mockMealDialog({ action: 'Repeat', id: meal.id, repeatedAt: '2026-03-14T12:30:00Z' });
        expect(await facade.openMealDetailsAsync(meal.id)).toBeUndefined();
    });

    it('opens with the selected profile day and returns the saved day without resubmitting the meal', async () => {
        const zone = 'Pacific/Kiritimati';
        const { facade, snapshot } = setupFacade(() => ({ timeZoneId: zone }));
        const meal = createMeal();
        snapshot.meals.items.push(meal);
        const day = new Date('2026-03-15T00:00:00');
        facade.initialize(day);
        TestBed.tick();
        mockMealDialog({ action: 'Repeat', id: meal.id, repeatedAt: '2026-03-15T12:30:00Z' });
        const target = await facade.openMealDetailsAsync(meal.id);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
            preset: 'detail',
            size: 'md',
            data: { ...meal, displayZone: zone, repeatDate: day },
        });
        expect(target).toEqual(new Date('2026-03-16T00:00:00'));
        expect(vi.spyOn(TestBed.inject(MealService), 'deleteById')).not.toHaveBeenCalled();
        expect(vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation')).not.toHaveBeenCalled();
    });
    it('reports delete failure without invalidating or refreshing', async () => {
        const { facade, snapshot, dashboardService } = setupFacade();
        snapshot.meals.items.push(createMeal());
        facade.initialize();
        TestBed.tick();
        mockMealDialog({ action: 'Delete', id: 'meal-1' });
        vi.spyOn(TestBed.inject(MealService), 'deleteById').mockReturnValue(throwError(() => new Error('offline')));
        await facade.openMealDetailsAsync('meal-1');
        expect(vi.spyOn(TestBed.inject(FdUiToastService), 'error')).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
        expect(vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation')).not.toHaveBeenCalled();
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
    });
    it('clears local favorite overrides when the detail dialog changes favorites', async () => {
        const { facade, snapshot, dashboardService } = setupFacade();
        snapshot.meals.items.push(createMeal());
        facade.initialize();
        TestBed.tick();
        vi.spyOn(TestBed.inject(FavoriteMealService), 'add').mockReturnValue(of(createFavorite()));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(true);
        mockMealDialog({ action: 'FavoriteChanged', id: 'meal-1' });
        TestBed.inject(NutritionDataInvalidationService).reportMealMutation();
        await facade.openMealDetailsAsync('meal-1');
        TestBed.tick();
        expect(requiredItem(facade.meals(), 0).isFavorite).not.toBe(true);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(1);
        expect(vi.spyOn(TestBed.inject(MealService), 'deleteById')).not.toHaveBeenCalled();
    });
});

describe('DashboardFacade meal mutations (3)', () => {
    it.each([true, false])('looks up a missing favorite id (found=%s)', found => {
        const { facade, snapshot } = setupFacade();
        snapshot.meals.items.push({ ...createMeal(), isFavorite: true });
        facade.initialize();
        TestBed.tick();
        const favorites = TestBed.inject(FavoriteMealService);
        vi.mocked(vi.spyOn(favorites, 'getLookupPage')).mockReturnValue(of(found ? [createFavorite()] : []));
        vi.mocked(vi.spyOn(favorites, 'remove')).mockReturnValue(of(undefined));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(vi.spyOn(favorites, 'getLookupPage')).toHaveBeenCalledTimes(1);
        if (found) {
            expect(vi.spyOn(favorites, 'remove')).toHaveBeenCalledWith('favorite-1');
        } else {
            expect(vi.spyOn(favorites, 'remove')).not.toHaveBeenCalled();
        }
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(false);
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
    it.each([false, true])('preserves favorite state and allows retry after an error (wasFavorite=%s)', wasFavorite => {
        const { facade, snapshot } = setupFacade();
        snapshot.meals.items.push({ ...createMeal(), isFavorite: wasFavorite, favoriteMealId: entityId<'favorite-meal'>('favorite-1') });
        facade.initialize();
        TestBed.tick();
        const favorites = TestBed.inject(FavoriteMealService);
        vi.mocked(vi.spyOn(favorites, 'add')).mockReturnValue(throwError(() => new Error('offline')));
        vi.mocked(vi.spyOn(favorites, 'remove')).mockReturnValue(throwError(() => new Error('offline')));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(wasFavorite);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(vi.spyOn(TestBed.inject(FdUiToastService), 'error')).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
        vi.mocked(vi.spyOn(favorites, 'add')).mockReturnValue(of(createFavorite()));
        vi.mocked(vi.spyOn(favorites, 'remove')).mockReturnValue(of(undefined));
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        expect(requiredItem(facade.meals(), 0).isFavorite).toBe(!wasFavorite);
    });
});

describe('DashboardFacade meal mutations (4)', () => {
    it('cancels a pending favorite mutation and clears busy state on destruction', () => {
        const { facade, snapshot } = setupFacade();
        snapshot.meals.items.push(createMeal());
        facade.initialize();
        TestBed.tick();
        const pending = new Subject<FavoriteMeal>();
        vi.spyOn(TestBed.inject(FavoriteMealService), 'add').mockReturnValue(pending);
        facade.toggleMealFavorite(entityId<'meal'>('meal-1'));
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(requiredItem(facade.meals(), 0).isFavorite).not.toBe(true);
    });
});

describe('DashboardFacade view data (1)', () => {
    it('provides safe empty values before the first snapshot and while loading', () => {
        const { facade, dashboardService } = setupFacade();
        expect(facade.isTodaySelected()).toBe(true);
        expect(facade.cycleHidden()).toBe(false);
        expect(facade.dailyGoal()).toBe(0);
        expect(facade.todayCalories()).toBe(0);
        expect(facade.caloriesBurned()).toBe(0);
        expect(facade.meals()).toEqual([]);
        expect(facade.weeklyCalories()).toEqual([]);
        expect(facade.weeklyConsumed()).toBe(0);
        for (const value of [
            facade.latestWeight(),
            facade.previousWeight(),
            facade.desiredWeightKg(),
            facade.latestWaist(),
            facade.previousWaist(),
            facade.desiredWaistCm(),
            facade.hydration(),
            facade.dailyAdvice(),
            facade.cycle(),
            facade.tdeeInsight(),
            facade.currentFastingSession(),
            facade.weightTrend.weightTrendCurrent(),
            facade.waistTrend.waistTrendCurrent(),
        ]) {
            expect(value).toBeNull();
        }
        expect(facade.fastingIsActive()).toBe(false);
        const pending = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshot.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.hasSnapshot()).toBe(false);
        expect(facade.isHydrationLoading()).toBe(true);
        pending.next(createSnapshot());
        pending.complete();
        expect(facade.hasSnapshot()).toBe(true);
    });
});

describe('DashboardFacade snapshot mapping', () => {
    it('preserves cycle privacy without cycle details and updates it after a refresh', () => {
        const { facade, snapshot, dashboardService } = setupFacade();
        snapshot.cycleHidden = true;
        facade.initialize();
        TestBed.tick();
        expect(facade.cycleHidden()).toBe(true);
        expect(facade.cycle()).toBeNull();

        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(of({ ...snapshot, cycleHidden: false }));
        facade.reload(false);
        TestBed.tick();
        expect(facade.cycleHidden()).toBe(false);
        expect(facade.cycle()).toBeNull();
    });

    it('maps real snapshot measurements and weekly totals without mixing weight and waist', () => {
        const { facade, snapshot } = setupFacade();
        snapshot.weight = {
            latest: { date: calendarDate('2026-03-15'), weightKg: 78 },
            previous: { date: calendarDate('2026-03-14'), weightKg: 79 },
            desiredWeightKg: 75,
        };
        snapshot.waist = {
            latest: { date: calendarDate('2026-03-15'), circumferenceCm: 85 },
            previous: { date: calendarDate('2026-03-14'), circumferenceCm: 86 },
            desiredWaistCm: 80,
        };
        snapshot.caloriesBurned = 300;
        snapshot.weeklyCalories = [
            { date: '2026-03-14', calories: 1600 },
            { date: '2026-03-15', calories: 1200 },
        ];
        facade.initialize();
        TestBed.tick();
        expect([facade.latestWeight(), facade.previousWeight(), facade.desiredWeightKg()]).toEqual([
            LATEST_WEIGHT,
            PREVIOUS_WEIGHT,
            DESIRED_WEIGHT,
        ]);
        expect([facade.latestWaist(), facade.previousWaist(), facade.desiredWaistCm()]).toEqual([
            LATEST_WAIST,
            PREVIOUS_WAIST,
            DESIRED_WAIST,
        ]);
        expect(facade.weightTrend.weightTrendCurrent()).toBe(LATEST_WEIGHT);
        expect(facade.waistTrend.waistTrendCurrent()).toBe(LATEST_WAIST);
        expect(facade.dailyGoal()).toBe(DAILY_CALORIE_GOAL);
        expect(facade.caloriesBurned()).toBe(BURNED_CALORIES);
        expect(facade.weeklyConsumed()).toBe(WEEKLY_CALORIES);
        expect(facade.weeklyCalories()).toEqual(snapshot.weeklyCalories);
        expect(facade.hydration()).toEqual(snapshot.hydration);
        expect(facade.nutritionInsight()).toBeDefined();
    });
});

describe('DashboardFacade view data (2)', () => {
    it('cancels a pending water write when the page is destroyed', () => {
        const { facade, hydrationService, dashboardService } = setupFacade();
        const pending = new Subject<HydrationEntry>();
        hydrationService.addEntry.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(facade.isHydrationLoading()).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
        expect(facade.isHydrationLoading()).toBe(false);
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
    });
});

function createMeal(): Meal {
    return {
        id: entityId<'meal'>('meal-1'),
        revision: 'dashboard-revision',
        date: utcInstant('2026-03-15'),
        totalCalories: 100,
        totalProteins: 0,
        totalFats: 0,
        totalCarbs: 0,
        totalFiber: 0,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        items: [],
    };
}

function createFavorite(): FavoriteMeal {
    return {
        id: entityId<'favorite-meal'>('favorite-1'),
        mealId: entityId<'meal'>('meal-1'),
        name: null,
        createdAtUtc: utcInstant('2026-03-15'),
        mealDate: utcInstant('2026-03-15'),
        mealType: null,
        totalCalories: 100,
        totalProteins: 0,
        totalFats: 0,
        totalCarbs: 0,
        itemCount: 0,
    };
}

function mockMealDialog(result: { action: string; id: string; repeatedAt?: string }): void {
    const dialog = { afterClosed: (): Observable<typeof result> => of(result) };
    vi.spyOn(TestBed.inject(FdUiDialogService), 'open').mockReturnValue(dialog as ReturnType<FdUiDialogService['open']>);
}

describe('Dashboard TDEE goal application failure', () => {
    it('reports a rejected update without refreshing the unchanged dashboard', async () => {
        const { facade, goalsService, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const loads = dashboardService.getSnapshotSilentlyStrict.mock.calls.length;
        goalsService.updateGoals.mockReturnValueOnce(of(null));
        facade.applyTdeeGoal(TDEE_TARGET);
        await vi.waitFor(() => {
            expect(vi.spyOn(TestBed.inject(FdUiToastService), 'error')).toHaveBeenCalledWith('TDEE_CARD.APPLY_ERROR');
        });
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(loads);
    });

    it('ignores duplicate card actions while the goal update is pending', () => {
        const { facade, goalsService } = setupFacade();
        const pending = new Subject<null>();
        goalsService.updateGoals.mockReturnValue(pending);
        facade.applyTdeeGoal(TDEE_TARGET);
        facade.applyTdeeGoal(TDEE_TARGET);
        expect(goalsService.updateGoals).toHaveBeenCalledOnce();
        pending.next(null);
        pending.complete();
    });
});

describe('Dashboard asynchronous TDEE persistence', () => {
    it.each([0, Number.NaN])('leaves the saved goal unchanged for invalid target %s', async target => {
        const { facade, goalsService, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();

        expect(await facade.applyTdeeGoalAsync(target)).toBe(false);
        expect(facade.isApplyingTdeeGoal()).toBe(false);
        expect(goalsService.updateGoals).not.toHaveBeenCalled();
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
    });

    it.each([of(null), throwError(() => new Error('offline'))])(
        'returns a failed result and allows retry without a stale refresh',
        async failed => {
            const { facade, goalsService, dashboardService } = setupFacade();
            facade.initialize();
            TestBed.tick();
            const loads = dashboardService.getSnapshotSilentlyStrict.mock.calls.length;
            goalsService.updateGoals.mockReturnValueOnce(failed);
            expect(await facade.applyTdeeGoalAsync(TDEE_TARGET)).toBe(false);
            expect(facade.isApplyingTdeeGoal()).toBe(false);
            expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(loads);
            expect(await facade.applyTdeeGoalAsync(TDEE_TARGET)).toBe(true);
            TestBed.tick();
            expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledTimes(loads + 1);
        },
    );

    it('cancels a goal write when the page is destroyed and does not refresh', async () => {
        const { facade, goalsService, dashboardService } = setupFacade();
        const pending = new Subject<null>();
        goalsService.updateGoals.mockReturnValue(pending);
        const saving = facade.applyTdeeGoalAsync(TDEE_TARGET);
        expect(facade.isApplyingTdeeGoal()).toBe(true);
        TestBed.resetTestingModule();
        expect(await saving).toBe(false);
        expect(pending.observed).toBe(false);
        expect(facade.isApplyingTdeeGoal()).toBe(false);
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
    });
});

describe('Dashboard water snackbar', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('waits for refreshed totals, then offers a temporary undo for the saved entry', () => {
        vi.useFakeTimers();
        const { facade, dashboardService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        const toast = TestBed.inject(FdUiToastService);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(toast.toasts()).toHaveLength(0);
        refresh.complete();
        expect(toast.toasts()[0]).toMatchObject({
            message: 'HYDRATION_CARD.ADDED_AMOUNT',
            icon: 'water_drop',
            action: 'HYDRATION_CARD.UNDO',
            duration: HYDRATION_UNDO_TOAST_DURATION_MS,
            verticalPosition: 'bottom',
        });
        vi.advanceTimersByTime(HYDRATION_UNDO_TOAST_DURATION_MS + TOAST_ANIMATION_BUFFER_MS);
        expect(toast.toasts()).toHaveLength(0);
    });

    it('replaces equal-portion actions and deletes only the most recent entry once', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const first = requiredItem(toast.toasts(), 0);
        const second = { ...CREATED_WATER_ENTRY, id: entityId<'hydration-entry'>('second-equal-portion') };
        hydrationService.addEntry.mockReturnValueOnce(of(second));
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const active = toast.toasts().filter(item => !item.leaving);
        expect(active).toHaveLength(1);
        toast.triggerAction(first.id);
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
        toast.triggerAction(requiredItem(active, 0).id);
        toast.triggerAction(requiredItem(active, 0).id);
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(second.id);
    });

    it.each(['deleted', 'already deleted'])('resolves the failed undo via the retry action when the entry is %s', state => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        hydrationService.deleteEntry.mockReturnValueOnce(throwError(() => new Error('offline')));
        toast.triggerAction(requiredItem(toast.toasts(), 0).id);
        const retry = toast.toasts().find(item => !item.leaving);
        expect(retry).toMatchObject({
            message: 'HYDRATION_CARD.UNDO_ERROR',
            detail: 'HYDRATION_CARD.UNDO_ERROR_DETAIL',
            action: 'ERRORS.RETRY',
            duration: 0,
        });
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
        if (retry === undefined) {
            throw new Error('Expected a retry action for the failed undo');
        }
        if (state === 'already deleted') {
            hydrationService.deleteEntry.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })));
        }
        toast.triggerAction(retry.id);
        expect(hydrationService.deleteEntry).toHaveBeenCalledTimes(2);
        expect(facade.lastHydrationUndo()).toBeNull();
    });
});

describe('Dashboard water snackbar update failure', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('restores the last saved undo only after the second serving failure is dismissed', () => {
        vi.useFakeTimers();
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const savedAction = toast.toasts().find(item => !item.leaving && item.action === 'HYDRATION_CARD.UNDO');
        if (savedAction === undefined) {
            throw new Error('Expected an undo action for the first serving');
        }

        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new Error('Second serving rejected')));
        facade.addHydration(SECOND_HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const active = toast.toasts().filter(item => !item.leaving);
        expect(active).toHaveLength(1);
        const retry = requiredItem(active, 0);
        expect(retry).toMatchObject({ message: 'HYDRATION_CARD.ADD_ERROR', action: 'ERRORS.RETRY' });
        expect(toast.toasts().find(item => item.id === savedAction.id)?.leaving).toBe(true);
        toast.dismiss(retry.id);
        vi.advanceTimersByTime(TOAST_ANIMATION_BUFFER_MS);
        const restored = toast.toasts().find(item => !item.leaving && item.action === 'HYDRATION_CARD.UNDO');
        if (restored === undefined) {
            throw new Error('Expected the failed addition to restore the previous undo action');
        }
        expect(restored.id).not.toBe(savedAction.id);
        toast.triggerAction(savedAction.id);
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
        toast.triggerAction(restored.id);
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(CREATED_WATER_ENTRY.id);
    });

    it('does not retry or restore undo after leaving the original day', () => {
        vi.useFakeTimers();
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new Error('Add failed')));
        facade.addHydration(SECOND_HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const retry = requiredItem(
            toast.toasts().filter(item => !item.leaving),
            0,
        );
        const original = facade.selectedDate();
        const previous = new Date(original);
        previous.setDate(previous.getDate() - 1);
        facade.setSelectedDate(previous);
        facade.setSelectedDate(original);
        TestBed.tick();
        toast.triggerAction(retry.id);
        vi.advanceTimersByTime(TOAST_ANIMATION_BUFFER_MS);
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(2);
        expect(toast.toasts()).toHaveLength(0);
    });

    it('will not turn a late retry into an entry for the new day when the midnight timer is delayed', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-10-02T23:59:59'));
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new Error('Add failed')));
        facade.addHydration(HYDRATION_AMOUNT_ML);
        const toast = TestBed.inject(FdUiToastService);
        const retry = requiredItem(toast.toasts(), 0);
        vi.setSystemTime(new Date('2026-10-03T00:01:00'));
        toast.triggerAction(retry.id);
        expect(hydrationService.addEntry).toHaveBeenCalledOnce();
        expect(facade.selectedDate()).toEqual(new Date('2026-10-03T00:00:00'));
    });
});

describe('Dashboard water snackbar lifetime', () => {
    it('dismisses on date change and rejects its stale action', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const id = requiredItem(toast.toasts(), 0).id;
        const previousDay = new Date(facade.selectedDate());
        previousDay.setDate(previousDay.getDate() - 1);
        facade.setSelectedDate(previousDay);
        TestBed.tick();
        expect(requiredItem(toast.toasts(), 0).leaving).toBe(true);
        toast.triggerAction(id);
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
    });

    it('does not show a late saved response after navigating to another day', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const pending = new Subject<HydrationEntry>();
        hydrationService.addEntry.mockReturnValueOnce(pending);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const previousDay = new Date(facade.selectedDate());
        previousDay.setDate(previousDay.getDate() - 1);
        facade.setSelectedDate(previousDay);
        TestBed.tick();
        pending.next(CREATED_WATER_ENTRY);
        pending.complete();
        expect(TestBed.inject(FdUiToastService).toasts()).toHaveLength(0);
    });

    it('dismisses the owned toast and unsubscribes its action when the dashboard is destroyed', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const id = requiredItem(toast.toasts(), 0).id;
        TestBed.resetTestingModule();
        expect(requiredItem(toast.toasts(), 0).leaving).toBe(true);
        toast.triggerAction(id);
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
    });
});

describe('Dashboard water history expansion', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('does not fetch history for an ordinary dashboard day, even when opening the panel', () => {
        const { facade, hydrationService, snapshot } = setupFacade();
        snapshot.hydrationHistory = { entries: [CREATED_WATER_ENTRY], hasMore: false };
        facade.initialize();
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(hydrationService.getEntriesUtc).not.toHaveBeenCalled();
    });

    it('loads extra portions only on opening and filters adjacent UTC days to the profile day', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { facade, hydrationService, dashboardService, snapshot } = setupFacade(() => ({ timeZoneId: 'Asia/Dubai' }));
        const newest = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant('2026-03-15T10:00:00Z') };
        const older = { ...newest, id: entityId<'hydration-entry'>('start'), timestampUtc: utcInstant('2026-03-14T20:00:00Z') };
        const previous = { ...older, id: entityId<'hydration-entry'>('yesterday'), timestampUtc: utcInstant('2026-03-14T19:59:59Z') };
        const tomorrow = { ...older, id: entityId<'hydration-entry'>('tomorrow'), timestampUtc: utcInstant('2026-03-15T20:00:00Z') };
        snapshot.hydrationHistory = { entries: [newest], hasMore: true };
        hydrationService.getEntriesUtc.mockReturnValueOnce(of([previous, older])).mockReturnValueOnce(of([newest, tomorrow]));
        facade.initialize();
        TestBed.tick();
        expect(hydrationService.getEntriesUtc).not.toHaveBeenCalled();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(hydrationService.getEntriesUtc.mock.calls).toEqual([['2026-03-14'], ['2026-03-15']]);
        expect(facade.hydrationHistory()).toEqual({ entries: [newest, older], hasMore: false });
        facade.changeHydrationEntry({ type: 'close' });
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(hydrationService.getEntriesUtc).toHaveBeenCalledTimes(2);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.changeHydrationEntry({ type: 'delete', id: older.id });
        TestBed.tick();
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(older.id);
        expect(facade.hydration()?.totalMl).toBe(newest.amountMl);
    });
});

describe('Dashboard water history refresh', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('keeps the oldest removed row at its offset while refreshing a truncated history', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { facade, hydrationService, dashboardService, snapshot } = setupFacade(() => ({ timeZoneId: 'UTC' }));
        const newest = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant('2026-03-15T10:00:00Z') };
        const middle = { ...newest, id: entityId<'hydration-entry'>('second'), timestampUtc: utcInstant('2026-03-15T09:00:00Z') };
        const oldest = { ...newest, id: entityId<'hydration-entry'>('last'), timestampUtc: utcInstant('2026-03-15T08:00:00Z') };
        const day = { dateUtc: calendarDate('2026-03-15'), goalMl: null };
        snapshot.hydration = { ...day, totalMl: newest.amountMl + middle.amountMl + oldest.amountMl };
        snapshot.hydrationHistory = { entries: [newest], hasMore: true };
        const earlier = new Subject<HydrationEntry[]>();
        hydrationService.getEntriesUtc.mockReturnValueOnce(of([oldest, middle, newest])).mockReturnValueOnce(earlier);
        facade.initialize();
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(facade.hydrationHistory()?.entries).toEqual([newest, middle, oldest]);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(
            of({ ...snapshot, hydration: { ...day, totalMl: newest.amountMl + middle.amountMl } }),
        );
        facade.changeHydrationEntry({ type: 'delete', id: oldest.id });
        TestBed.tick();
        expect(earlier.observed).toBe(true);
        const removed = { ...oldest, removed: true };
        expect(facade.hydrationHistory()?.entries).toEqual([newest, middle, removed]);
        earlier.next([middle, newest]);
        earlier.complete();
        TestBed.tick();
        expect(facade.hydrationHistory()?.entries).toEqual([newest, middle, removed]);
        expect(facade.hydration()?.totalMl).toBe(newest.amountMl + middle.amountMl);
    });

    it('does not claim a complete history when another tab deleted a recent portion', () => {
        const { facade, hydrationService, snapshot } = setupFacade(() => ({ timeZoneId: 'UTC' }));
        const newest = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant('2026-03-15T10:00:00Z') };
        const oldest = { ...newest, id: entityId<'hydration-entry'>('older'), timestampUtc: utcInstant('2026-03-15T09:00:00Z') };
        const errorToast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        snapshot.hydrationHistory = { entries: [newest], hasMore: true };
        hydrationService.getEntriesUtc.mockReturnValueOnce(of([oldest]));
        facade.initialize(new Date('2026-03-15T00:00:00'));
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(facade.hydrationHistory()).toEqual(snapshot.hydrationHistory);
        expect(errorToast).toHaveBeenCalledWith('HYDRATION_CARD.HISTORY_LOAD_ERROR');
    });

    it('keeps the recent rows on a load error and cancels the retry on close', () => {
        const { facade, hydrationService, snapshot } = setupFacade(() => ({ timeZoneId: 'UTC' }));
        const earlier = new Subject<HydrationEntry[]>();
        const errorToast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const newest = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant('2026-03-15T10:00:00Z') };
        snapshot.hydrationHistory = { entries: [newest], hasMore: true };
        hydrationService.getEntriesUtc.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(earlier);
        facade.initialize(new Date('2026-03-15T00:00:00'));
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(facade.hydrationHistory()).toEqual(snapshot.hydrationHistory);
        expect(errorToast).toHaveBeenCalledWith('HYDRATION_CARD.HISTORY_LOAD_ERROR');
        facade.changeHydrationEntry({ type: 'close' });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(earlier.observed).toBe(true);
        facade.changeHydrationEntry({ type: 'close' });
        TestBed.tick();
        expect(earlier.observed).toBe(false);
        expect(facade.isHydrationLoading()).toBe(false);
    });
});

describe('Dashboard water history deletion', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('deletes immediately, blocks overlapping writes and uses the refreshed total', () => {
        const { facade, hydrationService, dashboardService, first, second, snapshot } = setupWaterHistory();
        const write = new Subject<void>();
        const refresh = new Subject<DashboardSnapshot>();
        hydrationService.deleteEntry.mockReturnValueOnce(write);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        facade.changeHydrationEntry({ type: 'delete', id: entityId<'hydration-entry'>('missing') });
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        expect(facade.hydration()?.totalMl).toBe(second.amountMl);
        expect(facade.hydrationHistory()?.entries).toEqual([{ ...first, removed: true }, second]);
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        facade.addHydration(HYDRATION_AMOUNT_ML);
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(first.id);
        expect(hydrationService.addEntry).not.toHaveBeenCalled();
        expect(facade.isHydrationLoading()).toBe(true);
        write.next();
        write.complete();
        TestBed.tick();
        expect(facade.isHydrationLoading()).toBe(true);
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        expect(hydrationService.deleteEntry).toHaveBeenCalledOnce();
        refresh.next({
            ...snapshot,
            hydration: { dateUtc: calendarDate('2026-03-15'), goalMl: null, totalMl: UPDATED_HYDRATION_ML },
            hydrationHistory: { entries: [second], hasMore: false },
        });
        refresh.complete();
        expect(facade.isHydrationLoading()).toBe(false);
        expect(facade.hydration()?.totalMl).toBe(UPDATED_HYDRATION_ML);
        expect(facade.snapshot()?.hydrationHistory?.entries).toEqual([second]);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledOnce();
    });

    it('rolls back failed deletions and subtracts confirmed ones once even if refresh fails', () => {
        const { facade, hydrationService, dashboardService, first, second } = setupWaterHistory();
        const errorToast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        hydrationService.deleteEntry.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        expect(errorToast).toHaveBeenCalledExactlyOnceWith('HYDRATION_CARD.DELETE_ERROR');
        expect(facade.hydrationHistory()?.entries).toEqual([first, second]);
        expect(facade.hydration()?.totalMl).toBe(first.amountMl + second.amountMl);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('refresh failed')));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        expect(facade.snapshot()?.hydrationHistory).toEqual({ entries: [second], hasMore: true });
        expect(facade.hydration()?.totalMl).toBe(second.amountMl);
        expect(facade.isHydrationLoading()).toBe(false);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledOnce();
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        expect(hydrationService.deleteEntry).toHaveBeenCalledTimes(2);
    });
});

describe('Dashboard water history restoration', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('restores the original time and amount once, long after the add toast would have expired', () => {
        const { facade, hydrationService, dashboardService, first, second } = setupWaterHistory();
        const restore = new Subject<HydrationEntry>();
        const restored = { ...first, id: entityId<'hydration-entry'>('restored') };
        dashboardService.getSnapshotSilentlyStrict.mockReturnValue(throwError(() => new Error('offline')));
        hydrationService.addEntry.mockReturnValueOnce(restore);
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        vi.advanceTimersByTime(HYDRATION_UNDO_TOAST_DURATION_MS * 2);
        facade.changeHydrationEntry({ type: 'restore', id: second.id });
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(hydrationService.addEntry).toHaveBeenCalledExactlyOnceWith(first.amountMl, new Date(first.timestampUtc));
        expect(facade.hydrationHistory()?.entries).toContainEqual({ ...first, removed: true });
        restore.next(restored);
        restore.complete();
        TestBed.tick();
        expect(facade.hydrationHistory()?.entries).toContainEqual(restored);
        expect(facade.hydrationHistory()?.entries).toHaveLength(2);
        expect(facade.hydration()?.totalMl).toBe(first.amountMl + second.amountMl);
        expect(facade.lastHydrationUndo()).toBeNull();
    });

    it('keeps all removed rows until closing the panel, then rejects late restore events', () => {
        const { facade, hydrationService, dashboardService, first, second } = setupWaterHistory();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValue(throwError(() => new Error('offline')));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        TestBed.tick();
        vi.advanceTimersByTime(HYDRATION_UNDO_TOAST_DURATION_MS * 2);
        expect(facade.hydrationHistory()?.entries).toEqual([
            { ...first, removed: true },
            { ...second, removed: true },
        ]);
        facade.changeHydrationEntry({ type: 'close' });
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(hydrationService.addEntry).not.toHaveBeenCalled();
        expect(facade.hydrationHistory()?.entries).toEqual([]);
        expect(facade.hydration()?.totalMl).toBe(0);
    });

    it('reuses one restore request on an uncertain failure so a retry cannot duplicate a portion', () => {
        const { facade, hydrationService, dashboardService, first } = setupWaterHistory();
        const errorToast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        dashboardService.getSnapshotSilentlyStrict.mockReturnValue(throwError(() => new Error('offline')));
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(errorToast).toHaveBeenCalledWith('HYDRATION_CARD.RESTORE_ERROR');
        expect(facade.hydrationHistory()?.entries).toContainEqual({ ...first, removed: true });
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(hydrationService.addEntry).toHaveBeenCalledOnce();
        expect(errorToast).toHaveBeenCalledTimes(2);
    });
});

describe('Dashboard water history session', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('keeps the adjusted total but releases undo when closing during a deletion', () => {
        const { facade, hydrationService, dashboardService, first, second } = setupWaterHistory();
        const write = new Subject<void>();
        hydrationService.deleteEntry.mockReturnValueOnce(write);
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        facade.changeHydrationEntry({ type: 'close' });
        expect(facade.hydration()?.totalMl).toBe(second.amountMl);
        write.next();
        write.complete();
        TestBed.tick();
        expect(facade.hydrationHistory()?.entries).toEqual([second]);
        expect(facade.hydration()?.totalMl).toBe(second.amountMl);
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(hydrationService.addEntry).not.toHaveBeenCalled();
    });

    it('rejects wrong-day and stale submissions, including a delayed midnight rollover', () => {
        const { facade, hydrationService, first } = setupWaterHistory();
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        facade.setSelectedDate();
        TestBed.tick();
        vi.setSystemTime(new Date('2026-03-16T12:00:00'));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
    });
});

describe('Dashboard water history and quick-add undo', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('removes an already absent serving without reviving a quick-add toast', () => {
        const { facade, hydrationService, first, second } = setupWaterHistory();
        hydrationService.addEntry.mockReturnValueOnce(of(first)).mockReturnValueOnce(of(second));
        facade.addHydration(first.amountMl);
        TestBed.tick();
        facade.addHydration(second.amountMl);
        TestBed.tick();
        const toast = TestBed.inject(FdUiToastService);
        const old = requiredItem(
            toast.toasts().filter(item => !item.leaving),
            0,
        );
        hydrationService.deleteEntry.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })));
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        TestBed.tick();
        expect(toast.toasts().some(item => item.message === 'HYDRATION_CARD.DELETE_ERROR')).toBe(false);
        expect(facade.lastHydrationUndo()).toEqual(first);
        toast.triggerAction(old.id);
        expect(hydrationService.deleteEntry).toHaveBeenCalledExactlyOnceWith(second.id);
        expect(toast.toasts().filter(item => !item.leaving)).toHaveLength(0);
    });

    it('keeps an unrelated serving without reopening an expired undo action', () => {
        const { facade, hydrationService, first, second } = setupWaterHistory();
        hydrationService.addEntry.mockReturnValueOnce(of(first));
        facade.addHydration(first.amountMl);
        TestBed.tick();
        vi.advanceTimersByTime(HYDRATION_UNDO_TOAST_DURATION_MS + TOAST_ANIMATION_BUFFER_MS);
        facade.changeHydrationEntry({ type: 'delete', id: second.id });
        TestBed.tick();
        expect(TestBed.inject(FdUiToastService).toasts()).toHaveLength(0);
        expect(facade.lastHydrationUndo()).toEqual(first);
    });

    it('does not refresh another day or offer a late undo there', () => {
        const { facade, dashboardService, hydrationService, first } = setupWaterHistory();
        const pending = new Subject<void>();
        hydrationService.deleteEntry.mockReturnValueOnce(pending);
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        TestBed.tick();
        pending.next();
        pending.complete();
        TestBed.tick();
        expect(dashboardService.getSnapshotSilentlyStrict).not.toHaveBeenCalled();
        expect(TestBed.inject(FdUiToastService).toasts()).toHaveLength(0);
        expect(facade.isHydrationLoading()).toBe(false);
    });
});

describe('Dashboard water writes across history sessions', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('keeps a missing daily total unknown and suppresses a late delete error on another day', () => {
        const { facade, hydrationService, dashboardService, snapshot, first } = setupWaterHistory();
        const pending = new Subject<void>();
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        dashboardService.getSnapshot.mockReturnValueOnce(of({ ...snapshot, hydration: null }));
        facade.reload();
        TestBed.tick();
        hydrationService.deleteEntry.mockReturnValueOnce(pending);
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        expect(pending.observed).toBe(true);
        expect(facade.hydration()).toBeNull();
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        TestBed.tick();
        pending.error(new Error('offline'));
        expect(toast).not.toHaveBeenCalled();
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it.each(['success', 'error'])('ignores a restore %s after selecting another day', response => {
        const { facade, hydrationService, dashboardService, first } = setupWaterHistory();
        const pending = new Subject<HydrationEntry>();
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(throwError(() => new Error('offline')));
        hydrationService.addEntry.mockReturnValueOnce(pending);
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(pending.observed).toBe(true);
        const selected = createSnapshot();
        dashboardService.getSnapshot.mockReturnValueOnce(of(selected));
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        TestBed.tick();
        if (response === 'success') {
            pending.next({ ...first, id: entityId<'hydration-entry'>('restored') });
            pending.complete();
        } else {
            pending.error(new Error('offline'));
        }
        TestBed.tick();
        expect(facade.snapshot()).toBe(selected);
        expect(dashboardService.getSnapshotSilentlyStrict).toHaveBeenCalledOnce();
        expect(toast).not.toHaveBeenCalled();
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it('starts a fresh restore request after a definitive rejection', () => {
        const { facade, hydrationService, dashboardService, first } = setupWaterHistory();
        const rejected = new HttpErrorResponse({ status: HttpStatusCode.BadRequest });
        dashboardService.getSnapshotSilentlyStrict.mockReturnValue(throwError(() => new Error('offline')));
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => rejected)).mockReturnValueOnce(of(first));
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        expect(facade.hydrationHistory()?.entries).toContainEqual({ ...first, removed: true });
        facade.changeHydrationEntry({ type: 'restore', id: first.id });
        TestBed.tick();
        expect(hydrationService.addEntry).toHaveBeenCalledTimes(2);
        expect(facade.hydrationHistory()?.entries).toContainEqual(first);
    });
});

describe('Dashboard hydration reads overlapping a replacement snapshot', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('keeps the new snapshot when an open history request completes later', () => {
        const { facade, hydrationService, dashboardService, snapshot, first, second } = setupWaterHistory();
        const pending = new Subject<HydrationEntry[]>();
        hydrationService.getEntriesUtc.mockReturnValue(pending);
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        expect(pending.observed).toBe(true);
        const replacement = { ...snapshot, hydrationHistory: { entries: [second], hasMore: false } };
        dashboardService.getSnapshot.mockReturnValueOnce(of(replacement));
        facade.reload();
        TestBed.tick();
        pending.next([first, second]);
        pending.complete();
        TestBed.tick();
        expect(facade.snapshot()).toBe(replacement);
        expect(facade.hydrationHistory()?.entries).toEqual([second]);
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it('does not publish a stale hydration refresh or an error after closing history and reloading', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
        const { facade, hydrationService, dashboardService, snapshot, layout } = setupFacade(() => ({ timeZoneId: 'UTC' }));
        const pending = new Subject<HydrationEntry[]>();
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const truncated = { ...snapshot, hydrationHistory: { entries: [CREATED_WATER_ENTRY], hasMore: true } };
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(of(truncated));
        hydrationService.getEntriesUtc.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        facade.changeHydrationEntry({ type: 'open' });
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(pending.observed).toBe(true);

        facade.changeHydrationEntry({ type: 'close' });
        const fresh = createSnapshot(UPDATED_SNAPSHOT_CALORIES);
        dashboardService.getSnapshot.mockReturnValueOnce(of(fresh));
        facade.reload();
        TestBed.tick();
        layout.initializeLayout.mockClear();
        pending.error(new Error('offline'));
        TestBed.tick();
        expect(toast).not.toHaveBeenCalled();
        expect(layout.initializeLayout).not.toHaveBeenCalled();
        expect(facade.snapshot()).toBe(fresh);
        expect(facade.isHydrationLoading()).toBe(false);
    });
});

function setupWaterHistory(): ReturnType<typeof setupFacade> & { first: HydrationEntry; second: HydrationEntry } {
    vi.useFakeTimers();
    const now = new Date('2026-03-15T12:00:00');
    vi.setSystemTime(now);
    const setup = setupFacade();
    const first = { ...CREATED_WATER_ENTRY, timestampUtc: utcInstant(now.toISOString()) };
    const second = { ...first, id: entityId<'hydration-entry'>('other-portion') };
    setup.snapshot.hydrationHistory = { entries: [first, second], hasMore: true };
    setup.facade.initialize();
    TestBed.tick();
    return { ...setup, first, second };
}

describe('Dashboard water undo', () => {
    it('removes only the last created entry and offers the previous one next', () => {
        const { facade, hydrationService } = setupFacade();
        const second = { ...CREATED_WATER_ENTRY, id: entityId<'hydration-entry'>('water-second'), amountMl: SECOND_HYDRATION_AMOUNT_ML };
        hydrationService.addEntry.mockReturnValueOnce(of(CREATED_WATER_ENTRY)).mockReturnValueOnce(of(second));
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        facade.addHydration(SECOND_HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(facade.lastHydrationUndo()).toEqual(second);
        facade.undoHydration();
        TestBed.tick();
        expect(hydrationService.deleteEntry).toHaveBeenLastCalledWith(second.id);
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
        facade.undoHydration();
        TestBed.tick();
        expect(hydrationService.deleteEntry).toHaveBeenLastCalledWith(CREATED_WATER_ENTRY.id);
        expect(facade.lastHydrationUndo()).toBeNull();
    });

    it('prevents double undo and retains the entry for retry after a failed request', () => {
        const { facade, hydrationService } = setupFacade();
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const pending = new Subject<void>();
        hydrationService.deleteEntry.mockReturnValueOnce(pending);
        facade.undoHydration();
        TestBed.tick();
        facade.undoHydration();
        TestBed.tick();
        expect(hydrationService.deleteEntry).toHaveBeenCalledOnce();
        pending.error(new Error('Connection lost'));
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
        expect(facade.isHydrationLoading()).toBe(false);
        facade.undoHydration();
        TestBed.tick();
        expect(hydrationService.deleteEntry).toHaveBeenCalledTimes(2);
        expect(facade.lastHydrationUndo()).toBeNull();
    });

    it('keeps undo scoped to the selected day when navigating the dashboard', () => {
        const { facade } = setupFacade();
        facade.initialize();
        TestBed.tick();
        const addedDay = new Date(facade.selectedDate());
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        const anotherDay = new Date(addedDay);
        anotherDay.setDate(anotherDay.getDate() - 1);
        facade.setSelectedDate(anotherDay);
        TestBed.tick();
        expect(facade.lastHydrationUndo()).toBeNull();
        facade.setSelectedDate(addedDay);
        TestBed.tick();
        expect(facade.lastHydrationUndo()).toEqual(CREATED_WATER_ENTRY);
    });
});

function setupFacade(user: () => { timeZoneId: string } | null = () => null): {
    facade: DashboardFacade;
    dashboardService: {
        getSnapshot: ReturnType<typeof vi.fn>;
        getSnapshotSilentlyStrict: ReturnType<typeof vi.fn>;
    };
    goalsService: { updateGoals: ReturnType<typeof vi.fn> };
    hydrationService: {
        addEntry: ReturnType<typeof vi.fn>;
        deleteEntry: ReturnType<typeof vi.fn>;
        getEntriesUtc: ReturnType<typeof vi.fn>;
    };
    layout: { initializeLayout: ReturnType<typeof vi.fn> };
    snapshot: DashboardSnapshot;
    translateService: {
        getCurrentLang: ReturnType<typeof vi.fn>;
        getFallbackLang: ReturnType<typeof vi.fn>;
        onLangChange: Subject<unknown>;
    };
} {
    const snapshot = createSnapshot();
    const dashboardService = {
        getSnapshot: vi.fn(() => of(snapshot)),
        getSnapshotSilentlyStrict: vi.fn(() => of(snapshot)),
    };
    const goalsService = { updateGoals: vi.fn(() => of(void 0)) };
    const hydrationService = {
        addEntry: vi.fn(() => of(CREATED_WATER_ENTRY)),
        deleteEntry: vi.fn(() => of(void 0)),
        getEntriesUtc: vi.fn(() => of([])),
    };
    const layout = { initializeLayout: vi.fn() };
    const translateService = {
        getCurrentLang: vi.fn(() => 'en'),
        getFallbackLang: vi.fn(() => 'en'),
        onLangChange: new Subject<unknown>(),
        instant: (key: string): string => key,
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: HYDRATION_ACTIONS, useExisting: HydrationService },
            { provide: CALORIE_GOAL_ACTIONS, useExisting: GoalsService },
            { provide: MEAL_ACTIONS, useExisting: MealService },
            { provide: FAVORITE_MEAL_ACTIONS, useExisting: FavoriteMealService },
            DashboardFacade,
            DashboardLocalDayFacade,
            { provide: UserFacade, useValue: { user } },
            { provide: NavigationService, useValue: { navigateToMealEditAsync: vi.fn() } },
            NutritionDataInvalidationService,
            { provide: MealService, useValue: { getById: vi.fn(), deleteById: vi.fn() } },
            { provide: FavoriteMealService, useValue: { add: vi.fn(), remove: vi.fn(), getLookupPage: vi.fn() } },
            FdUiToastService,
            { provide: DashboardService, useValue: dashboardService },
            { provide: GoalsService, useValue: goalsService },
            { provide: HydrationService, useValue: hydrationService },
            { provide: DashboardLayoutService, useValue: layout },
            { provide: TranslateService, useValue: translateService },
            { provide: FdUiDialogService, useValue: { open: vi.fn() } },
        ],
    });

    vi.spyOn(TestBed.inject(FdUiToastService), 'error');
    vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation');
    return {
        facade: TestBed.inject(DashboardFacade),
        dashboardService,
        goalsService,
        hydrationService,
        layout,
        snapshot,
        translateService,
    };
}

function createSnapshot(totalCalories = DEFAULT_SNAPSHOT_CALORIES): DashboardSnapshot {
    return {
        date: '2026-03-15',
        dateTo: '2026-03-15',
        dailyGoal: 2100,
        weeklyCalorieGoal: 14700,
        statistics: {
            totalCalories,
            averageProteins: 90,
            averageFats: 45,
            averageCarbs: 140,
            averageFiber: 20,
        },
        meals: { items: [], total: 0 },
        hydration: { dateUtc: calendarDate('2026-03-15T00:00:00.000Z'), totalMl: 500, goalMl: 2000 },
        weeklyCalories: [],
        weight: { latest: null, previous: null, desiredWeightKg: null },
        waist: { latest: null, previous: null, desiredWaistCm: null },
        weightTrend: [],
        waistTrend: [],
        advice: null,
        dashboardLayout: { web: ['summary'], mobile: ['summary'] },
    };
}

describe('Dashboard water refresh cancellation', () => {
    it.each(['success', 'error'] as const)('releases water controls after an obsolete refresh %s', outcome => {
        const { facade, dashboardService, snapshot } = setupFacade();
        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        facade.setSelectedDate(new Date(TEST_YEAR, 2, OTHER_DAY));
        TestBed.tick();
        expect(facade.isHydrationLoading()).toBe(true);
        if (outcome === 'success') {
            refresh.next(createSnapshot(UPDATED_SNAPSHOT_CALORIES));
            refresh.complete();
        } else {
            refresh.error(new Error('late failure'));
        }
        expect(facade.snapshot()).toEqual(snapshot);
        expect(facade.loadError()).toBeNull();
        expect(facade.isHydrationLoading()).toBe(false);
    });

    it('cancels the refresh as well as the write when the page is destroyed', () => {
        const { facade, dashboardService } = setupFacade();
        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        facade.initialize();
        TestBed.tick();
        facade.addHydration(HYDRATION_AMOUNT_ML);
        TestBed.tick();
        expect(facade.isHydrationLoading()).toBe(true);
        TestBed.resetTestingModule();
        expect(refresh.observed).toBe(false);
        expect(facade.isHydrationLoading()).toBe(false);
    });
});

describe('Dashboard TDEE goal idempotency', () => {
    it('shares a pending update between asynchronous callers', async () => {
        const { facade, goalsService } = setupFacade();
        const request = new Subject<null>();
        goalsService.updateGoals.mockReturnValueOnce(request);
        const first = facade.applyTdeeGoalAsync(TDEE_TARGET);
        const second = facade.applyTdeeGoalAsync(TDEE_TARGET);
        expect(goalsService.updateGoals).toHaveBeenCalledOnce();
        request.next(null);
        request.complete();
        expect(await Promise.all([first, second])).toEqual([false, false]);
    });
    it('accepts the already saved calorie target without writing again', async () => {
        const { facade, snapshot, goalsService } = setupFacade();
        snapshot.tdeeInsight = {
            estimatedTdee: null,
            adaptiveTdee: null,
            bmr: null,
            suggestedCalorieTarget: null,
            currentCalorieTarget: TDEE_TARGET,
            weightTrendPerWeek: null,
            confidence: 'low',
            dataDaysUsed: 0,
            goalAdjustmentHint: null,
        };
        facade.initialize();
        TestBed.tick();
        expect(await facade.applyTdeeGoalAsync(TDEE_TARGET)).toBe(true);
        expect(goalsService.updateGoals).not.toHaveBeenCalled();
    });
});

describe('Dashboard hydration request lifecycle', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });
    it('ignores removal events before history is available', () => {
        const { facade, hydrationService } = setupFacade();
        facade.changeHydrationEntry({ type: 'delete', id: CREATED_WATER_ENTRY.id });
        expect(hydrationService.deleteEntry).not.toHaveBeenCalled();
    });
    it('reports a failure to construct a deletion request and releases the busy flag', () => {
        const { facade, hydrationService, first } = setupWaterHistory();
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        hydrationService.deleteEntry.mockImplementationOnce(() => {
            throw new Error('Cannot prepare request');
        });
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        expect(error).toHaveBeenCalledExactlyOnceWith('HYDRATION_CARD.DELETE_ERROR');
        expect(facade.isHydrationLoading()).toBe(false);
        expect(facade.snapshot()?.hydrationHistory?.entries).toContainEqual(first);
    });
    it('does not subtract deleted portions from the day selected during a slow refresh', () => {
        const { facade, first, dashboardService, snapshot } = setupWaterHistory();
        const refresh = new Subject<DashboardSnapshot>();
        dashboardService.getSnapshotSilentlyStrict.mockReturnValueOnce(refresh);
        facade.changeHydrationEntry({ type: 'delete', id: first.id });
        TestBed.tick();
        expect(refresh.observed).toBe(true);
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        TestBed.tick();
        refresh.next(snapshot);
        refresh.complete();
        TestBed.tick();
        expect(facade.snapshot()?.hydrationHistory).toEqual(snapshot.hydrationHistory);
        expect(facade.isHydrationLoading()).toBe(false);
    });
    it('does not show a late addition failure on a different day', () => {
        const { facade, hydrationService } = setupWaterHistory();
        const pending = new Subject<HydrationEntry>();
        hydrationService.addEntry.mockReturnValueOnce(pending);
        facade.addHydration(HYDRATION_AMOUNT_ML);
        facade.setSelectedDate(new Date('2026-03-14T12:00:00'));
        pending.error(new Error('offline'));
        TestBed.tick();
        expect(TestBed.inject(FdUiToastService).toasts()).toHaveLength(0);
    });
    it('does not retry an explicitly selected day after midnight', () => {
        vi.useFakeTimers();
        const day = new Date('2026-10-02T23:59:59');
        vi.setSystemTime(day);
        const { facade, hydrationService } = setupFacade();
        facade.initialize(day);
        TestBed.tick();
        hydrationService.addEntry.mockReturnValueOnce(throwError(() => new Error('Add failed')));
        facade.addHydration(HYDRATION_AMOUNT_ML);
        const toast = TestBed.inject(FdUiToastService);
        const retry = requiredItem(toast.toasts(), 0);
        vi.setSystemTime(new Date('2026-10-03T00:01:00'));
        toast.triggerAction(retry.id);
        expect(facade.isTodaySelected()).toBe(false);
        expect(hydrationService.addEntry).toHaveBeenCalledOnce();
    });
});
