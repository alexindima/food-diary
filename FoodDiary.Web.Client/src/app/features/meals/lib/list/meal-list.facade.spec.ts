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
    repeat: ReturnType<typeof vi.fn>;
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
            repeat: vi.fn().mockReturnValue(of(createMeal())),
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
    registerListRaceTests();
    registerLateMutationTests();
    registerLateRepeatTests();
    registerDetailActionTests();
    registerDetailFavoriteRefreshTests();
    registerDetailDepartureTests();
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
        it('repeats meal and reloads the current page', () => {
            mealService.queryOverview.mockReturnValue(of(createOverview([createMeal()], NEXT_PAGE)));
            facade.restorePage(NEXT_PAGE);
            let result = false;

            facade
                .repeatMeal(
                    createFavorite({ mealRevision: 'seen' }),
                    { date: utcInstant('2026-05-05T08:30:00.000Z'), mealType: 'BREAKFAST' },
                    emptyMealFilters(),
                    vi.fn(),
                )
                .subscribe(value => {
                    result = value;
                });

            expect(result).toBe(true);
            expect(TestBed.inject(NutritionDataInvalidationService).dashboardVersion()).toBe(1);
            expect(mealService.repeat).toHaveBeenCalledWith('meal-1', '2026-05-05T08:30:00.000Z', 'BREAKFAST', {
                servings: 1,
                expectedRevision: 'seen',
            });
            expect(mealService.queryOverview).toHaveBeenCalledWith(
                NEXT_PAGE,
                MEAL_LIST_PAGE_SIZE,
                { dateFrom: undefined, dateTo: undefined },
                { limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, include: false },
            );
        });

        it('returns false and shows a toast when repeat fails', () => {
            mealService.repeat.mockReturnValue(throwError(() => new Error('repeat failed')));
            let result = true;

            facade
                .repeatMeal(
                    createFavorite({ mealRevision: 'seen' }),
                    { date: utcInstant('2026-05-05T08:30:00.000Z'), mealType: 'BREAKFAST' },
                    emptyMealFilters(),
                    vi.fn(),
                )
                .subscribe(value => {
                    result = value;
                });

            expect(result).toBe(false);
            expect(toastService.error).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
            expect(mealService.query).not.toHaveBeenCalled();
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
        mealService.repeat.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        facade
            .repeatMeal(
                createFavorite({ mealRevision }),
                { date: utcInstant('2026-05-05T08:30:00.000Z'), mealType: 'DINNER' },
                emptyMealFilters(),
                refresh,
            )
            .subscribe(added);
        expect(added).not.toHaveBeenCalled();
        expect(mealService.repeat).toHaveBeenCalledTimes(mealRevision === null ? 0 : 1);
        expect(refresh).toHaveBeenCalledOnce();
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('MEAL_LIST.ENTRY_CHANGED');
    });

    it('keeps the favorites picker open for a serving conflict without a generic retry', () => {
        const refresh = vi.fn();
        const added = vi.fn();
        mealService.repeat.mockReturnValue(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Recipe.ServingConflict' } })),
        );
        facade
            .repeatMeal(
                createFavorite({ mealRevision: 'seen' }),
                { date: utcInstant('2026-05-05T08:30:00.000Z'), mealType: 'DINNER' },
                emptyMealFilters(),
                refresh,
            )
            .subscribe(added);
        expect(added).not.toHaveBeenCalled();
        expect(refresh).not.toHaveBeenCalled();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('NUTRITION_COMPLETENESS.SERVING_CHANGED');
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
    it('explains a serving conflict instead of retrying the same historical portion', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of({ date: '2026-05-05T08:30:00.000Z', mealType: 'LUNCH', servings: 1 }),
        } as unknown as ReturnType<typeof dialogs.open>);
        mealService.repeat.mockReturnValue(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Recipe.ServingConflict' } })),
        );
        await expect(facade.openRepeatAsync(createMeal(), new Date(), emptyMealFilters())).resolves.toBe(false);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('NUTRITION_COMPLETENESS.SERVING_CHANGED');
        expect(mealService.queryOverview).not.toHaveBeenCalled();
    });
    it.each([true, false])('keeps newer filter intent before its request starts when an old repeat succeeds=%s', async saved => {
        const pending = new Subject<Meal>();
        mealService.repeat.mockReturnValue(pending);
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of({ date: '2026-05-05T08:30:00.000Z', mealType: 'LUNCH', servings: 1 }),
        } as unknown as ReturnType<typeof dialogs.open>);
        const result = facade.openRepeatAsync(createMeal(), new Date(), emptyMealFilters(), true);
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        facade.noteOverviewRequested(DEFAULT_PAGE, emptyMealFilters({ search: 'rice' }));
        if (saved) {
            pending.next(createMeal());
        } else {
            pending.error(new HttpErrorResponse({ status: HttpStatusCode.Conflict }));
        }
        await expect(result).resolves.toBe(false);
        expect(facade.repeatedAt()).toBeNull();
        expect(facade.version()).toBe(saved ? 1 : 0);
        expect(facade.lastRequestedVersion).toBe(0);
        expect(mealService.queryOverview).not.toHaveBeenCalled();
    });
    it('keeps a repeat dialog valid across a refresh of the same selection', async () => {
        const filters = emptyMealFilters({ diaryDate: '2026-05-05', timeZoneId: 'UTC' });
        facade.noteOverviewRequested(DEFAULT_PAGE, filters);
        const dialogs = TestBed.inject(FdUiDialogService);
        const date = '2026-05-05T08:30:00.000Z';
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of({ date, mealType: 'BREAKFAST', servings: 1 }),
        } as unknown as ReturnType<typeof dialogs.open>);
        const result = facade.openRepeatAsync(createMeal(), new Date(), filters);
        facade.loadMeals(DEFAULT_PAGE, { ...filters }).subscribe();
        await expect(result).resolves.toBe(true);
        expect(facade.repeatedAt()).toBe(date);
        expect(facade.lastRequestedVersion).toBe(facade.version());
    });
    it('keeps history and closes the picker after a favorite was added to a different day', async () => {
        const pending = new Subject<Meal>();
        mealService.repeat.mockReturnValue(pending);
        const favorite = createFavorite({ mealRevision: 'seen' });
        const target = { date: favorite.mealDate, mealType: 'BREAKFAST' };
        const added = firstValueFrom(facade.repeatMeal(favorite, target, emptyMealFilters(), vi.fn()));
        facade.loadMeals(DEFAULT_PAGE, emptyMealFilters({ search: 'rice' })).subscribe();
        pending.next(createMeal());
        await expect(added).resolves.toBe(true);
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(facade.version()).toBe(1);
        expect(facade.lastRequestedVersion).toBe(0);
    });
}

function registerDetailActionTests(): void {
    it.each(['Delete', 'FavoriteChanged'] as const)('settles %s when its refresh is superseded', async action => {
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
            afterClosed: () => of(action === undefined ? undefined : { action, id: 'meal-1' }),
        } as unknown as ReturnType<typeof dialogs.open>);
        if (action === 'Repeat') {
            vi.spyOn(dialogs, 'open')
                .mockReturnValueOnce({ afterClosed: () => of({ action, id: 'meal-1' }) } as unknown as ReturnType<typeof dialogs.open>)
                .mockReturnValue({
                    afterClosed: () => of({ date: '2026-05-05T08:30:00.000Z', mealType: 'LUNCH', servings: 0.5 }),
                } as unknown as ReturnType<typeof dialogs.open>);
        }
        const changed = await facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        expect(changed).toBe(action === 'Repeat' || action === 'Delete');
        if (action === 'Edit') {
            expect(vi.spyOn(TestBed.inject(NavigationService), 'navigateToMealEditAsync')).toHaveBeenCalledWith('meal-1');
        }
        if (action === 'Repeat') {
            expect(mealService.repeat).toHaveBeenCalledWith('meal-1', '2026-05-05T08:30:00.000Z', 'LUNCH', {
                servings: 0.5,
                expectedRevision: undefined,
            });
            expect(facade.repeatedAt()).toBe('2026-05-05T08:30:00.000Z');
        }
        if (action === 'Delete') {
            expect(mealService.deleteById).toHaveBeenCalledWith('meal-1', undefined);
        }
        if (action === 'FavoriteChanged') {
            expect(mealService.queryOverview).toHaveBeenCalledWith(
                DEFAULT_PAGE,
                MEAL_LIST_PAGE_SIZE,
                {},
                { limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, include: true },
            );
            expect(favoriteMealService.getPage).not.toHaveBeenCalled();
        }
    });
}

function registerDetailFavoriteRefreshTests(): void {
    it('ignores confirmation after another day became active while the dialog was open', async () => {
        const result = new Subject<{ date: ReturnType<typeof utcInstant>; mealType: string }>();
        vi.spyOn(TestBed.inject(FdUiDialogService), 'open').mockReturnValue({
            afterClosed: () => result,
            close: vi.fn(),
        } as unknown as ReturnType<FdUiDialogService['open']>);
        const filters = emptyMealFilters({ diaryDate: '2026-05-05' });
        facade.noteOverviewRequested(1, filters);
        const pending = facade.openRepeatAsync(createMeal(), new Date('2026-05-05T08:00:00Z'), filters);
        await vi.waitFor(() => {
            expect(result.observed).toBe(true);
        });
        facade.noteOverviewRequested(1, emptyMealFilters({ diaryDate: '2026-05-06' }));
        result.next({ date: utcInstant('2026-05-05T10:00:00Z'), mealType: 'DINNER' });
        await expect(pending).resolves.toBe(false);
        expect(mealService.repeat).not.toHaveBeenCalled();
    });
    it('refreshes the star as well as the count after cancelling a repeat from details', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open')
            .mockReturnValueOnce({
                afterClosed: () => of(new MealDetailActionResult(createMeal().id, 'Repeat', true)),
            } as unknown as ReturnType<typeof dialogs.open>)
            .mockReturnValueOnce({ afterClosed: () => of(undefined) } as unknown as ReturnType<typeof dialogs.open>);
        mealService.queryOverview.mockReturnValue(of(createOverview([createMeal({ isFavorite: true })], [createFavorite()])));
        await facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(facade.mealData.items()[0]?.isFavorite).toBe(true);
        expect(mealService.repeat).not.toHaveBeenCalled();
        expect(favoriteMealService.getPage).not.toHaveBeenCalled();
    });

    it.each(['FavoriteChanged', 'Edit', 'Delete'] as const)('refreshes favorites changed before detail action %s', async action => {
        const favorite = createFavorite();
        const meal = createMeal({ isFavorite: true, favoriteMealId: favorite.id });
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(new MealDetailActionResult(meal.id, action, true)),
        } as unknown as ReturnType<typeof dialogs.open>);
        mealService.queryOverview.mockReturnValue(of(createOverview([meal], [favorite])));

        await facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());

        expect(facade.favoriteTotalCount()).toBe(1);
        expect(requiredItem(facade.mealData.items(), 0).isFavorite).toBe(true);
        expect(mealService.queryOverview).toHaveBeenCalledExactlyOnceWith(
            DEFAULT_PAGE,
            MEAL_LIST_PAGE_SIZE,
            {},
            { limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, include: true },
        );
        expect(favoriteMealService.getPage).not.toHaveBeenCalled();
    });

    it.each(['Repeat', 'Delete'] as const)('reconciles saved favorites when subsequent %s fails', async action => {
        const favorite = createFavorite();
        const dialogs = TestBed.inject(FdUiDialogService);
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(new MealDetailActionResult(createMeal().id, action, true)),
        } as unknown as ReturnType<typeof dialogs.open>);
        mealService.repeat.mockReturnValue(throwError(() => new Error('offline')));
        mealService.deleteById.mockReturnValue(throwError(() => new Error('offline')));
        mealService.queryOverview.mockReturnValue(of(createOverview([createMeal()], [favorite])));

        await expect(facade.handleMealDetailsAsync(createMeal(), emptyMealFilters())).resolves.toBe(false);

        expect(facade.favoriteTotalCount()).toBe(1);
        expect(mealService.queryOverview).toHaveBeenCalledOnce();
        expect(favoriteMealService.getPage).not.toHaveBeenCalled();
        expect(toastService.error).toHaveBeenCalledWith('MEAL_LIST.OPERATION_ERROR_MESSAGE');
    });
}

function registerDetailDepartureTests(): void {
    it('does not navigate back to editing after leaving during a favorite refresh', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        const navigation = TestBed.inject(NavigationService);
        const navigate = vi.spyOn(navigation, 'navigateToMealEditAsync');
        vi.spyOn(dialogs, 'open').mockReturnValue({
            afterClosed: () => of(new MealDetailActionResult(createMeal().id, 'Edit', true)),
        } as unknown as ReturnType<typeof dialogs.open>);
        const overview = new Subject<MealOverview>();
        mealService.queryOverview.mockReturnValue(overview);
        const pending = facade.handleMealDetailsAsync(createMeal(), emptyMealFilters());
        await vi.waitFor(() => {
            expect(overview.observed).toBe(true);
        });

        TestBed.resetTestingModule();

        await expect(pending).resolves.toBe(false);
        expect(navigate).not.toHaveBeenCalled();
        expect(overview.observed).toBe(false);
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
            expect(mealService.repeat).not.toHaveBeenCalled();
            expect(mealService.deleteById).not.toHaveBeenCalled();
            expect(mealService.queryOverview).not.toHaveBeenCalled();
        },
    );
}
