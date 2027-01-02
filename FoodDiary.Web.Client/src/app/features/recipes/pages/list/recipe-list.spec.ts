import { Location } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { EMPTY, firstValueFrom, type Observable, of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { AuthService } from '../../../../services/auth.service';
import { DEVELOPMENT_SCREENS, type DevelopmentScreen } from '../../../../shared/development/development-tools';
import { RequestPagedData } from '../../../../shared/lib/request-paged-data';
import { type FavoriteRecipe, type Recipe, type RecipeFilters, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { RecipeDetailActionResult } from '../../components/detail/recipe-detail-lib/recipe-detail.types';
import {
    RecipeFavoritesPickerComponent,
    type RecipeFavoritesPickerData,
} from '../../dialogs/recipe-favorites-picker/recipe-favorites-picker';
import { RecipeListRouteStateFacade } from '../../lib/list/recipe-list-route-state.facade';
import { RecipeListFacade } from '../../lib/recipe-list.facade';
import { RecipeListComponent } from './recipe-list';

const PAGE_SIZE = 12;
const SECOND_PAGE_INDEX = 1;
const SECOND_PAGE = 2;
const ZERO_DEBOUNCE_MS = 0;

let facade: RecipeListFacadeMock;
let dialogService: { open: ReturnType<typeof vi.fn> };
let isMobile: ReturnType<typeof signal<boolean>>;

beforeEach(() => {
    facade = createRecipeListFacadeMock();
    dialogService = { open: vi.fn().mockReturnValue({ afterClosed: (): Observable<never> => EMPTY }) };
    isMobile = signal(false);

    TestBed.configureTestingModule({
        imports: [RecipeListComponent],
        providers: [
            provideTranslateTesting({ lang: 'en', fallbackLang: 'en' }),
            { provide: AuthService, useValue: { isAuthenticated: signal(true) } },
            { provide: ViewportService, useValue: { isMobile } },
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: ZERO_DEBOUNCE_MS },
        ],
    });
    TestBed.overrideComponent(RecipeListComponent, {
        set: {
            providers: [
                { provide: RecipeListFacade, useValue: facade },
                RecipeListRouteStateFacade,
                { provide: FdUiDialogService, useValue: dialogService },
            ],
        },
    });
});

describe('RecipeListComponent initial loading and filters', () => {
    it('loads initial overview on creation', () => {
        setupComponent();

        expect(facade.requestView).toHaveBeenCalledExactlyOnceWith({
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            scope: 'mine',
            initial: true,
        });
    });

    it('opens the full favorite collection on page one', () => {
        const { component } = setupComponent();
        component['setScope']('favorites');
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            scope: 'favorites',
        });
    });
    it('keeps the selected collection when opening filters and sorting', () => {
        const { component } = setupComponent();
        component['setScope']('recent');
        component['setSort']('fastest');
        component['openFilters']();
        expect(facade.openFilters).toHaveBeenCalledWith(expect.objectContaining({ scope: 'recent', sortBy: 'fastest' }));
        expect(facade.requestView).toHaveBeenLastCalledWith(
            expect.objectContaining({ scope: 'recent', filters: { ...emptyRecipeFilters(), sortBy: 'fastest' } }),
        );
    });
});
describe('RecipeListComponent detail actions', () => {
    it('ignores detail actions after the list is destroyed', async () => {
        const { fixture, component } = setupComponent();
        const closed = new Subject<RecipeDetailActionResult>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => closed });
        await component['openRecipeAsync'](createRecipe());
        expect(dialogService.open).toHaveBeenCalledOnce();
        facade.requestView.mockClear();

        fixture.destroy();
        closed.next(new RecipeDetailActionResult('recipe-1', 'Edit'));

        expect(facade.requestView).not.toHaveBeenCalled();
        expect(facade.handleDetailActionAsync).not.toHaveBeenCalled();
    });

    it.each(['scope', 'page', 'search', 'history', 'destroy'])('ignores a pending recipe after a change to %s', async change => {
        const { fixture, component } = setupComponent();
        fixture.detectChanges();
        const recipe = createRecipe();
        const pending = new Subject<Recipe>();
        facade.getRecipeDetailAsync.mockReturnValueOnce(firstValueFrom(pending));
        const opening = component['openRecipeAsync'](recipe);
        const request = facade.getRecipeDetailAsync.mock.calls[0]?.[1] as AbortSignal;
        if (change === 'scope') {
            component['setScope']('favorites');
        }
        if (change === 'page') {
            component['requestPage'](2);
        }
        if (change === 'history') {
            component['searchModel'].update(query => ({ ...query, category: 'soups' }));
        }
        if (change === 'search') {
            component['searchForm'].search().value.set('rice');
        }
        if (change === 'destroy') {
            fixture.destroy();
        } else {
            fixture.detectChanges();
        }
        expect(request.aborted).toBe(true);
        pending.next(recipe);
        await opening;
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('opens current usage state instead of a stale list snapshot', async () => {
        const { component } = setupComponent();
        const recipe = createRecipe();
        const currentRecipe = { ...recipe, usageCount: 1 };
        facade.getRecipeDetailAsync.mockResolvedValue(currentRecipe);

        await component['openRecipeAsync'](recipe);

        expect(facade.getRecipeDetailAsync).toHaveBeenCalledWith(recipe.id, expect.any(AbortSignal));
        expect(dialogService.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ data: expect.objectContaining(currentRecipe) as unknown }),
        );
    });
});

describe.each([
    ['openPlan', 'MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED'],
    ['openWeight', 'RECIPE_DETAIL.EDIT_LOAD_ERROR'],
] as const)('Recipe card %s', (action, errorKey) => {
    it('prevents simultaneous opens and releases the action on cancellation', async () => {
        const { component } = setupComponent();
        const { id } = createRecipe();
        const closed = new Subject<undefined>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => closed });
        await component[action](id);
        await component[action](id);
        expect(dialogService.open).toHaveBeenCalledOnce();
        closed.next(undefined);
        closed.complete();
        expect(facade.requestView).toHaveBeenCalledOnce();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(action === 'openWeight' ? true : { id: 'plan-1', day: 3 }) });
        await component[action](id);
        expect(facade.requestView).toHaveBeenCalledTimes(2);
    });
    it('does not open a late dialog after leaving the list', async () => {
        const { component, fixture } = setupComponent();
        const loading = component[action](createRecipe().id);
        fixture.destroy();
        await loading;
        expect(dialogService.open).not.toHaveBeenCalled();
    });
    it.each([true, false])('reports open failure only to an active screen, destroyed=%s', async destroyed => {
        const error = vi.fn();
        TestBed.overrideProvider(FdUiToastService, { useValue: { error } });
        const { component, fixture } = setupComponent();
        dialogService.open.mockImplementationOnce(() => {
            if (destroyed) {
                fixture.destroy();
            }
            throw new Error('Cannot open dialog');
        });
        await component[action](createRecipe().id);
        expect(error.mock.calls).toEqual(destroyed ? [] : [[errorKey]]);
    });
});

describe('RecipeListComponent refresh after recipe actions', () => {
    it('reloads usage after saving from the card and leaves the current page untouched on cancellation', async () => {
        const { component } = setupComponent();
        const recipe = createRecipe();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        await component['openPlan'](recipe.id);
        expect(facade.requestView).toHaveBeenCalledOnce();

        dialogService.open.mockReturnValueOnce({ afterClosed: () => of({ id: 'plan-1', day: 3 }) });
        await component['openPlan'](recipe.id);
        expect(dialogService.open).toHaveBeenCalledTimes(2);
        expect(facade.requestView).toHaveBeenCalledTimes(2);
        expect(facade.requestView).toHaveBeenLastCalledWith({ page: 1, limit: PAGE_SIZE, filters: emptyRecipeFilters(), scope: 'mine' });
    });

    it.each(['FavoriteChanged', 'PlanChanged', 'WeightChanged'] as const)('reloads the overview after %s in details', async action => {
        const { component } = setupComponent({
            detailResult: new RecipeDetailActionResult('recipe-1', action),
        });

        await component['openRecipeAsync'](createRecipe());

        expect(facade.loadFavorites).not.toHaveBeenCalled();
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            scope: 'mine',
        });
    });

    it('delegates edit action from detail dialog to facade', async () => {
        const { component } = setupComponent({
            detailResult: new RecipeDetailActionResult('recipe-1', 'Edit'),
        });
        const recipe = createRecipe();

        await component['openRecipeAsync'](recipe);

        expect(facade.handleDetailActionAsync).toHaveBeenCalledWith(expect.any(RecipeDetailActionResult), recipe, null, 'mine');
    });
});

describe('RecipeListComponent actions', () => {
    it('loads selected page and scrolls to top', () => {
        const { component } = setupComponent();
        const scrollSpy = vi.fn();
        component['container']().nativeElement.scrollIntoView = scrollSpy;

        component['onPageChange'](SECOND_PAGE_INDEX);

        expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: SECOND_PAGE,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            scope: 'mine',
        });
    });

    it('opens a private copy draft without modifying the original', async () => {
        const { component } = setupComponent();
        await component['editAsync'](createRecipe(), true);
        expect(facade.navigateToCopyRecipeAsync).toHaveBeenCalledWith('recipe-1');
    });
});

type SetupOptions = { detailResult?: RecipeDetailActionResult; filterResult?: { sortBy: string } | null };

function setupComponent(options: SetupOptions = {}): { fixture: ComponentFixture<RecipeListComponent>; component: RecipeListComponent } {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    facade.openFilters.mockReturnValue(of(options.filterResult ?? null));
    dialogService.open.mockImplementation((_component: unknown, config: { data?: unknown }): { afterClosed: () => Observable<unknown> } => {
        if (config.data !== undefined && 'onlyMine' in (config.data as Record<string, unknown>)) {
            return { afterClosed: () => of(options.filterResult ?? null) };
        }

        return { afterClosed: () => (options.detailResult === undefined ? EMPTY : of(options.detailResult)) };
    });

    const fixture = TestBed.createComponent(RecipeListComponent);
    fixture.detectChanges();

    return { fixture, component: fixture.componentInstance };
}

type RecipeListFacadeMock = Omit<
    RecipeListFacade,
    | 'addFavoriteToMeal'
    | 'addToMeal'
    | 'getFavoriteRecipe'
    | 'getRecipeDetailAsync'
    | 'handleDetailActionAsync'
    | 'hasActiveFilters'
    | 'hasSearch'
    | 'loadFavorites'
    | 'loadInitialOverview'
    | 'loadRecipes'
    | 'navigateToAddRecipeAsync'
    | 'openFilters'
    | 'removeFavorite'
    | 'removePickerFavorite'
    | 'requestView'
    | 'restorePickerFavorite'
    | 'toggleRecipeFavorite'
> & {
    addFavoriteToMeal: ReturnType<typeof vi.fn<RecipeListFacade['addFavoriteToMeal']>>;
    addToMeal: ReturnType<typeof vi.fn>;
    getFavoriteRecipe: ReturnType<typeof vi.fn>;
    getRecipeDetailAsync: ReturnType<typeof vi.fn>;
    handleDetailActionAsync: ReturnType<typeof vi.fn>;
    hasActiveFilters: ReturnType<typeof vi.fn>;
    hasSearch: ReturnType<typeof vi.fn>;
    loadFavorites: ReturnType<typeof vi.fn>;
    navigateToAddRecipeAsync: ReturnType<typeof vi.fn>;
    openFilters: ReturnType<typeof vi.fn>;
    removeFavorite: ReturnType<typeof vi.fn>;
    removePickerFavorite: ReturnType<typeof vi.fn<RecipeListFacade['removePickerFavorite']>>;
    requestView: ReturnType<typeof vi.fn<RecipeListFacade['requestView']>>;
    restorePickerFavorite: ReturnType<typeof vi.fn<RecipeListFacade['restorePickerFavorite']>>;
    toggleRecipeFavorite: ReturnType<typeof vi.fn>;
};

function createRecipeListFacadeMock(): RecipeListFacadeMock {
    const recipeData = new RequestPagedData<Recipe>();
    recipeData.setData({
        data: [createRecipe()],
        page: 1,
        limit: PAGE_SIZE,
        totalPages: 1,
        totalItems: 1,
    });

    return {
        addFavoriteToMeal: vi.fn<RecipeListFacade['addFavoriteToMeal']>().mockReturnValue(of(true)),
        addToMeal: vi.fn(),
        allRecipesSectionItems: signal([createRecipe()]),
        allRecipesSectionLabelKey: signal('RECIPE_LIST.ALL_RECIPES'),
        currentPageIndex: computed(() => recipeData.currentPage - 1),
        errorKey: signal(null),
        favoriteLoadingIds: signal<ReadonlySet<string>>(new Set<string>()),
        favoriteRecipes: signal<FavoriteRecipe[]>([]),
        mineTotalCount: signal(1),
        navigateToCopyRecipeAsync: vi.fn(),
        navigateToEditRecipeAsync: vi.fn(async (id: string) =>
            TestBed.inject(Router).navigate(['/recipes', id, 'edit'], { queryParamsHandling: 'preserve' }),
        ),
        favoriteTotalCount: signal(0),
        getFavoriteRecipe: vi.fn().mockReturnValue(of(createRecipe())),
        getRecipeDetailAsync: vi.fn().mockResolvedValue(createRecipe()),
        handleDetailActionAsync: vi.fn().mockResolvedValue(void 0),
        hasActiveFilters: vi.fn(() => false),
        hasSearch: vi.fn((search: string | null) => search !== null && search.length > 0),
        isQueryActive: vi.fn().mockReturnValue(false),
        hasVisibleRecipes: computed(() => recipeData.items().length > 0),
        isDeleting: signal(false),
        isFavoritesLoadingMore: signal(false),
        loadFavorites: vi.fn().mockReturnValue(of(void 0)),
        navigateToAddRecipeAsync: vi.fn().mockResolvedValue(true),
        openFilters: vi.fn().mockReturnValue(of(null)),
        pageSize: PAGE_SIZE,
        recipeData,
        recentRecipes: signal<Recipe[]>([]),
        removeFavorite: vi.fn().mockReturnValue(of(void 0)),
        removePickerFavorite: vi.fn<RecipeListFacade['removePickerFavorite']>().mockReturnValue(of(true)),
        requestProvenance: signal(null),
        requestView: vi.fn<RecipeListFacade['requestView']>(),
        restorePickerFavorite: vi.fn<RecipeListFacade['restorePickerFavorite']>().mockReturnValue(of(false)),
        canShowRecentSection: signal(true),
        showRecentSection: signal(true),
        toggleRecipeFavorite: vi.fn().mockReturnValue(of(void 0)),
    } as unknown as RecipeListFacadeMock;
}

function createRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        servings: 1,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        imageUrl: null,
        steps: [],
        ...overrides,
    };
}

function createFavoriteRecipe(): FavoriteRecipe {
    return {
        id: entityId<'favorite-recipe'>('favorite-1'),
        recipeId: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        recipeName: 'Recipe',
        servings: 1,
        totalTimeMinutes: null,
        ingredientCount: 0,
    };
}

function emptyRecipeFilters(): RecipeFilters & { sortBy: 'newest' } {
    return {
        search: null,
        sortBy: 'newest',
        category: null,
        maxTotalTime: null,
        caloriesFrom: null,
        caloriesTo: null,
        hasImage: null,
    };
}

describe('RecipeListComponent search and recovery', () => {
    it('uses the latest search and reloads the first page when cleared', async () => {
        const { component } = setupComponent();
        component['searchForm'].search().value.set('Rice');
        TestBed.tick();
        await vi.waitUntil(() => facade.requestView.mock.calls.length > 1);
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: 'Rice' },
            scope: 'mine',
        });
        const nextRequest = facade.requestView.mock.calls.length + 1;
        component['clearSearch']();
        TestBed.tick();
        await vi.waitUntil(() => facade.requestView.mock.calls.length >= nextRequest);
        expect(component['searchModel']().search).toBe('');
        expect(facade.requestView).toHaveBeenNthCalledWith(nextRequest, {
            page: 1,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: '' },
            scope: 'mine',
        });
    });

    it('does not reload when the filter dialog is cancelled', () => {
        const { component } = setupComponent();
        component['openFilters']();
        expect(facade.requestView).toHaveBeenCalledTimes(1);
    });

    it('retries loading and delegates new recipe navigation', async () => {
        const { component } = setupComponent();
        component['retryLoad']();
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            scope: 'mine',
        });
        await component['onAddRecipeClickAsync']();
        expect(facade.navigateToAddRecipeAsync).toHaveBeenCalledTimes(1);
    });

    it('retries the requested page with the current search and filters', () => {
        const { component } = setupComponent();
        facade.recipeData.setData({
            data: [createRecipe()],
            page: SECOND_PAGE,
            limit: PAGE_SIZE,
            totalItems: PAGE_SIZE + 1,
            totalPages: SECOND_PAGE,
        });
        component['searchModel'].update(model => ({ ...model, search: 'Rice', scope: 'mine', hasImage: false }));

        component['retryLoad']();

        expect(facade.requestView).toHaveBeenCalledTimes(2);
        expect(facade.requestView).toHaveBeenNthCalledWith(1, expect.objectContaining({ initial: true }));
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: SECOND_PAGE,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: 'Rice', hasImage: false },
            scope: 'mine',
        });
    });
});

describe('RecipeListComponent favorite actions', () => {
    it('keeps search in the mobile toolbar and delegates favorite actions', () => {
        isMobile.set(true);
        const { component, fixture } = setupComponent();
        expect((fixture.nativeElement as HTMLElement).querySelector('.recipe-search-row input')).toBeInstanceOf(HTMLInputElement);
        component['onRecipeFavoriteToggle'](createRecipe());
        expect(facade.toggleRecipeFavorite).toHaveBeenCalledWith(createRecipe());
    });
});

it('updates empty collection state through positive, zero and positive result totals', () => {
    const { component } = setupComponent();
    expect(component['isEmptyState']()).toBe(false);
    facade.recipeData.setData({ data: [], page: 1, limit: PAGE_SIZE, totalItems: 0, totalPages: 0 });
    expect(component['isEmptyState']()).toBe(true);
    facade.recipeData.setData({ data: [createRecipe()], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 });
    expect(component['isEmptyState']()).toBe(false);
});

it('names the pinned create button even when only its icon fits', () => {
    isMobile.set(true);
    const { fixture } = setupComponent();
    const header = (fixture.nativeElement as HTMLElement).querySelector('.fd-page-header__actions');
    const button = header?.querySelector('[data-tour-id="recipe-list-actions"] button');
    expect(button?.getAttribute('aria-label')).toBe('RECIPE_LIST.ADD_RECIPE_BUTTON');
    expect(header?.querySelector('fd-header-actions-overflow [data-tour-id="recipe-list-actions"]')).toBeNull();
});

describe('RecipeListComponent presentation state', () => {
    it('distinguishes an empty collection from an empty search result', () => {
        const { component } = setupComponent();
        facade.recipeData.setData({ data: [], page: 1, limit: PAGE_SIZE, totalItems: 0, totalPages: 0 });
        expect(component['emptyState']()).toBe('mine');
        component['searchForm'].search().value.set('Rice');
        expect(component['emptyState']()).toBe('no-results');
        expect(component['pageIndex']()).toBe(0);
    });

    it('maps cover images and provides placeholders for absent images', () => {
        const { component } = setupComponent();
        facade.recentRecipes.set([createRecipe({ imageUrl: '/cover.jpg' })]);
        expect(requiredItem(component['recentRecipeItems'](), 0).imageUrl).toBe('/cover.jpg');
        expect(requiredItem(component['allRecipeItems'](), 0).imageUrl).toBeUndefined();
    });

    it('shows applied filters and removes only the selected constraint while preserving the search', () => {
        const { component } = setupComponent();
        component['searchModel'].update(model => ({
            ...model,
            search: 'Rice',
            scope: 'mine',
            category: 'soups',
            maxTotalTime: 0,
            caloriesFrom: 0,
            caloriesTo: 120,
            hasImage: false,
        }));
        expect(component['activeFilterChips']().map(chip => chip.id)).toEqual([
            'category',
            'maxTotalTime',
            'caloriesFrom',
            'caloriesTo',
            'hasImage',
        ]);
        component['removeFilter']('caloriesFrom');
        expect(component['searchModel']()).toMatchObject({
            search: 'Rice',
            category: 'soups',
            caloriesFrom: null,
            caloriesTo: 120,
            hasImage: false,
        });
        expect(component['activeFilterChips']().map(chip => chip.id)).not.toContain('caloriesFrom');
        component['resetFilters']();
        expect(component['searchModel']()).toMatchObject({
            search: 'Rice',
            scope: 'mine',
            category: null,
            caloriesTo: null,
            hasImage: null,
        });
        expect(component['activeFilterChips']()).toEqual([]);
        expect(facade.requestView).toHaveBeenLastCalledWith({
            page: 1,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: 'Rice' },
            scope: 'mine',
        });
    });

    it('does not reload when filters are unchanged', () => {
        const { component } = setupComponent();
        facade.openFilters.mockReturnValue(
            of({ sortBy: 'newest', category: null, maxTotalTime: null, caloriesFrom: null, caloriesTo: null, hasImage: null }),
        );
        component['openFilters']();
        expect(facade.requestView).toHaveBeenCalledTimes(1);
    });

    it('opens the favorites picker lazily without querying every favorite', () => {
        const { component } = setupComponent();
        component['toggleFavorites']();
        expect(dialogService.open).toHaveBeenCalledTimes(1);
        expect(facade.loadFavorites).not.toHaveBeenCalled();
    });
});

describe('RecipeListComponent rendered catalogue', () => {
    it('opens the favorites picker from favorite management and delegates its three operations', async () => {
        const savedCount = 3;
        facade.favoriteTotalCount.set(savedCount);
        const { fixture } = setupComponent();
        fixture.componentInstance['setScope']('favorites');
        fixture.detectChanges();
        const button = recipeListButton(fixture, '.recipe-favorites button');
        expect(button.textContent).toContain('RECIPE_LIST.MANAGE_FAVORITES');
        button.click();

        expect(dialogService.open).toHaveBeenCalledTimes(1);
        expect(requiredItem(dialogService.open.mock.calls, 0)[0]).toBe(RecipeFavoritesPickerComponent);
        const { data } = requiredItem(dialogService.open.mock.calls, 0)[1] as { data: RecipeFavoritesPickerData };
        const favorite = createFavoriteRecipe();
        expect(await firstValueFrom(data.repeat(favorite))).toBe(true);
        expect(await firstValueFrom(data.remove(favorite))).toBe(true);
        expect(await firstValueFrom(data.restore(favorite))).toBe(false);
        expect(facade.addFavoriteToMeal).toHaveBeenCalledExactlyOnceWith(favorite);
        expect(facade.removePickerFavorite).toHaveBeenCalledExactlyOnceWith(favorite);
        expect(facade.restorePickerFavorite).toHaveBeenCalledExactlyOnceWith(favorite);
        expect(facade.loadFavorites).not.toHaveBeenCalled();
    });

    it('refreshes the clicked card before opening it and stays on the list if it is unavailable', async () => {
        facade.getRecipeDetailAsync.mockResolvedValueOnce(null);
        const { fixture } = setupComponent();
        recipeListButton(fixture, 'button[aria-label="Recipe"]').click();
        await fixture.whenStable();
        await vi.dynamicImportSettled();

        expect(facade.getRecipeDetailAsync).toHaveBeenCalledExactlyOnceWith('recipe-1', expect.any(AbortSignal));
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(recipeListButton(fixture, 'button[aria-label="Recipe"]').isConnected).toBe(true);
    });

    it('keeps results in place when detail closes without an action', async () => {
        const { component } = setupComponent();
        dialogService.open.mockReturnValue({ afterClosed: () => of(undefined) });
        await component['openRecipeAsync'](createRecipe());
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.requestView).toHaveBeenCalledOnce();
        expect(facade.handleDetailActionAsync).not.toHaveBeenCalled();
    });
    it('starts the recipe tour from the help button', () => {
        const { fixture } = setupComponent();
        const start = vi.spyOn(TestBed.inject(FdTourService), 'start').mockReturnValue(true);
        recipeListButton(fixture, '[data-tour-id="recipe-list-tour-help"] button').click();

        expect(start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'recipe-list' }), { force: true });
    });
});

@Component({ template: 'Recipe editor' })
class RecipeEditTestPage {}

it('publishes the visible recipes and routes only known recipe IDs from the development screen', async () => {
    const detach = vi.fn();
    const attach = vi.fn<(screen: DevelopmentScreen) => () => void>().mockReturnValue(detach);
    TestBed.configureTestingModule({
        providers: [
            provideRouter(
                [
                    { path: 'recipes', component: RecipeListComponent },
                    { path: 'recipes/:id/edit', component: RecipeEditTestPage },
                ],
                withComponentInputBinding(),
            ),
            { provide: DEVELOPMENT_SCREENS, useValue: { attach } },
        ],
    });
    const harness = await RouterTestingHarness.create('/recipes');
    const screen = requiredItem(attach.mock.calls, 0)[0];
    if (screen.setFiltersAsync === undefined || screen.openEntityAsync === undefined) {
        throw new Error('Recipe list development screen lost its filters or edit action');
    }
    expect(screen.kind).toBe('recipe-list');
    expect(screen.read()).toMatchObject({ totalItems: 1, items: [{ id: 'recipe-1', name: 'Recipe', servings: 1 }] });

    await screen.setFiltersAsync({ search: '  Soup  ', scope: 'favorites', category: 'soups', hasImage: false });
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'Soup', scope: 'favorites', category: 'soups', hasImage: 'false' });
    await expect(screen.openEntityAsync('outside-list')).rejects.toThrow('ID is not in the current recipe list.');
    expect(router.url).toMatch(/^\/recipes\?/);

    const requestId = facade.recipeData.begin();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('fd-ui-card [aria-busy="true"] fd-recipe-list-results')).toBeInstanceOf(Element);
    expect(harness.routeNativeElement?.querySelector('fd-page-skeleton')).toBeNull();
    expect(harness.routeNativeElement?.querySelector('button[aria-label="Recipe"]')).toBeInstanceOf(Element);
    await expect(screen.openEntityAsync('recipe-1')).rejects.toThrow('ID is not in the current recipe list.');
    expect(router.url).toMatch(/^\/recipes\?/);

    const soup = createRecipe({ id: entityId<'recipe'>('soup-1'), name: 'Soup' });
    facade.recipeData.succeed(requestId, { data: [soup], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 });
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('fd-page-skeleton')).toBeNull();
    expect(screen.read()).toMatchObject({ items: [{ id: 'soup-1', name: 'Soup' }] });
    await expect(screen.openEntityAsync('recipe-1')).rejects.toThrow('ID is not in the current recipe list.');
    await screen.openEntityAsync('soup-1');
    expect(router.url).toContain('/recipes/soup-1/edit?');
    expect(harness.routeNativeElement?.textContent).toContain('Recipe editor');
    expect(detach).toHaveBeenCalledTimes(1);
});

function recipeListButton(fixture: ComponentFixture<RecipeListComponent>, selector: string): HTMLButtonElement {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector);
    if (button === null) {
        throw new Error(`Recipe list button ${selector} was not rendered`);
    }
    return button;
}

describe('Recipe collection transitions', () => {
    it('changes ordering once, then clears both search and filters', () => {
        const { component } = setupComponent({ filterResult: { sortBy: 'fastest' } });
        component['openFilters']();
        expect(component['searchModel']().sortBy).toBe('fastest');
        const count = facade.requestView.mock.calls.length;
        component['setSort']('fastest');
        expect(facade.requestView).toHaveBeenCalledTimes(count);
        component['searchForm'].search().value.set('Soup');
        component['resetSearchAndFilters']();
        expect(component['searchModel']().search).toBe('');
        expect(facade.requestView).toHaveBeenCalledTimes(count + 1);
    });
    it.each([true, false])('changes layout without adding browser history, compact=%s', compact => {
        const { component } = setupComponent();
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        component['setLayout'](compact);
        expect(navigate).toHaveBeenCalledWith([], {
            queryParams: { layout: compact ? 'list' : null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
            scroll: 'manual',
        });
    });
    it('only opens an unused, owned recipe for editing', async () => {
        const { component } = setupComponent();
        vi.mocked(facade.navigateToEditRecipeAsync).mockResolvedValue(undefined);
        await component['editAsync'](createRecipe({ isOwnedByCurrentUser: false }));
        await component['editAsync'](createRecipe({ isOwnedByCurrentUser: true, usageCount: 1 }));
        expect(facade.navigateToEditRecipeAsync).not.toHaveBeenCalled();
        await component['editAsync'](createRecipe({ isOwnedByCurrentUser: true }));
        expect(facade.navigateToEditRecipeAsync).toHaveBeenCalledExactlyOnceWith('recipe-1');
    });
    it('refreshes after a changed favorite count when the picker closes', () => {
        const { component } = setupComponent();
        const closed = new Subject<void>();
        dialogService.open.mockReturnValue({ afterClosed: () => closed });
        component['toggleFavorites']();
        closed.next();
        expect(facade.requestView).toHaveBeenCalledTimes(1);
        facade.favoriteTotalCount.set(1);
        closed.next();
        expect(facade.requestView).toHaveBeenCalledTimes(2);
    });
    it('refreshes a favorite change reported before detail dismissal', async () => {
        const { component } = setupComponent();
        const closed = new Subject<null>();
        dialogService.open.mockReturnValue({ afterClosed: () => closed });
        await component['openRecipeAsync'](createRecipe());
        const config = requiredItem(dialogService.open.mock.calls, 0)[1] as { data: { onFavoriteChange: (changed: boolean) => void } };
        config.data.onFavoriteChange(true);
        closed.next(null);
        expect(facade.requestView).toHaveBeenCalledTimes(2);
    });
    it('restores scroll only after the first successful load', () => {
        TestBed.configureTestingModule({ providers: [provideRouter([])] });
        TestBed.inject(Location).replaceState('/recipes', '', { recipeScroll: 355 });
        facade.recipeData.begin();
        const fixture = TestBed.createComponent(RecipeListComponent);
        const viewport = document.createElement('div');
        viewport.className = 'fd-root__viewport';
        const scroll = vi.fn();
        viewport.scrollTo = scroll;
        viewport.append(fixture.nativeElement as HTMLElement);
        fixture.detectChanges();
        TestBed.tick();
        expect(scroll).not.toHaveBeenCalled();
        facade.recipeData.setData({ data: [createRecipe()], page: 1, limit: PAGE_SIZE, totalPages: 1, totalItems: 1 });
        fixture.detectChanges();
        TestBed.tick();
        expect(scroll).toHaveBeenCalledWith({ top: 355, behavior: 'instant' });
    });
});

it('keeps a pending detail alive when the current filters are re-applied', async () => {
    const { fixture, component } = setupComponent();
    const pending = new Subject<Recipe>();
    facade.getRecipeDetailAsync.mockReturnValueOnce(firstValueFrom(pending));
    const recipe = createRecipe();
    const opening = component['openRecipeAsync'](recipe);
    component['searchModel'].update(query => ({ ...query }));
    fixture.detectChanges();
    const request = facade.getRecipeDetailAsync.mock.calls[0]?.[1] as AbortSignal;
    expect(request.aborted).toBe(false);
    pending.next(recipe);
    await opening;
    expect(dialogService.open).toHaveBeenCalledOnce();
    component['onAddToMeal'](recipe);
    expect(facade.getRecipeDetailAsync).toHaveBeenCalledTimes(2);
    expect(facade.addToMeal).not.toHaveBeenCalled();
});
