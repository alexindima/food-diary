import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { defer, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { NavigationService } from '../../../../services/navigation.service';
import type { FavoriteMeal, Meal, MealOverview } from '../../../../shared/models/meal.data';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId, optionalEntityId } from '../../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealService } from '../../api/meal.service';
import { MealDetailActionResult } from '../../components/detail/meal-detail-lib/meal-detail.types';
import { MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, MEAL_LIST_PAGE_SIZE } from './meal-list.config';
import { MealListFacade } from './meal-list.facade';
import type { MealListStructuredFilters } from './meal-list-query';

const DEFAULT_CALORIES = 500;
const DEFAULT_PROTEINS = 30;
const DEFAULT_FATS = 20;
const DEFAULT_CARBS = 50;
const DEFAULT_FIBER = 5;
const DEFAULT_ITEM_COUNT = 2;
const DEFAULT_PAGE = 1;
const OUTSIDE_HISTORY_PAGE = 999;
const POPULATED_HISTORY_COUNT = 25;
const LAST_HISTORY_PAGE = 3;
const NEXT_PAGE = 2;
const TEST_YEAR = 2026;
const MAY_INDEX = 4;
const START_DAY = 5;
const END_DAY = 6;

let facade: MealListFacade;
let mealService: {
    queryOverview: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    deleteById: ReturnType<typeof vi.fn>;
};
let favoriteMealService: {
    restore: ReturnType<typeof vi.fn>;
    add: ReturnType<typeof vi.fn>;
    getPage: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
};
let toastService: { error: ReturnType<typeof vi.fn> };

function createMeal(overrides: Partial<Meal> = {}): Meal {
    return {
        id: entityId<'meal'>('meal-1'),
        date: utcInstant('2026-05-05T10:00:00Z'),
        mealType: 'breakfast',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: DEFAULT_CALORIES,
        totalProteins: DEFAULT_PROTEINS,
        totalFats: DEFAULT_FATS,
        totalCarbs: DEFAULT_CARBS,
        totalFiber: DEFAULT_FIBER,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        items: [],
        aiSessions: [],
        ...overrides,
    };
}

function createFavorite(overrides: Partial<FavoriteMeal> = {}): FavoriteMeal {
    return {
        id: entityId<'favorite-meal'>('favorite-1'),
        mealId: entityId<'meal'>('meal-1'),
        name: 'Breakfast',
        createdAtUtc: utcInstant('2026-05-05T10:00:00Z'),
        mealDate: utcInstant('2026-05-05T10:00:00Z'),
        mealType: 'breakfast',
        totalCalories: DEFAULT_CALORIES,
        totalProteins: DEFAULT_PROTEINS,
        totalFats: DEFAULT_FATS,
        totalCarbs: DEFAULT_CARBS,
        itemCount: DEFAULT_ITEM_COUNT,
        ...overrides,
    };
}

function createPageOf(meals: Meal[], page = DEFAULT_PAGE): PageOf<Meal> {
    return {
        data: meals,
        page,
        limit: MEAL_LIST_PAGE_SIZE,
        totalItems: meals.length,
        totalPages: page,
    };
}

function createOverview(meals: Meal[], favorites: FavoriteMeal[] | number = []): MealOverview {
    return {
        allMeals: createPageOf(meals, typeof favorites === 'number' ? favorites : DEFAULT_PAGE),
        favoriteItems: typeof favorites === 'number' ? [] : favorites,
        favoriteTotalCount: typeof favorites === 'number' ? 0 : favorites.length,
    };
}

function emptyMealFilters(overrides: Partial<MealListStructuredFilters> = {}): MealListStructuredFilters {
    return {
        dateRange: null,
        mealTypes: [],
        caloriesFrom: null,
        caloriesTo: null,
        hasImage: null,
        hasAiSession: null,
        ...overrides,
    };
}

describe('MealListFacade', () => {
    beforeEach(() => {
        mealService = {
            queryOverview: vi.fn().mockReturnValue(of(createOverview([]))),
            query: vi.fn().mockReturnValue(of(createPageOf([]))),
            getById: vi.fn().mockReturnValue(of(createMeal({ revision: 'seen' }))),
            deleteById: vi.fn().mockReturnValue(of(void 0)),
        };
        favoriteMealService = {
            add: vi.fn().mockReturnValue(of(createFavorite())),
            restore: vi.fn().mockReturnValue(of(createFavorite())),
            getPage: vi.fn().mockReturnValue(of({ totalItems: 0 })),
            remove: vi.fn().mockReturnValue(of(void 0)),
        };
        toastService = {
            error: vi.fn(),
        };

        TestBed.configureTestingModule({
            providers: [
                MealListFacade,
                { provide: MealService, useValue: mealService },
                { provide: FavoriteMealService, useValue: favoriteMealService },
                { provide: FdUiToastService, useValue: toastService },
                { provide: FdUiDialogService, useValue: { open: vi.fn() } },
                { provide: NavigationService, useValue: { navigateToMealEditAsync: vi.fn() } },
                {
                    provide: TranslateService,
                    useValue: {
                        instant: vi.fn((key: string) => key),
                    },
                },
            ],
        });

        facade = TestBed.inject(MealListFacade);
    });

    registerLoadTests();
    registerMutationTests();
    registerUndoTests();
    registerFavoriteMutationTests();
    registerFavoriteCountRaceTests();
    registerListFailureTests();
    registerListRecoveryTests();
    registerOverviewLoadingTests();
    registerListRaceTests();
    registerLateMutationTests();
    registerLateRepeatTests();
    registerFavoriteRepeatRaceTests();
    registerDetailActionTests();
    registerDetailFavoriteRefreshTests();
    registerDetachedDetailResultTests();
});

function registerLoadTests(): void {
    describe('loading', () => {
        it('keeps full-day totals separate from page meals and preserves the favorite count on pagination', () => {
            const summary = { date: '2026-05-05', totalCalories: 2500, mealCount: 8 };
            mealService.queryOverview.mockReturnValueOnce(
                of({ ...createOverview([createMeal()], [createFavorite()]), daySummaries: [summary] }),
            );
            facade.loadInitialOverview(emptyMealFilters()).subscribe();
            expect(facade.daySummaries()).toEqual([summary]);
            mealService.queryOverview.mockReturnValueOnce(of({ ...createOverview([createMeal()], NEXT_PAGE), daySummaries: [summary] }));
            facade.loadMeals(NEXT_PAGE, emptyMealFilters()).subscribe();
            expect(facade.daySummaries()).toEqual([summary]);
            expect(facade.favoriteTotalCount()).toBe(1);
            mealService.queryOverview.mockReturnValueOnce(throwError(() => new Error('offline')));
            facade.loadMeals(NEXT_PAGE, emptyMealFilters()).subscribe();
            expect(facade.daySummaries()).toEqual([]);
        });

        it('loads overview and selected date range using local day boundaries', () => {
            const meal = createMeal();
            const favorite = createFavorite();
            mealService.queryOverview.mockReturnValue(of(createOverview([meal], [favorite])));
            const start = new Date(TEST_YEAR, MAY_INDEX, START_DAY);
            const end = new Date(TEST_YEAR, MAY_INDEX, END_DAY);

            facade.loadInitialOverview(emptyMealFilters({ dateRange: { start, end } })).subscribe();

            expect(mealService.queryOverview).toHaveBeenCalledWith(
                1,
                MEAL_LIST_PAGE_SIZE,
                {
                    dateFrom: new Date(TEST_YEAR, MAY_INDEX, START_DAY, 0, 0, 0, 0).toISOString(),
                    dateTo: new Date(TEST_YEAR, MAY_INDEX, END_DAY + 1).toISOString(),
                    dateToExclusive: true,
                },
                { limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, include: true },
            );
            expect(facade.mealData.items()).toEqual([meal]);
            expect(facade.favoriteTotalCount()).toBe(1);
            expect(facade.errorKey()).toBeNull();
        });

        it('sets retry error state when list load fails', () => {
            mealService.queryOverview.mockReturnValue(throwError(() => new Error('load failed')));

            facade.loadMeals(1, emptyMealFilters()).subscribe();

            expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
            expect(facade.mealData.items()).toEqual([]);
            expect(facade.mealData.isLoading()).toBe(false);
        });

        it('shows a toast when favorites load fails', () => {
            favoriteMealService.getPage.mockReturnValue(throwError(() => new Error('favorites failed')));
            facade.favoriteTotalCount.set(NEXT_PAGE);

            facade.loadFavorites();

            expect(toastService.error).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
            expect(facade.favoriteTotalCount()).toBe(NEXT_PAGE);
        });
    });
}

function registerMutationTests(): void {
    describe('mutations', () => {
        it('loads and checks a full favorite before opening the common dialog with the chosen type and profile date', async () => {
            const meal = createMeal({ revision: 'seen', comment: 'Full source' });
            mealService.getById.mockReturnValue(of(meal));
            const target = { date: new Date('2026-05-05T00:00:00'), mealType: 'BREAKFAST' };
            const repeatedAt = utcInstant('2026-05-06T08:30:00.000Z');
            const dialogs = TestBed.inject(FdUiDialogService);
            const open = vi.spyOn(dialogs, 'open').mockReturnValue({
                afterClosed: () => of(new MealDetailActionResult(meal.id, 'Repeat', false, repeatedAt)),
            } as unknown as ReturnType<typeof dialogs.open>);
            const filters = emptyMealFilters({ timeZoneId: 'Pacific/Kiritimati' });
            const saved = facade.repeatMeal(createFavorite({ mealRevision: 'seen' }), target, filters, vi.fn());
            await expect(firstValueFrom(saved)).resolves.toBe(true);
            expect(mealService.getById).toHaveBeenCalledExactlyOnceWith(meal.id);
            expect(open).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
                preset: 'detail',
                size: 'md',
                data: { ...meal, displayZone: filters.timeZoneId, repeatDate: target.date, startInRepeat: true, repeatType: 'BREAKFAST' },
            });
            expect(facade.repeatedAt()).toBe(repeatedAt);
            expect(mealService.queryOverview).not.toHaveBeenCalled();
            expect(facade.version()).toBe(0);
        });

        it('allows retrying a favorite when loading the full source failed', async () => {
            mealService.getById.mockReturnValue(of(null));
            const repeat = facade.repeatMeal(
                createFavorite({ mealRevision: 'seen' }),
                { date: new Date(), mealType: 'BREAKFAST' },
                emptyMealFilters(),
                vi.fn(),
            );
            await expect(firstValueFrom(repeat)).resolves.toBe(false);
            expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
            expect(mealService.queryOverview).not.toHaveBeenCalled();
        });

        it('deletes meal and reloads the current page', () => {
            facade.restorePage(NEXT_PAGE);
            let result = false;

            facade.deleteMeal(entityId<'meal'>('meal-1'), emptyMealFilters()).subscribe(value => {
                result = value;
            });

            expect(result).toBe(true);
            expect(TestBed.inject(NutritionDataInvalidationService).dashboardVersion()).toBe(1);
            expect(mealService.deleteById).toHaveBeenCalledWith('meal-1', undefined);
            expect(mealService.queryOverview).toHaveBeenCalledWith(
                NEXT_PAGE,
                MEAL_LIST_PAGE_SIZE,
                { dateFrom: undefined, dateTo: undefined },
                { limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, include: false },
            );
        });

        it('removes favorite and syncs meal card state', () => {
            const favorite = createFavorite();
            const meal = createMeal({ id: favorite.mealId, isFavorite: true, favoriteMealId: favorite.id });
            facade.mealData.setData(createPageOf([meal]));
            facade.favoriteTotalCount.set(1);

            const removed = vi.fn();
            facade.removeFavoriteRequest(favorite).subscribe(removed);
            expect(removed).toHaveBeenCalledExactlyOnceWith(true);

            expect(favoriteMealService.remove).toHaveBeenCalledWith(favorite.id);
            expect(facade.favoriteTotalCount()).toBe(0);
            expect(facade.mealData.items()[0]).toMatchObject({ isFavorite: false, favoriteMealId: null });
        });
    });
}

function registerUndoTests(): void {
    describe('restoring favorites', () => {
        it('preserves the saved name and refreshes the count and meal favorite identifier', () => {
            const favorite = createFavorite({ name: 'My saved lunch' });
            const restored = favorite;
            facade.mealData.setData(createPageOf([createMeal({ id: favorite.mealId, isFavorite: false })]));
            favoriteMealService.restore.mockReturnValue(of(restored));
            favoriteMealService.getPage.mockReturnValue(of({ totalItems: NEXT_PAGE }));
            let result: boolean | undefined;
            facade.restoreFavoriteRequest(favorite).subscribe(value => {
                result = value;
            });
            expect(result).toBe(true);
            expect(favoriteMealService.restore).toHaveBeenCalledWith(favorite.id);
            expect(facade.favoriteTotalCount()).toBe(NEXT_PAGE);
            expect(facade.mealData.items()[0]).toMatchObject({ isFavorite: true, favoriteMealId: restored.id });
        });
        it('does not invent a name for unnamed favorites', () => {
            const favorite = createFavorite({ name: null });
            facade.restoreFavoriteRequest(favorite).subscribe();
            expect(favoriteMealService.restore).toHaveBeenCalledWith(favorite.id);
        });
        it('keeps diary state unchanged when restoration fails', () => {
            const favorite = createFavorite();
            const meal = createMeal({ isFavorite: false });
            facade.mealData.setData(createPageOf([meal]));
            facade.favoriteTotalCount.set(NEXT_PAGE);
            favoriteMealService.restore.mockReturnValue(throwError(() => new Error('offline')));
            let result: boolean | undefined;
            facade.restoreFavoriteRequest(favorite).subscribe(value => {
                result = value;
            });
            expect(result).toBe(false);
            expect(facade.mealData.items()).toEqual([meal]);
            expect(facade.favoriteTotalCount()).toBe(NEXT_PAGE);
            expect(favoriteMealService.getPage).not.toHaveBeenCalled();
        });
    });
}

function registerFavoriteMutationTests(): void {
    it('removes a known favorite and preserves other meal cards', () => {
        const meal = createMeal({ isFavorite: true, favoriteMealId: entityId<'favorite-meal'>('favorite-1') });
        const other = createMeal({ id: entityId<'meal'>('other') });
        facade.mealData.setData(createPageOf([meal, other]));
        facade.toggleMealFavorite(meal);
        expect(favoriteMealService.remove).toHaveBeenCalledExactlyOnceWith('favorite-1');
        expect(facade.mealData.items()).toEqual([{ ...meal, isFavorite: false, favoriteMealId: null }, other]);
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
    it.each([null, undefined, ''])('rejects removing a favorite with missing id %s', favoriteMealId => {
        facade.toggleMealFavorite(createMeal({ isFavorite: true, favoriteMealId: optionalEntityId<'favorite-meal'>(favoriteMealId) }));
        expect(favoriteMealService.remove).not.toHaveBeenCalled();
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(toastService.error).toHaveBeenCalled();
    });
    it.each([true, false])('preserves state and unlocks after favorite failure (was favorite %s)', isFavorite => {
        const meal = createMeal({ isFavorite, favoriteMealId: entityId<'favorite-meal'>('favorite-1') });
        facade.mealData.setData(createPageOf([meal]));
        favoriteMealService.remove.mockReturnValue(throwError(() => new Error('offline')));
        favoriteMealService.add.mockReturnValue(throwError(() => new Error('offline')));
        facade.toggleMealFavorite(meal);
        expect(facade.mealData.items()).toEqual([meal]);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(toastService.error).toHaveBeenCalled();
    });
    it('blocks duplicate toggles and releases the pending subscription on destruction', () => {
        const request = new Subject<FavoriteMeal>();
        favoriteMealService.add.mockReturnValue(request);
        facade.toggleMealFavorite(createMeal());
        facade.toggleMealFavorite(createMeal());
        expect(favoriteMealService.add).toHaveBeenCalledTimes(1);
        expect(facade.favoriteLoadingIds().has('meal-1')).toBe(true);
        TestBed.resetTestingModule();
        expect(request.observed).toBe(false);
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
}

function registerFavoriteCountRaceTests(): void {
    it('keeps the latest favorite count when reads for two different toggles finish in reverse order', () => {
        const firstCount = new Subject<Pick<PageOf<FavoriteMeal>, 'totalItems'>>();
        const secondCount = new Subject<Pick<PageOf<FavoriteMeal>, 'totalItems'>>();
        favoriteMealService.getPage.mockReturnValueOnce(firstCount).mockReturnValueOnce(secondCount);

        const breakfast = createMeal();
        const lunch = createMeal({ id: entityId<'meal'>('meal-2') });
        facade.toggleMealFavorite(breakfast);
        facade.toggleMealFavorite(lunch);

        secondCount.next({ totalItems: 2 });
        secondCount.complete();
        firstCount.next({ totalItems: 1 });
        firstCount.complete();

        expect(favoriteMealService.getPage).toHaveBeenCalledTimes(2);
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('uses a newer overview count even when an earlier count request finishes later', () => {
        const pendingCount = new Subject<Pick<PageOf<FavoriteMeal>, 'totalItems'>>();
        favoriteMealService.getPage.mockReturnValueOnce(pendingCount);
        facade.loadFavorites();

        mealService.queryOverview.mockReturnValueOnce(of({ ...createOverview([]), favoriteTotalCount: 2 }));
        facade.loadInitialOverview(emptyMealFilters()).subscribe();
        pendingCount.next({ totalItems: 1 });
        pendingCount.complete();

        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('keeps the refreshed count when an earlier overview finishes with a stale count', () => {
        const overview = new Subject<MealOverview>();
        mealService.queryOverview.mockReturnValueOnce(overview);
        facade.loadInitialOverview(emptyMealFilters()).subscribe();

        favoriteMealService.getPage.mockReturnValueOnce(of({ totalItems: 2 }));
        facade.toggleMealFavorite(createMeal());
        const loaded = createMeal({ id: entityId<'meal'>('meal-2') });
        overview.next({ ...createOverview([loaded]), favoriteTotalCount: 1 });
        overview.complete();

        expect(facade.mealData.items()).toEqual([loaded]);
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('decrements immediately when the picker removes a favorite and reconciles the pending count', () => {
        const pendingCount = new Subject<Pick<PageOf<FavoriteMeal>, 'totalItems'>>();
        const refreshedCount = new Subject<Pick<PageOf<FavoriteMeal>, 'totalItems'>>();
        favoriteMealService.getPage.mockReturnValueOnce(pendingCount).mockReturnValueOnce(refreshedCount);
        facade.favoriteTotalCount.set(1);
        facade.toggleMealFavorite(createMeal());

        facade.removeFavoriteRequest(createFavorite({ mealId: entityId<'meal'>('meal-2') })).subscribe();
        expect(facade.favoriteTotalCount()).toBe(0);
        pendingCount.next({ totalItems: 2 });
        pendingCount.complete();
        expect(facade.favoriteTotalCount()).toBe(0);

        refreshedCount.next({ totalItems: 1 });
        refreshedCount.complete();
        expect(facade.favoriteTotalCount()).toBe(1);
    });
}

function registerListFailureTests(): void {
    it.each([HttpStatusCode.NotFound, HttpStatusCode.Conflict])('refreshes a stale delete on %s without retrying', async status => {
        mealService.deleteById.mockReturnValue(throwError(() => new HttpErrorResponse({ status })));
        mealService.queryOverview.mockReturnValue(of(createOverview([createMeal({ revision: 'current' })])));
        const filters = emptyMealFilters({ search: 'rice' });
        await expect(firstValueFrom(facade.deleteMeal(entityId<'meal'>('meal-1'), filters, false, 'old'))).resolves.toBe(false);
        expect(mealService.deleteById).toHaveBeenCalledOnce();
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(facade.mealData.items()[0]?.revision).toBe('current');
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('MEAL_LIST.ENTRY_CHANGED');
    });

    it.each([null, 'seen'])('reloads a favorite with a missing or stale version (%s) without adding a different meal', mealRevision => {
        const refresh = vi.fn();
        const added = vi.fn();
        mealService.getById.mockReturnValue(of(createMeal({ revision: 'modified' })));
        facade
            .repeatMeal(createFavorite({ mealRevision }), { date: new Date(), mealType: 'DINNER' }, emptyMealFilters(), refresh)
            .subscribe(added);
        expect(added).not.toHaveBeenCalled();
        expect(mealService.getById).toHaveBeenCalledTimes(mealRevision === null ? 0 : 1);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
        expect(refresh).toHaveBeenCalledOnce();
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('MEAL_LIST.ENTRY_CHANGED');
    });

    it('keeps the favorites picker and search intact when the repeat is cancelled', async () => {
        const refresh = vi.fn();
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({ afterClosed: () => of(undefined) } as unknown as ReturnType<typeof dialogs.open>);
        const cancelled = facade.repeatMeal(
            createFavorite({ mealRevision: 'seen' }),
            { date: new Date(), mealType: 'DINNER' },
            emptyMealFilters(),
            refresh,
        );
        await expect(firstValueFrom(cancelled, { defaultValue: undefined })).resolves.toBeUndefined();
        expect(refresh).not.toHaveBeenCalled();
        expect(toastService.error).not.toHaveBeenCalled();
        expect(facade.repeatedAt()).toBeNull();
    });
}

function registerListRecoveryTests(): void {
    it('clears obsolete data on initial failure and recovers on retry', () => {
        facade.favoriteTotalCount.set(1);
        facade.daySummaries.set([{ date: '2026-05-05', totalCalories: 1, mealCount: 1 }]);
        mealService.queryOverview.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.loadInitialOverview(emptyMealFilters()).subscribe();
        expect(facade.favoriteTotalCount()).toBe(0);
        expect(facade.daySummaries()).toEqual([]);
        expect(facade.errorKey()).not.toBeNull();
        facade.loadInitialOverview(emptyMealFilters()).subscribe();
        expect(facade.errorKey()).toBeNull();
    });
    it('preserves favorite count and cards when removal fails', async () => {
        facade.favoriteTotalCount.set(1);
        const favorite = createFavorite();
        const meal = createMeal({ id: favorite.mealId, isFavorite: true, favoriteMealId: favorite.id });
        facade.mealData.setData(createPageOf([meal]));
        favoriteMealService.remove.mockReturnValue(throwError(() => new Error('offline')));
        await expect(firstValueFrom(facade.removeFavoriteRequest(favorite))).resolves.toBe(false);
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(facade.mealData.items()).toEqual([meal]);
    });
    it('does not invalidate nutrition or reload after failed deletion', async () => {
        const invalidation = vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation');
        mealService.deleteById.mockReturnValue(throwError(() => new Error('offline')));
        await expect(firstValueFrom(facade.deleteMeal(entityId<'meal'>('meal-1'), emptyMealFilters()))).resolves.toBe(false);
        expect(invalidation).not.toHaveBeenCalled();
        expect(mealService.queryOverview).not.toHaveBeenCalled();
    });
    it('preserves zero and false structured filter values', () => {
        facade
            .loadMeals(1, emptyMealFilters({ caloriesFrom: 0, caloriesTo: 0, hasImage: false, hasAiSession: false, mealTypes: ['Dinner'] }))
            .subscribe();
        expect(mealService.queryOverview).toHaveBeenCalledWith(
            1,
            MEAL_LIST_PAGE_SIZE,
            expect.objectContaining({ caloriesFrom: 0, caloriesTo: 0, hasImage: false, hasAiSession: false, mealTypes: 'Dinner' }),
            expect.anything(),
        );
    });
}

function registerListRaceTests(): void {
    it.each([true, false])('restores an out-of-range page with initial overview=%s', includeFavorites => {
        const lastMeal = createMeal({ id: entityId<'meal'>('last-page-meal') });
        const outside = createOverview([]);
        outside.allMeals = {
            data: [],
            page: OUTSIDE_HISTORY_PAGE,
            limit: MEAL_LIST_PAGE_SIZE,
            totalItems: POPULATED_HISTORY_COUNT,
            totalPages: LAST_HISTORY_PAGE,
        };
        const last = createOverview([lastMeal]);
        last.allMeals = {
            data: [lastMeal],
            page: LAST_HISTORY_PAGE,
            limit: MEAL_LIST_PAGE_SIZE,
            totalItems: POPULATED_HISTORY_COUNT,
            totalPages: LAST_HISTORY_PAGE,
        };
        mealService.queryOverview.mockReturnValueOnce(of(outside)).mockReturnValueOnce(of(last));
        const filters = emptyMealFilters({ hasImage: false });
        const request = includeFavorites
            ? facade.loadInitialOverview(filters, OUTSIDE_HISTORY_PAGE)
            : facade.loadMeals(OUTSIDE_HISTORY_PAGE, filters);
        request.subscribe();

        expect(facade.mealData.items()).toEqual([lastMeal]);
        expect(facade.currentPageIndex()).toBe(2);
        expect(facade.mealData.totalItems).toBe(POPULATED_HISTORY_COUNT);
        expect(mealService.queryOverview).toHaveBeenLastCalledWith(
            LAST_HISTORY_PAGE,
            MEAL_LIST_PAGE_SIZE,
            { hasImage: false },
            {
                limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT,
                include: includeFavorites,
            },
        );
    });

    it('keeps the last successful page when a refresh is cancelled', () => {
        const meal = createMeal();
        mealService.queryOverview.mockReturnValueOnce(of(createOverview([meal]))).mockReturnValueOnce(new Subject<MealOverview>());
        facade.loadInitialOverview(emptyMealFilters()).subscribe();
        const refresh = facade.loadMeals(1, emptyMealFilters()).subscribe();
        expect(facade.mealData.isLoading()).toBe(true);

        refresh.unsubscribe();
        expect(facade.mealData.isLoading()).toBe(false);
        expect(facade.mealData.items()).toEqual([meal]);
        expect(facade.errorKey()).toBeNull();
    });

    it.each(['success', 'error'])('ignores a late %s when starting the overview triggers a new filter', outcome => {
        const current = createMeal({ id: entityId<'meal'>('current') });
        mealService.queryOverview
            .mockImplementationOnce(() => {
                facade.loadMeals(2, emptyMealFilters({ hasImage: true })).subscribe();
                return outcome === 'success' ? of(createOverview([])) : throwError(() => new Error('offline'));
            })
            .mockReturnValueOnce(of(createOverview([current], 2)));

        facade.loadInitialOverview(emptyMealFilters()).subscribe();

        expect(facade.mealData.items()).toEqual([current]);
        expect(facade.currentPageIndex()).toBe(1);
        expect(facade.errorKey()).toBeNull();
        expect(facade.mealData.isLoading()).toBe(false);
    });
}

function registerOverviewLoadingTests(): void {
    it('retains an empty overview on refresh only for the same diary date', () => {
        const day = emptyMealFilters({ diaryDate: '2026-05-06', timeZoneId: 'UTC' });
        const pending = new Subject<MealOverview>();
        mealService.queryOverview.mockReturnValueOnce(of(createOverview([]))).mockReturnValueOnce(pending);
        facade.loadInitialOverview(day).subscribe();
        expect(facade.hasCurrentOverview()).toBe(true);
        facade.loadMeals(DEFAULT_PAGE, day).subscribe();
        expect(facade.mealData.isLoading()).toBe(true);
        expect(facade.hasCurrentOverview()).toBe(true);
        facade.noteOverviewRequested(DEFAULT_PAGE, { ...day, diaryDate: '2026-05-07' });
        expect(facade.hasCurrentOverview()).toBe(false);
        pending.next(createOverview([]));
        pending.complete();
        expect(facade.hasCurrentOverview()).toBe(false);
    });

    it('cancels an initial overview when a newer filtered page is requested', () => {
        const old = new Subject<MealOverview>();
        const current = new Subject<MealOverview>();
        mealService.queryOverview.mockReturnValueOnce(old).mockReturnValueOnce(current);
        facade.loadInitialOverview(emptyMealFilters()).subscribe();
        facade.loadMeals(2, emptyMealFilters({ hasImage: true })).subscribe();
        expect(old.observed).toBe(false);
        current.next(createOverview([createMeal({ id: entityId<'meal'>('new') })], 2));
        current.complete();
        old.next(createOverview([createMeal({ id: entityId<'meal'>('old') })]));
        expect(requiredItem(facade.mealData.items(), 0).id).toBe('new');
        expect(facade.currentPageIndex()).toBe(1);
    });
}

function registerLateMutationTests(): void {
    it.each([HttpStatusCode.NoContent, HttpStatusCode.Conflict, HttpStatusCode.NotFound, HttpStatusCode.InternalServerError])(
        'keeps a newly selected diary day after a delayed delete returns %s',
        async status => {
            const oldDay = emptyMealFilters({ diaryDate: '2026-05-05', timeZoneId: 'UTC' });
            const newDay = emptyMealFilters({ diaryDate: '2026-05-06', timeZoneId: 'UTC' });
            facade.noteOverviewRequested(DEFAULT_PAGE, oldDay);
            const pending = new Subject<void>();
            mealService.deleteById.mockReturnValue(pending);
            const deleted = firstValueFrom(facade.deleteMeal(createMeal().id, oldDay, true, 'seen'));
            const summary = { date: '2026-05-06', totalCalories: 0, mealCount: 0 };
            mealService.queryOverview.mockReturnValueOnce(of({ ...createOverview([]), daySummaries: [summary] }));
            facade.loadMeals(DEFAULT_PAGE, newDay).subscribe();

            const saved = status === HttpStatusCode.NoContent;
            if (saved) {
                pending.next();
            } else {
                pending.error(new HttpErrorResponse({ status }));
            }

            await expect(deleted).resolves.toBe(false);
            expect(mealService.queryOverview).toHaveBeenCalledOnce();
            expect(facade.daySummaries()).toEqual([summary]);
            expect(facade.mealData.items()).toEqual([]);
            expect(facade.version()).toBe(saved ? 1 : 0);
            expect(facade.lastRequestedVersion).toBe(0);
        },
    );

    it('preserves a pending history search when a conflict arrives after navigation', async () => {
        const pending = new Subject<void>();
        const search = new Subject<MealOverview>();
        mealService.deleteById.mockReturnValue(pending);
        mealService.queryOverview.mockReturnValueOnce(search);
        const deleted = firstValueFrom(facade.deleteMeal(createMeal().id, emptyMealFilters()));
        facade.loadMeals(NEXT_PAGE, emptyMealFilters({ search: 'rice' })).subscribe();
        pending.error(new HttpErrorResponse({ status: HttpStatusCode.Conflict }));
        await expect(deleted).resolves.toBe(false);
        expect(search.observed).toBe(true);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('MEAL_LIST.ENTRY_CHANGED');
        const item = createMeal({ comment: 'rice' });
        search.next(createOverview([item], NEXT_PAGE));
        search.complete();
        expect(facade.currentPageIndex()).toBe(1);
        expect(facade.mealData.items()).toEqual([item]);
    });

    it('releases the pending deletion on teardown', () => {
        const pending = new Subject<void>();
        mealService.deleteById.mockReturnValue(pending);
        facade.deleteMeal(createMeal().id, emptyMealFilters()).subscribe();
        expect(pending.observed).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
    });
}

function registerLateRepeatTests(): void {
    it('does not open details when the view changes during lazy loading', async () => {
        const pending = facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        facade.noteOverviewRequested(DEFAULT_PAGE, emptyMealFilters({ search: 'new' }));
        await expect(pending).resolves.toBe(false);
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
    });

    it.each(['Edit', 'Delete', 'Repeat', 'stale'] as const)(
        'routes %s from favorite details to the originating diary only',
        async action => {
            const closed = new Subject<MealDetailActionResult>();
            const dialogs = TestBed.inject(FdUiDialogService);
            vi.spyOn(dialogs, 'open').mockReturnValue({ afterClosed: () => closed } as unknown as ReturnType<typeof dialogs.open>);
            const favorite = createFavorite({ mealRevision: 'seen' });
            const refresh = vi.fn();
            const navigate = vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync');
            const pending = firstValueFrom(facade.repeatMeal(favorite, { date: new Date() }, emptyMealFilters(), refresh), {
                defaultValue: undefined,
            });
            await vi.dynamicImportSettled();
            expect(closed.observed).toBe(true);
            if (action === 'stale') {
                facade.noteOverviewRequested(DEFAULT_PAGE, emptyMealFilters({ search: 'new' }));
            }
            closed.next(new MealDetailActionResult(favorite.mealId, action === 'stale' ? 'Delete' : action));
            closed.complete();
            await expect(pending).resolves.toBe(action === 'Repeat' ? true : undefined);
            expect(facade.repeatedAt()).toBeNull();
            expect(navigate).toHaveBeenCalledTimes(action === 'Edit' ? 1 : 0);
            expect(mealService.deleteById).toHaveBeenCalledTimes(action === 'Delete' ? 1 : 0);
            expect(refresh).toHaveBeenCalledTimes(action === 'Delete' ? 1 : 0);
        },
    );
}

function registerFavoriteRepeatRaceTests(): void {
    it('ignores a late favorite read once the diary view changes', async () => {
        const pending = new Subject<Meal>();
        mealService.getById.mockReturnValue(pending);
        const target = { date: new Date(), mealType: 'BREAKFAST' };
        const repeat = facade.repeatMeal(createFavorite({ mealRevision: 'seen' }), target, emptyMealFilters(), vi.fn());
        const result = firstValueFrom(repeat, { defaultValue: undefined });
        facade.noteOverviewRequested(DEFAULT_PAGE, emptyMealFilters({ search: 'rice' }));
        pending.next(createMeal({ revision: 'seen' }));
        pending.complete();
        await expect(result).resolves.toBeUndefined();
        expect(vi.spyOn(TestBed.inject(FdUiDialogService), 'open')).not.toHaveBeenCalled();
    });

    it('keeps the direct repeat valid across a refresh of the same selection', async () => {
        const filters = emptyMealFilters({ diaryDate: '2026-05-05', timeZoneId: 'UTC' });
        facade.noteOverviewRequested(DEFAULT_PAGE, filters);
        const dialogs = TestBed.inject(FdUiDialogService);
        const meal = createMeal();
        const day = new Date('2026-05-05T00:00:00');
        const date = utcInstant('2026-05-05T08:30:00.000Z');
        const open = vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(new MealDetailActionResult(meal.id, 'Repeat', false, date)),
        } as unknown as ReturnType<typeof dialogs.open>);
        const result = facade.handleMealDetailsAsync(meal, filters, day, true);
        facade.loadMeals(DEFAULT_PAGE, { ...filters }).subscribe();
        await expect(result).resolves.toBe(true);
        expect(open).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
            preset: 'detail',
            size: 'md',
            data: { ...meal, displayZone: 'UTC', repeatDate: day, startInRepeat: true },
        });
        expect(facade.repeatedAt()).toBe(date);
        expect(facade.lastRequestedVersion).toBe(facade.version());
    });

    it('leaves a newer search intact after a successful repeat from favorites', async () => {
        const closed = new Subject<MealDetailActionResult>();
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({ afterClosed: () => closed } as unknown as ReturnType<typeof dialogs.open>);
        const favorite = createFavorite({ mealRevision: 'seen' });
        const target = { date: new Date(), mealType: 'BREAKFAST' };
        const added = firstValueFrom(facade.repeatMeal(favorite, target, emptyMealFilters(), vi.fn()));
        await vi.waitFor(() => {
            expect(closed.observed).toBe(true);
        });
        facade.loadMeals(DEFAULT_PAGE, emptyMealFilters({ search: 'rice' })).subscribe();
        closed.next(new MealDetailActionResult(favorite.mealId, 'Repeat', false, favorite.mealDate));
        await expect(added).resolves.toBe(true);
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(facade.repeatedAt()).toBeNull();
    });
}

function registerDetailActionTests(): void {
    it('settles deletion when its refresh is superseded', async () => {
        const action = 'Delete';
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({ afterClosed: () => of({ action, id: 'meal-1' }) } as unknown as ReturnType<
            typeof dialogs.open
        >);
        const old = new Subject<MealOverview>();
        let notifySubscription: () => void = () => {};
        const subscribed = new Promise<void>(resolve => {
            notifySubscription = resolve;
        });
        mealService.queryOverview
            .mockReturnValueOnce(
                defer(() => {
                    notifySubscription();
                    return old;
                }),
            )
            .mockReturnValue(of(createOverview([])));
        const pending = facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        await subscribed;
        expect(old.observed).toBe(true);
        facade.loadMeals(2, emptyMealFilters()).subscribe();
        await expect(pending).resolves.toBe(false);
        expect(old.observed).toBe(false);
    });

    it.each(['Edit', 'Repeat', 'Delete', 'FavoriteChanged', undefined] as const)('routes detail result %s', async action => {
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(action === undefined ? undefined : { action, id: 'meal-1', repeatedAt: '2026-05-05T08:30:00.000Z' }),
        } as unknown as ReturnType<typeof dialogs.open>);
        const changed = await facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        expect(changed).toBe(action === 'Repeat' || action === 'Delete');
        expect(vi.spyOn(dialogs, 'open')).toHaveBeenCalledOnce();
        if (action === 'Edit') {
            expect(vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync')).toHaveBeenCalledWith('meal-1');
        }
        if (action === 'Repeat') {
            expect(facade.repeatedAt()).toBe('2026-05-05T08:30:00.000Z');
            expect(facade.version()).toBe(0);
        }
        if (action === 'Delete') {
            expect(mealService.deleteById).toHaveBeenCalledWith('meal-1', undefined);
        } else {
            expect(mealService.queryOverview).not.toHaveBeenCalled();
        }
    });
}

function registerDetailFavoriteRefreshTests(): void {
    it('ignores a previous repeat result after another day became active', async () => {
        const result = new Subject<MealDetailActionResult>();
        vi.spyOn(TestBed.inject(FdUiDialogService), 'open').mockReturnValue({
            afterClosed: () => result,
            close: vi.fn(),
        } as unknown as ReturnType<FdUiDialogService['open']>);
        const filters = emptyMealFilters({ diaryDate: '2026-05-05' });
        facade.noteOverviewRequested(1, filters);
        const meal = createMeal();
        const pending = facade.handleMealDetailsAsync(meal, filters, new Date('2026-05-05T08:00:00Z'), true);
        await vi.waitFor(() => {
            expect(result.observed).toBe(true);
        });
        facade.noteOverviewRequested(1, emptyMealFilters({ diaryDate: '2026-05-06' }));
        result.next(new MealDetailActionResult(meal.id, 'Repeat', false, utcInstant('2026-05-05T10:00:00Z')));
        await expect(pending).resolves.toBe(false);
        expect(facade.repeatedAt()).toBeNull();
    });

    it('refreshes the favorite picker after a favorite changes even if dismissed without a result', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        const changed = TestBed.inject(NutritionDataInvalidationService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => {
                changed.reportMealMutation();
                return of(undefined);
            },
        } as unknown as ReturnType<typeof dialogs.open>);
        const refresh = vi.fn();
        const completed = facade.repeatMeal(
            createFavorite({ mealRevision: 'seen' }),
            { date: new Date(), mealType: 'DINNER' },
            emptyMealFilters(),
            refresh,
        );
        await expect(firstValueFrom(completed, { defaultValue: undefined })).resolves.toBeUndefined();
        expect(refresh).toHaveBeenCalledOnce();
        expect(mealService.queryOverview).not.toHaveBeenCalled();
    });

    it.each([true, false])('reconciles saved favorites after a subsequent deletion (success=%s)', async success => {
        const favorite = createFavorite();
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(new MealDetailActionResult(createMeal().id, 'Delete', true)),
        } as unknown as ReturnType<typeof dialogs.open>);
        if (!success) {
            mealService.deleteById.mockReturnValue(throwError(() => new Error('offline')));
        }
        mealService.queryOverview.mockReturnValue(of(createOverview([createMeal()], [favorite])));
        await expect(facade.handleMealDetailsAsync(createMeal(), emptyMealFilters())).resolves.toBe(success);
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(favoriteMealService.getPage).not.toHaveBeenCalled();
        if (!success) {
            expect(toastService.error).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
        }
    });
}

function registerDetachedDetailResultTests(): void {
    it('does not open the lazy meal dialog after the diary scope is destroyed', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        const open = vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(undefined),
        } as unknown as ReturnType<typeof dialogs.open>);
        const result = facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());

        TestBed.resetTestingModule();

        await expect(result).resolves.toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(mealService.queryOverview).not.toHaveBeenCalled();
    });

    it.each(['Repeat', 'Delete', 'FavoriteChanged'] as const)(
        'ignores the %s result when the diary tears down before the close is handled',
        async action => {
            const dialogs = TestBed.inject(FdUiDialogService);
            const closed = new Subject<MealDetailActionResult | undefined>();
            vi.spyOn(dialogs, 'open').mockReturnValue({
                afterClosed: () => closed,
                close: (): void => {
                    closed.next(undefined);
                    closed.complete();
                },
            } as unknown as ReturnType<typeof dialogs.open>);
            const meal = createMeal();
            const result = facade.handleMealDetailsAsync(meal, emptyMealFilters());
            await vi.waitFor(() => {
                expect(closed.observed).toBe(true);
            });

            closed.next(new MealDetailActionResult(meal.id, action, true));
            TestBed.resetTestingModule();

            await expect(result).resolves.toBe(false);
            expect(closed.observed).toBe(false);
            expect(facade.repeatedAt()).toBeNull();
            expect(mealService.deleteById).not.toHaveBeenCalled();
            expect(mealService.queryOverview).not.toHaveBeenCalled();
        },
    );
}
