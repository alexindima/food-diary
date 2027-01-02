import { HttpContext, HttpStatusCode } from '@angular/common/http';
import { createEnvironmentInjector, EnvironmentInjector, signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { DEVELOPMENT_REQUEST_SCOPE } from '../../../shared/development/development-request-context';
import { type FavoriteRecipe, type RecipeOverview, RecipeVisibility } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { RecipeService } from '../api/recipe.service';
import { RecipeDetailActionResult } from '../components/detail/recipe-detail-lib/recipe-detail.types';
import { createRecipeListQuery, type RecipeListQuery, recipeListQueryKey } from './list/recipe-list-query';
import { RECIPE_LIST_QUERY_STATE, type RecipeListQueryState } from './list/recipe-list-query-state';
import { RecipeListFacade } from './recipe-list.facade';
import { RecipeNavigationService } from './recipe-navigation.service';

const PAGE_LIMIT = 12;

const recipe = {
    id: entityId<'recipe'>('recipe-1'),
    name: 'Recipe',
    servings: 1,
    visibility: RecipeVisibility.Public,
    usageCount: 0,
    createdAt: utcInstant('2026-04-02T00:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};

let facade: RecipeListFacade;
let recipeService: {
    queryOverview: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    deleteById: ReturnType<typeof vi.fn>;
};
let favoriteRecipeService: {
    getPage: ReturnType<typeof vi.fn>;
    getLookupPage: ReturnType<typeof vi.fn>;
    add: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
};
let navigationService: {
    refreshRequested: Subject<void>;
    navigateToRecipeAddAsync: ReturnType<typeof vi.fn>;
    navigateToRecipeCopyAsync: ReturnType<typeof vi.fn>;
    navigateToRecipeEditAsync: ReturnType<typeof vi.fn>;
};
let quickMealService: { addRecipe: ReturnType<typeof vi.fn> };
let toastService: { open: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };

beforeEach(() => {
    recipeService = {
        queryOverview: vi.fn().mockReturnValue(
            of({
                recentItems: [recipe],
                favoriteItems: [],
                favoriteTotalCount: 0,
                allRecipes: {
                    data: [recipe],
                    page: 1,
                    limit: PAGE_LIMIT,
                    totalPages: 1,
                    totalItems: 1,
                },
            }),
        ),
        query: vi.fn().mockReturnValue(
            of({
                data: [recipe],
                page: 1,
                limit: PAGE_LIMIT,
                totalPages: 1,
                totalItems: 1,
            }),
        ),
        getById: vi.fn().mockReturnValue(of(recipe)),
        deleteById: vi.fn().mockReturnValue(of(void 0)),
    };

    favoriteRecipeService = {
        getPage: vi.fn().mockReturnValue(of({ data: [createFavoriteRecipe()], page: 1, limit: 1, totalItems: 1, totalPages: 1 })),
        getLookupPage: vi.fn().mockReturnValue(of([createFavoriteRecipe()])),
        add: vi.fn().mockReturnValue(of(createFavoriteRecipe())),
        remove: vi.fn().mockReturnValue(of(null)),
    };

    navigationService = {
        refreshRequested: new Subject<void>(),
        navigateToRecipeAddAsync: vi.fn().mockResolvedValue(true),
        navigateToRecipeCopyAsync: vi.fn().mockResolvedValue(true),
        navigateToRecipeEditAsync: vi.fn().mockResolvedValue(true),
    };

    quickMealService = {
        addRecipe: vi.fn(() => true),
    };

    toastService = {
        open: vi.fn(),
        error: vi.fn(),
    };

    TestBed.configureTestingModule({
        providers: [
            RecipeListFacade,
            { provide: RecipeService, useValue: recipeService },
            { provide: FavoriteRecipeService, useValue: favoriteRecipeService },
            { provide: RecipeNavigationService, useValue: navigationService },
            { provide: QuickMealService, useValue: quickMealService },
            { provide: FdUiToastService, useValue: toastService },
            { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            {
                provide: TranslateService,
                useValue: {
                    instant: vi.fn((key: string) => key),
                },
            },
        ],
    });

    facade = TestBed.inject(RecipeListFacade);
});

describe('RecipeListFacade favorites', () => {
    it('loads favorites and updates counters', () => {
        facade.loadFavorites().subscribe();

        expect(favoriteRecipeService.getPage).toHaveBeenCalledWith(1, 1);
        expect(facade.favoriteRecipes()).toEqual([]);
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(facade.isFavoritesLoadingMore()).toBe(false);
    });

    it('adds favorite recipe, syncs recipe state, and reloads favorites', () => {
        const notFavoriteRecipe = { ...recipe, isFavorite: false, favoriteRecipeId: null };
        facade.recipeData.setData({
            data: [notFavoriteRecipe],
            page: 1,
            limit: PAGE_LIMIT,
            totalPages: 1,
            totalItems: 1,
        });

        facade.toggleRecipeFavorite(notFavoriteRecipe).subscribe();

        expect(favoriteRecipeService.add).toHaveBeenCalledWith('recipe-1', 'Recipe');
        expect(favoriteRecipeService.getPage).toHaveBeenCalledWith(1, 1);
        expect(facade.recipeData.items()[0]).toEqual(expect.objectContaining({ isFavorite: true, favoriteRecipeId: 'favorite-1' }));
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });
});

describe('RecipeListFacade favorite markers during sorting', () => {
    it.each([
        { saved: false, overviewFirst: false },
        { saved: false, overviewFirst: true },
        { saved: true, overviewFirst: false },
        { saved: true, overviewFirst: true },
    ])('keeps the confirmed change and sorted rows for $saved with overviewFirst=$overviewFirst', ({ saved, overviewFirst }) => {
        const favorite = createFavoriteRecipe();
        const item = { ...recipe, isFavorite: saved, favoriteRecipeId: saved ? favorite.id : null };
        const other = { ...recipe, id: entityId<'recipe'>('recipe-2'), name: 'Apple' };
        const mutation = new Subject<FavoriteRecipe | null>();
        const overview = new Subject<RecipeOverview>();
        (saved ? favoriteRecipeService.remove : favoriteRecipeService.add).mockReturnValueOnce(mutation);
        favoriteRecipeService.getPage.mockReturnValueOnce(of({ totalItems: saved ? 0 : 1 }));
        recipeService.queryOverview.mockReturnValueOnce(overview);
        facade.recipeData.setData({ data: [item, other], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 2 });
        facade.toggleRecipeFavorite(item).subscribe();
        facade.loadRecipes(1, PAGE_LIMIT, { sortBy: 'name' }, 'mine').subscribe();

        const respond = (): void => {
            overview.next({
                allRecipes: { data: [other, item], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 2 },
                recentItems: [item],
                favoriteItems: [],
                favoriteTotalCount: saved ? 1 : 0,
            });
            overview.complete();
        };
        if (overviewFirst) {
            respond();
        }
        mutation.next(saved ? null : favorite);
        mutation.complete();
        if (!overviewFirst) {
            respond();
        }

        const updated = { ...item, isFavorite: !saved, favoriteRecipeId: saved ? null : favorite.id };
        expect(facade.recipeData.items()).toEqual([other, updated]);
        expect(facade.recentRecipes()).toEqual([updated]);
        expect(facade.favoriteTotalCount()).toBe(saved ? 0 : 1);
        expect(recipeService.queryOverview).toHaveBeenCalledOnce();
    });

    it('accepts the next independent overview after an overlapping mutation', () => {
        const overview = new Subject<RecipeOverview>();
        recipeService.queryOverview.mockReturnValueOnce(overview);
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        facade.toggleRecipeFavorite(recipe).subscribe();
        overview.next(recipeOverviewWithFavoriteCount(0));
        overview.complete();
        expect(facade.recipeData.items()[0]).toMatchObject({ isFavorite: true, favoriteRecipeId: 'favorite-1' });

        facade.loadRecipes(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.recipeData.items()).toEqual([recipe]);
        expect(facade.favoriteTotalCount()).toBe(0);
    });
});

describe('RecipeListFacade favorite count freshness', () => {
    it('keeps the refreshed favorite total when the older catalog request fails', () => {
        const overview = new Subject<RecipeOverview>();
        recipeService.queryOverview.mockReturnValueOnce(overview);
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        favoriteRecipeService.getPage.mockReturnValueOnce(of({ totalItems: 2 }));
        facade.toggleRecipeFavorite(recipe).subscribe();
        expect(facade.favoriteTotalCount()).toBe(2);

        overview.error(new Error('Catalog unavailable'));

        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('keeps the latest total when counts for different recipe toggles finish in reverse order', () => {
        const earlier = new Subject<{ totalItems: number }>();
        const later = new Subject<{ totalItems: number }>();
        favoriteRecipeService.getPage.mockReturnValueOnce(earlier).mockReturnValueOnce(later);

        facade.toggleRecipeFavorite(recipe).subscribe();
        facade.toggleRecipeFavorite({ ...recipe, id: entityId<'recipe'>('recipe-2') }).subscribe();

        later.next({ totalItems: 2 });
        later.complete();
        earlier.next({ totalItems: 1 });
        earlier.complete();

        expect(favoriteRecipeService.getPage).toHaveBeenCalledTimes(2);
        expect(facade.favoriteTotalCount()).toBe(2);
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });

    it('keeps the current catalog total when an outdated count arrives later', () => {
        const count = new Subject<{ totalItems: number }>();
        favoriteRecipeService.getPage.mockReturnValueOnce(count);
        facade.toggleRecipeFavorite(recipe).subscribe();
        recipeService.queryOverview.mockReturnValueOnce(of(recipeOverviewWithFavoriteCount(2)));
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();

        count.next({ totalItems: 1 });
        count.complete();

        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('keeps the refreshed total when an earlier catalog response finishes after the count', () => {
        const overview = new Subject<RecipeOverview>();
        recipeService.queryOverview.mockReturnValueOnce(overview);
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        favoriteRecipeService.getPage.mockReturnValueOnce(of({ totalItems: 2 }));
        facade.toggleRecipeFavorite(recipe).subscribe();

        overview.next(recipeOverviewWithFavoriteCount(1));
        overview.complete();

        expect(facade.recipeData.items()).toEqual([{ ...recipe, isFavorite: true, favoriteRecipeId: 'favorite-1' }]);
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('keeps picker undo visible and reconciles the total after a pending count is superseded', () => {
        const previous = new Subject<{ totalItems: number }>();
        const refreshed = new Subject<{ totalItems: number }>();
        const refreshedTotal = 3;
        favoriteRecipeService.getPage.mockReturnValueOnce(previous).mockReturnValueOnce(refreshed);
        facade.favoriteTotalCount.set(1);
        facade.loadFavorites().subscribe();

        const result = vi.fn();
        facade.restorePickerFavorite(createFavoriteRecipe()).subscribe(result);
        expect(result).toHaveBeenCalledExactlyOnceWith(true);
        expect(facade.favoriteTotalCount()).toBe(2);
        previous.next({ totalItems: 1 });
        previous.complete();
        expect(facade.favoriteTotalCount()).toBe(2);

        refreshed.next({ totalItems: refreshedTotal });
        refreshed.complete();
        expect(facade.favoriteTotalCount()).toBe(refreshedTotal);
    });
});

describe('RecipeListFacade favorite removals', () => {
    it('removes favorite recipe by looking up favorite id when recipe state has no favorite id', () => {
        const favoriteRecipe = { ...recipe, isFavorite: true, favoriteRecipeId: null };
        facade.recipeData.setData({
            data: [favoriteRecipe],
            page: 1,
            limit: PAGE_LIMIT,
            totalPages: 1,
            totalItems: 1,
        });

        facade.toggleRecipeFavorite(favoriteRecipe).subscribe();

        expect(favoriteRecipeService.getPage).toHaveBeenCalledWith(1, 1);
        expect(favoriteRecipeService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.recipeData.items()[0]).toEqual(expect.objectContaining({ isFavorite: false, favoriteRecipeId: null }));
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });

    it('removes favorite entry and syncs related recipe state', () => {
        const favorite = createFavoriteRecipe();
        facade.favoriteRecipes.set([favorite]);
        facade.favoriteTotalCount.set(1);
        facade.recipeData.setData({
            data: [{ ...recipe, isFavorite: true, favoriteRecipeId: favorite.id, id: recipe.id, createdAt: utcInstant(recipe.createdAt) }],
            page: 1,
            limit: PAGE_LIMIT,
            totalPages: 1,
            totalItems: 1,
        });

        facade.removeFavorite(favorite).subscribe();

        expect(favoriteRecipeService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.favoriteRecipes()).toEqual([]);
        expect(facade.favoriteTotalCount()).toBe(0);
        expect(facade.recipeData.items()[0]).toEqual(expect.objectContaining({ isFavorite: false, favoriteRecipeId: null }));
    });
});

function recipeOverviewWithFavoriteCount(favoriteTotalCount: number): RecipeOverview {
    return {
        allRecipes: { data: [recipe], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 1 },
        recentItems: [],
        favoriteItems: [],
        favoriteTotalCount,
    };
}

it('reconciles a stale favorite marker without deleting the unrelated saved recipe returned by lookup', async () => {
    const otherFavorite: FavoriteRecipe = {
        ...createFavoriteRecipe(),
        id: entityId<'favorite-recipe'>('favorite-2'),
        recipeId: entityId<'recipe'>('recipe-2'),
    };
    const staleRecipe = { ...recipe, isFavorite: true, favoriteRecipeId: null };
    const otherRecipe = { ...recipe, id: otherFavorite.recipeId, isFavorite: true, favoriteRecipeId: otherFavorite.id };
    const items = [staleRecipe, otherRecipe];
    const overview: RecipeOverview = {
        recentItems: items,
        favoriteItems: [otherFavorite],
        favoriteTotalCount: 1,
        allRecipes: { data: items, page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: items.length },
    };
    recipeService.queryOverview.mockReturnValueOnce(of(overview));
    favoriteRecipeService.getLookupPage.mockReturnValueOnce(of([otherFavorite]));
    favoriteRecipeService.getPage.mockReturnValueOnce(of({ data: [otherFavorite], page: 1, limit: 1, totalItems: 1, totalPages: 1 }));
    await firstValueFrom(facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine'));

    await firstValueFrom(facade.toggleRecipeFavorite(staleRecipe));

    expect(favoriteRecipeService.getLookupPage).toHaveBeenCalledOnce();
    expect(favoriteRecipeService.remove).not.toHaveBeenCalled();
    expect(favoriteRecipeService.getPage).toHaveBeenCalledExactlyOnceWith(1, 1);
    const expectedRecipes = [{ ...staleRecipe, isFavorite: false }, otherRecipe];
    expect(facade.recipeData.items()).toEqual(expectedRecipes);
    expect(facade.recentRecipes()).toEqual(expectedRecipes);
    expect(facade.favoriteTotalCount()).toBe(1);
    expect(facade.favoriteLoadingIds().size).toBe(0);
    expect(toastService.error).not.toHaveBeenCalled();
});

describe('RecipeListFacade overview', () => {
    it('opens a visible public recipe without requiring ownership', async () => {
        const publicRecipe = { ...recipe, isOwnedByCurrentUser: false };
        const request = new AbortController();
        recipeService.getById.mockImplementation((_id: string, includePublic: boolean) => of(includePublic ? publicRecipe : null));

        expect(await facade.getRecipeDetailAsync(publicRecipe.id, request.signal)).toEqual(publicRecipe);
        expect(recipeService.getById).toHaveBeenCalledWith(publicRecipe.id, true);
        expect(toastService.error).not.toHaveBeenCalled();
    });

    it.each(['absent', 'error'])('reports unavailable detail (%s) and allows another opening attempt', async failure => {
        const request = new AbortController();
        recipeService.getById.mockReturnValueOnce(failure === 'absent' ? of(null) : throwError(() => new Error('offline')));

        expect(await facade.getRecipeDetailAsync(recipe.id, request.signal)).toBeNull();
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('ERRORS.LOAD_FAILED_MESSAGE');
        expect(await facade.getRecipeDetailAsync(recipe.id, request.signal)).toEqual(recipe);
        expect(toastService.error).toHaveBeenCalledTimes(1);
    });

    it('loads initial overview and updates derived state', () => {
        facade.loadInitialOverview(1, PAGE_LIMIT, { search: null }, 'mine').subscribe();

        expect(recipeService.queryOverview).toHaveBeenCalledWith(
            {
                page: 1,
                limit: PAGE_LIMIT,
                filters: { search: null },
                includePublic: false,
                scope: 'mine',
                sortBy: 'newest',
                recentLimit: 2,
                favoriteLimit: 0,
            },
            expect.any(HttpContext),
        );
        expect(facade.recipeData.items()).toEqual([recipe]);
        expect(facade.recentRecipes()).toEqual([recipe]);
        expect(facade.errorKey()).toBeNull();
        expect(facade.showRecentSection()).toBe(true);
    });

    it('sets load error state when overview query fails', () => {
        recipeService.queryOverview.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.InternalServerError })));

        facade.loadInitialOverview(1, PAGE_LIMIT, { search: ' soup ' }, 'mine').subscribe();

        expect(facade.recipeData.items()).toEqual([]);
        expect(facade.recentRecipes()).toEqual([]);
        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
    });
});

function createFavoriteRecipe(): FavoriteRecipe {
    return {
        id: entityId<'favorite-recipe'>('favorite-1'),
        recipeId: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        createdAtUtc: utcInstant('2026-04-02T00:00:00Z'),
        recipeName: 'Recipe',
        servings: 1,
        totalTimeMinutes: 10,
        ingredientCount: 2,
    };
}

describe('RecipeListFacade actions', () => {
    it('deletes recipe and reloads first page', () => {
        facade.deleteRecipe(recipe, 'soup', 'mine').subscribe();

        expect(recipeService.deleteById).toHaveBeenCalledWith('recipe-1');
        expect(recipeService.queryOverview).toHaveBeenCalledWith(
            {
                page: 1,
                limit: PAGE_LIMIT,
                filters: { search: 'soup' },
                includePublic: false,
                scope: 'mine',
                sortBy: 'newest',
                recentLimit: 1,
                favoriteLimit: 0,
            },
            expect.any(HttpContext),
        );
        expect(facade.isDeleting()).toBe(false);
    });

    it('handles delete failure with toast', () => {
        recipeService.deleteById.mockReturnValueOnce(throwError(() => ({ status: HttpStatusCode.BadRequest })));

        facade.deleteRecipe(recipe, null, 'mine').subscribe();

        expect(toastService.error).toHaveBeenCalledWith('RECIPE_LIST.DELETE_ERROR');
        expect(facade.isDeleting()).toBe(false);
    });

    it('forwards add-to-meal to quick meal service', () => {
        facade.addToMeal(recipe);

        expect(quickMealService.addRecipe).toHaveBeenCalledWith(recipe);
    });

    it('does not append a second portion when the details dialog already updated the draft', async () => {
        await facade.handleDetailActionAsync(new RecipeDetailActionResult(recipe.id, 'AddToMeal'), recipe, null, 'mine');

        expect(quickMealService.addRecipe).not.toHaveBeenCalled();
    });

    it('deletes a recipe selected in details and keeps the current collection search', async () => {
        await facade.handleDetailActionAsync(new RecipeDetailActionResult(recipe.id, 'Delete'), recipe, 'Rice', 'favorites');

        expect(recipeService.deleteById).toHaveBeenCalledExactlyOnceWith(recipe.id);
        expect(recipeService.queryOverview).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ page: 1, filters: { search: 'Rice' }, includePublic: true }),
            expect.any(HttpContext),
        );
        expect(facade.currentPageIndex()).toBe(0);
    });
});

describe('RecipeListFacade favorite picker', () => {
    it('restores the new server identity and uses it for the next removal', async () => {
        const favorite = createFavoriteRecipe();
        favoriteRecipeService.add.mockReturnValueOnce(of({ ...favorite, id: entityId<'favorite-recipe'>('restored-id') }));
        facade.recentRecipes.set([{ ...recipe, isFavorite: false, id: recipe.id, createdAt: utcInstant(recipe.createdAt) }]);
        expect(await firstValueFrom(facade.restorePickerFavorite(favorite))).toBe(true);
        expect(favorite.id).toBe('restored-id');
        expect(facade.favoriteTotalCount()).toBe(1);
        expect(facade.recentRecipes()[0]).toMatchObject({ isFavorite: true, favoriteRecipeId: 'restored-id' });
        expect(await firstValueFrom(facade.removePickerFavorite(favorite))).toBe(true);
        expect(favoriteRecipeService.remove).toHaveBeenCalledWith('restored-id');
        expect(facade.favoriteTotalCount()).toBe(0);
    });

    it('keeps identity and counts intact when restore or removal fails', async () => {
        const favorite = createFavoriteRecipe();
        facade.favoriteTotalCount.set(1);
        favoriteRecipeService.add.mockReturnValueOnce(throwError(() => new Error('offline')));
        favoriteRecipeService.remove.mockReturnValueOnce(throwError(() => new Error('offline')));
        expect(await firstValueFrom(facade.restorePickerFavorite(favorite))).toBe(false);
        expect(await firstValueFrom(facade.removePickerFavorite(favorite))).toBe(false);
        expect(favorite.id).toBe('favorite-1');
        expect(facade.favoriteTotalCount()).toBe(1);
    });

    it('adds only an accessible recipe and permits retry after lookup failure', async () => {
        const favorite = createFavoriteRecipe();
        recipeService.getById.mockReturnValueOnce(of(null));
        expect(await firstValueFrom(facade.addFavoriteToMeal(favorite))).toBe(false);
        expect(quickMealService.addRecipe).not.toHaveBeenCalled();
        expect(await firstValueFrom(facade.addFavoriteToMeal(favorite))).toBe(true);
        expect(quickMealService.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe);
    });

    it('keeps the favorites picker open when the draft refuses the additional serving', async () => {
        quickMealService.addRecipe.mockReturnValueOnce(false);
        expect(await firstValueFrom(facade.addFavoriteToMeal(createFavoriteRecipe()))).toBe(false);
        expect(quickMealService.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe);
    });

    it('restores a favorite without a custom label and synchronizes the matching recipe only', async () => {
        const favorite = { ...createFavoriteRecipe(), name: null };
        const anotherRecipe = { ...recipe, id: entityId<'recipe'>('another-recipe') };
        facade.recipeData.setData({ data: [recipe, anotherRecipe], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 2 });
        facade.recentRecipes.set([anotherRecipe, recipe]);

        expect(await firstValueFrom(facade.restorePickerFavorite(favorite))).toBe(true);

        expect(favoriteRecipeService.add).toHaveBeenCalledExactlyOnceWith(recipe.id, undefined);
        const restoredRecipe = { ...recipe, isFavorite: true, favoriteRecipeId: favorite.id };
        expect(facade.recipeData.items()).toEqual([restoredRecipe, anotherRecipe]);
        expect(facade.recentRecipes()).toEqual([anotherRecipe, restoredRecipe]);
        expect(facade.favoriteTotalCount()).toBe(1);
    });
});

function createRoutedList(): {
    current: WritableSignal<RecipeListQuery>;
    changes: Subject<RecipeListQuery>;
    writeAsync: Mock<RecipeListQueryState['writeAsync']>;
    routedFacade: RecipeListFacade;
} {
    const current = signal(createRecipeListQuery(2, { search: 'soup' }, 'mine'));
    const changes = new Subject<RecipeListQuery>();
    const writeAsync = vi.fn<RecipeListQueryState['writeAsync']>().mockResolvedValue(true);
    const queryState: RecipeListQueryState = {
        initial: current(),
        current,
        changes,
        isCurrent: query => recipeListQueryKey(query) === recipeListQueryKey(current()),
        writeAsync,
    };
    const routeScope = createEnvironmentInjector(
        [RecipeListFacade, { provide: RECIPE_LIST_QUERY_STATE, useValue: queryState }],
        TestBed.inject(EnvironmentInjector),
    );
    onTestFinished(() => {
        routeScope.destroy();
    });
    return { routedFacade: routeScope.get(RecipeListFacade), current, changes, writeAsync };
}

describe('RecipeListFacade deletion and favorite reconciliation', () => {
    it('refreshes the same filtered page after deletion when it still exists', () => {
        const { routedFacade } = createRoutedList();
        const complete = vi.fn();
        recipeService.queryOverview.mockReturnValueOnce(
            of({
                allRecipes: { data: [recipe], page: 2, limit: PAGE_LIMIT, totalPages: 2, totalItems: 13 },
                recentItems: [],
                favoriteItems: [],
                favoriteTotalCount: 0,
            }),
        );
        routedFacade.deleteRecipe(recipe, 'soup', 'mine').subscribe({ complete });

        expect(complete).toHaveBeenCalledOnce();

        expect(recipeService.queryOverview).toHaveBeenCalledOnce();
        expect(recipeService.queryOverview.mock.lastCall?.[0]).toMatchObject({
            page: 2,
            filters: { search: 'soup' },
            includePublic: false,
        });
    });

    it('reconciles a picker mutation while the latest catalog read is still pending', () => {
        const stale = new Subject<RecipeOverview>();
        const current = new Subject<RecipeOverview>();
        recipeService.queryOverview.mockReturnValueOnce(stale).mockReturnValueOnce(current);
        const olderRead = facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine');
        facade.loadRecipes(1, PAGE_LIMIT, { search: 'soup' }, 'mine').subscribe();
        olderRead.subscribe();

        stale.complete();
        facade.removePickerFavorite(createFavoriteRecipe()).subscribe();

        expect(favoriteRecipeService.getPage).toHaveBeenCalledOnce();
        expect(facade.recipeData.isLoading()).toBe(true);
        current.complete();
        expect(facade.recipeData.isLoading()).toBe(false);
    });
});

describe('RecipeListFacade competing requests', () => {
    it('supersedes a queued view read with the awaited deletion refresh', () => {
        const refresh = new Subject<RecipeOverview>();
        const refreshRequestId = 42;
        const complete = vi.fn();
        const replacement = { ...recipe, id: entityId<'recipe'>('replacement'), name: 'Refreshed recipe' };
        recipeService.queryOverview.mockImplementationOnce((_query: unknown, context: HttpContext) => {
            context.get(DEVELOPMENT_REQUEST_SCOPE)?.(refreshRequestId);
            return refresh;
        });

        facade.requestView({ page: 2, limit: PAGE_LIMIT, filters: { search: 'obsolete' }, scope: 'recent' });
        expect(recipeService.queryOverview).not.toHaveBeenCalled();
        facade.deleteRecipe(recipe, 'soup', 'mine').subscribe({ complete });
        const refreshRevision = facade.requestProvenance().queryRevision;
        TestBed.tick();

        expect(recipeService.deleteById).toHaveBeenCalledExactlyOnceWith(recipe.id);
        expect(recipeService.queryOverview).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ page: 1, filters: { search: 'soup' }, includePublic: false }),
            expect.any(HttpContext),
        );
        expect(refresh.observed).toBe(true);
        expect(facade.recipeData.isLoading()).toBe(true);
        expect(facade.isDeleting()).toBe(true);
        expect(complete).not.toHaveBeenCalled();

        refresh.next({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: { data: [replacement], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 1 },
        });
        refresh.complete();
        TestBed.tick();

        expect(facade.recipeData.items()).toEqual([replacement]);
        expect(facade.recipeData.isLoading()).toBe(false);
        expect(facade.isDeleting()).toBe(false);
        expect(complete).toHaveBeenCalledOnce();
        expect(facade.requestProvenance()).toEqual({
            queryRevision: refreshRevision,
            lastAppliedQueryRevision: refreshRevision,
            lastAppliedRequestId: refreshRequestId,
        });
    });

    it('cancels initial load when search starts and preserves newer results', () => {
        const initial = new Subject<unknown>();
        const search = new Subject<unknown>();
        recipeService.queryOverview.mockReturnValueOnce(initial).mockReturnValueOnce(search);
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        facade.loadRecipes(1, PAGE_LIMIT, { search: 'rice' }, 'mine').subscribe();
        expect(initial.observed).toBe(false);
        search.next({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 2,
            allRecipes: { data: [{ ...recipe, name: 'Rice' }], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 1 },
        });
        search.complete();
        initial.next({ allRecipes: { data: [recipe] } });
        expect(requiredItem(facade.recipeData.items(), 0).name).toBe('Rice');
        expect(facade.favoriteTotalCount()).toBe(2);
    });

    it('cancels page requests on scope destruction', () => {
        const pending = new Subject<unknown>();
        recipeService.queryOverview.mockReturnValue(pending);
        facade.loadRecipes(2, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(pending.observed).toBe(true);
        TestBed.resetTestingModule();
        expect(pending.observed).toBe(false);
    });
});

describe('RecipeListFacade edge cases', () => {
    it.each([false, true])('reports favorite mutation errors without changing state and permits retry: %s', async isFavorite => {
        const item = { ...recipe, isFavorite, favoriteRecipeId: entityId<'favorite-recipe'>('favorite-1') };
        facade.recipeData.setData({ data: [item], page: 1, limit: PAGE_LIMIT, totalPages: 1, totalItems: 1 });
        const mutation = isFavorite ? favoriteRecipeService.remove : favoriteRecipeService.add;
        mutation.mockReturnValueOnce(throwError(() => new Error('offline')));
        await firstValueFrom(facade.toggleRecipeFavorite(item));
        expect(requiredItem(facade.recipeData.items(), 0).isFavorite).toBe(isFavorite);
        expect(facade.favoriteLoadingIds().size).toBe(0);
        expect(toastService.error).toHaveBeenCalledTimes(1);
        await firstValueFrom(facade.toggleRecipeFavorite(item));
        expect(requiredItem(facade.recipeData.items(), 0).isFavorite).toBe(!isFavorite);
    });

    it('blocks duplicate favorite mutations while one is pending', () => {
        const pending = new Subject<FavoriteRecipe>();
        favoriteRecipeService.add.mockReturnValue(pending);
        facade.toggleRecipeFavorite(recipe).subscribe();
        facade.toggleRecipeFavorite(recipe).subscribe();
        expect(favoriteRecipeService.add).toHaveBeenCalledTimes(1);
        pending.next(createFavoriteRecipe());
        pending.complete();
        expect(facade.favoriteLoadingIds().size).toBe(0);
    });

    it.each([{ isOwnedByCurrentUser: false }, { usageCount: 1 }])('does not delete a protected recipe: %s', async overrides => {
        await firstValueFrom(
            facade.deleteRecipe({ ...recipe, ...overrides, id: recipe.id, createdAt: utcInstant(recipe.createdAt) }, null, 'mine'),
        );
        expect(recipeService.deleteById).not.toHaveBeenCalled();
    });
});

describe('RecipeListFacade catalogue and search', () => {
    it('reserves the recent row only for an unfiltered first page while recipes are loading', () => {
        recipeService.queryOverview.mockReturnValue(new Subject<RecipeOverview>());
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.canShowRecentSection()).toBe(true);
        expect(facade.showRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, { search: 'rice' }, 'mine').subscribe();
        expect(facade.canShowRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, { hasImage: false }, 'mine').subscribe();
        expect(facade.canShowRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, {}, 'favorites').subscribe();
        expect(facade.canShowRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, {}, 'recent').subscribe();
        expect(facade.canShowRecentSection()).toBe(false);
        facade.loadRecipes(2, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.canShowRecentSection()).toBe(false);
    });

    it('preserves recent recipes in the catalogue and exposes search results after search', () => {
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.showRecentSection()).toBe(true);
        expect(facade.allRecipesSectionItems()).toEqual([recipe]);
        expect(facade.hasVisibleRecipes()).toBe(true);
        expect(facade.allRecipesSectionLabelKey()).toBe('RECIPE_LIST.ALL_RECIPES');
        facade.loadRecipes(1, PAGE_LIMIT, { search: 'rice' }, 'mine').subscribe();
        expect(facade.showRecentSection()).toBe(false);
        expect(facade.allRecipesSectionItems()).toEqual([recipe]);
        expect(facade.allRecipesSectionLabelKey()).toBe('RECIPE_LIST.SEARCH_RESULTS');
    });

    it('shows shortcuts only on the default first page and restores them after filtering', () => {
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'mine').subscribe();
        recipeService.queryOverview.mockReturnValueOnce(new Subject<RecipeOverview>());
        facade.loadRecipes(2, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.showRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, { hasImage: false }, 'mine').subscribe();
        expect(facade.showRecentSection()).toBe(false);
        facade.loadInitialOverview(1, PAGE_LIMIT, {}, 'favorites').subscribe();
        expect(facade.showRecentSection()).toBe(false);
        facade.loadRecipes(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.showRecentSection()).toBe(true);
        expect(facade.allRecipesSectionItems()).toEqual([recipe]);
        expect(recipeService.queryOverview).toHaveBeenLastCalledWith(expect.objectContaining({ recentLimit: 2 }), expect.any(HttpContext));
    });

    it('clears stale results on a page error and recovers on retry', () => {
        recipeService.queryOverview.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.loadRecipes(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.hasVisibleRecipes()).toBe(false);
        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
        facade.loadRecipes(1, PAGE_LIMIT, {}, 'mine').subscribe();
        expect(facade.errorKey()).toBeNull();
        expect(facade.hasVisibleRecipes()).toBe(true);
    });

    it.each([{ category: 'Soup' }, { maxTotalTime: 0 }, { caloriesFrom: 0 }, { caloriesTo: 0 }, { hasImage: false }])(
        'preserves meaningful falsy filters: %s',
        filters => {
            expect(facade.hasActiveFilters(filters)).toBe(true);
        },
    );

    it('distinguishes blank search and filters from active ones', () => {
        expect(facade.hasActiveFilters({ category: '  ' })).toBe(false);
        expect(facade.hasActiveFilters({})).toBe(false);
        expect(facade.hasSearch(null)).toBe(false);
        expect(facade.hasSearch(' ')).toBe(false);
        expect(facade.hasSearch('Rice')).toBe(true);
    });

    it.each(['Edit', 'Duplicate'] as const)('routes the %s result to the correct recipe', async action => {
        await facade.handleDetailActionAsync(new RecipeDetailActionResult('new-id', action), recipe, null, 'mine');
        expect(
            action === 'Edit' ? navigationService.navigateToRecipeEditAsync : navigationService.navigateToRecipeCopyAsync,
        ).toHaveBeenCalledWith(recipe.id);
    });
});

describe('RecipeListFacade route failures', () => {
    it.each(['cancelled', 'rejected'])('settles loading when last-page recovery is %s', async outcome => {
        const { routedFacade, current, writeAsync } = createRoutedList();
        if (outcome === 'cancelled') {
            writeAsync.mockResolvedValueOnce(false);
        } else {
            writeAsync.mockRejectedValueOnce(new Error('Navigation failed'));
        }
        recipeService.queryOverview.mockReturnValueOnce(
            of({
                ...recipeOverviewWithFavoriteCount(0),
                allRecipes: { data: [], page: 2, limit: PAGE_LIMIT, totalPages: 1, totalItems: 1 },
            }),
        );

        await firstValueFrom(routedFacade.loadRecipes(2, PAGE_LIMIT, { search: 'soup' }, 'mine'));

        expect(writeAsync).toHaveBeenCalledExactlyOnceWith({ ...current(), page: 1 }, { replaceUrl: true });
        expect(routedFacade.recipeData.isLoading()).toBe(false);
        expect(routedFacade.errorKey()).toBe(outcome === 'rejected' ? 'ERRORS.LOAD_FAILED_TITLE' : null);
    });

    it('refreshes the current selection when a stale edit is refused without leaving the list', () => {
        const { routedFacade, current, writeAsync } = createRoutedList();
        const request = vi.spyOn(routedFacade, 'requestView').mockImplementation(() => undefined);
        navigationService.refreshRequested.next();
        expect(request).toHaveBeenCalledExactlyOnceWith({
            page: current().page,
            limit: routedFacade.pageSize,
            filters: expect.objectContaining({ search: current().search }) as unknown,
            scope: current().scope,
        });
        expect(writeAsync).not.toHaveBeenCalled();
    });

    it('ignores failure of an older navigation after a new search is requested', async () => {
        const { routedFacade, writeAsync } = createRoutedList();
        const superseded = Promise.reject<boolean>(new Error('Superseded'));
        writeAsync.mockReturnValueOnce(superseded);

        routedFacade.loadRecipes(1, PAGE_LIMIT, { search: 'rice' }, 'mine').subscribe();
        routedFacade.loadRecipes(1, PAGE_LIMIT, { search: 'salad' }, 'mine').subscribe();
        await expect(superseded).rejects.toThrow('Superseded');

        expect(writeAsync).toHaveBeenCalledTimes(2);
        expect(routedFacade.errorKey()).toBeNull();
    });
});

describe('RecipeListFacade recovery and navigation', () => {
    it('recovers to the last available page after the catalogue shrinks', () => {
        const stalePage = 3;
        recipeService.queryOverview
            .mockReturnValueOnce(
                of({
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                    allRecipes: { data: [], page: stalePage, limit: PAGE_LIMIT, totalPages: 2, totalItems: 11 },
                }),
            )
            .mockReturnValueOnce(
                of({
                    recentItems: [],
                    favoriteItems: [],
                    favoriteTotalCount: 0,
                    allRecipes: { data: [recipe], page: 2, limit: PAGE_LIMIT, totalPages: 2, totalItems: 11 },
                }),
            );

        facade.loadRecipes(stalePage, PAGE_LIMIT, { search: 'Rice' }, 'mine').subscribe();
        TestBed.tick();

        expect(recipeService.queryOverview).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({ page: stalePage }),
            expect.any(HttpContext),
        );
        expect(recipeService.queryOverview).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2 }), expect.any(HttpContext));
        expect(recipeService.queryOverview).toHaveBeenCalledTimes(2);
        expect(facade.currentPageIndex()).toBe(1);
        expect(facade.recipeData.items()).toEqual([recipe]);
        expect(facade.recipeData.isLoading()).toBe(false);
    });

    it('retains the requested later page after loading fails', () => {
        recipeService.queryOverview.mockReturnValueOnce(throwError(() => new Error('offline')));

        facade.loadRecipes(2, PAGE_LIMIT, {}, 'mine').subscribe();

        expect(facade.currentPageIndex()).toBe(1);
        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
        expect(facade.recipeData.isLoading()).toBe(false);
    });

    it.each([false, true])('resets the retry page when a new first-page query fails: filtered=%s', filtered => {
        recipeService.queryOverview.mockReturnValueOnce(new Subject<RecipeOverview>());
        facade.loadRecipes(2, PAGE_LIMIT, {}, 'mine').subscribe();
        recipeService.queryOverview.mockReturnValueOnce(throwError(() => new Error('offline')));

        facade.loadRecipes(1, PAGE_LIMIT, filtered ? { search: 'Rice', hasImage: false } : {}, 'mine').subscribe();

        expect(facade.currentPageIndex()).toBe(0);
        expect(facade.errorKey()).toBe('ERRORS.LOAD_FAILED_TITLE');
    });

    it('preserves favorite count after refresh failure and releases loading state', async () => {
        facade.favoriteTotalCount.set(2);
        favoriteRecipeService.getPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        await firstValueFrom(facade.loadFavorites());
        expect(facade.favoriteTotalCount()).toBe(2);
        expect(facade.isFavoritesLoadingMore()).toBe(false);
    });

    it('does not add a meal when recipe resolution fails', async () => {
        recipeService.getById.mockReturnValueOnce(throwError(() => new Error('offline')));
        expect(await firstValueFrom(facade.addFavoriteToMeal(createFavoriteRecipe()))).toBe(false);
        expect(quickMealService.addRecipe).not.toHaveBeenCalled();
        expect(await firstValueFrom(facade.getFavoriteRecipe(createFavoriteRecipe()))).toEqual(recipe);
    });

    it('opens filters with current values and returns cancellation unchanged', async () => {
        const dialogs = TestBed.inject(FdUiDialogService);
        const dialog = { afterClosed: (): Observable<null> => of(null) };
        const open = vi.spyOn(dialogs, 'open').mockReturnValue(dialog as ReturnType<FdUiDialogService['open']>);
        const filters = {
            scope: 'mine' as const,
            sortBy: 'newest' as const,
            category: 'Soup',
            maxTotalTime: null,
            caloriesFrom: null,
            caloriesTo: null,
            hasImage: false,
        };
        expect(await firstValueFrom(facade.openFilters(filters))).toBeNull();
        expect(open).toHaveBeenCalledWith(expect.anything(), { preset: 'form', data: filters });
        await facade.navigateToAddRecipeAsync();
        expect(navigationService.navigateToRecipeAddAsync).toHaveBeenCalledTimes(1);
    });
});

describe('Filtered collection after unpinning', () => {
    it('requests the same filtered page when removing a favorite', async () => {
        const { routedFacade, current } = createRoutedList();
        current.set(createRecipeListQuery(2, { search: 'soup' }, 'favorites'));
        const item = { ...recipe, isFavorite: true, favoriteRecipeId: entityId<'favorite-recipe'>('favorite-1') };
        routedFacade.recipeData.setData({ data: [item], page: 2, limit: PAGE_LIMIT, totalPages: 2, totalItems: PAGE_LIMIT + 1 });
        const request = vi.spyOn(routedFacade, 'requestView');
        await firstValueFrom(routedFacade.toggleRecipeFavorite(item));
        expect(request.mock.calls.at(-1)?.[0]).toMatchObject({ scope: 'favorites', page: 2, filters: { search: 'soup' } });
    });
});
