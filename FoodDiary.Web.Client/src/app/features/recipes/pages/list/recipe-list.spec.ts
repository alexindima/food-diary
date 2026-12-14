import { Component, computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FdTourService } from 'fd-tour';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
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

const PAGE_SIZE = 10;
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
            onlyMine: true,
            initial: true,
        });
    });

    it('allows including public recipes after initially showing only owned recipes', () => {
        const { component } = setupComponent();

        component['searchForm'].onlyMine().value.set(false);
        TestBed.tick();

        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            onlyMine: false,
        });
    });

    it('keeps the current page when the filter dialog returns the same filters', () => {
        const { component } = setupComponent({ filterResult: { onlyMine: true } });

        component['openFilters']();

        expect(component['searchModel']().onlyMine).toBe(true);
        expect(facade.requestView).toHaveBeenCalledOnce();
    });

    it('restarts the list on page one when the filter dialog includes public recipes', () => {
        const { component } = setupComponent({ filterResult: { onlyMine: false } });

        component['openFilters']();

        expect(component['searchModel']().onlyMine).toBe(false);
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            onlyMine: false,
        });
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

    it('opens current usage state instead of a stale list snapshot', async () => {
        const { component } = setupComponent();
        const recipe = createRecipe();
        const currentRecipe = { ...recipe, usageCount: 1 };
        facade.getRecipeDetailAsync.mockResolvedValue(currentRecipe);

        await component['openRecipeAsync'](recipe);

        expect(facade.getRecipeDetailAsync).toHaveBeenCalledWith(recipe.id, expect.any(AbortSignal));
        expect(dialogService.open).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ data: currentRecipe }));
    });

    it('reloads the overview including favorite state after a detail change', async () => {
        const { component } = setupComponent({
            detailResult: new RecipeDetailActionResult('recipe-1', 'FavoriteChanged'),
        });

        await component['openRecipeAsync'](createRecipe());

        expect(facade.loadFavorites).not.toHaveBeenCalled();
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            onlyMine: true,
        });
    });

    it('delegates edit action from detail dialog to facade', async () => {
        const { component } = setupComponent({
            detailResult: new RecipeDetailActionResult('recipe-1', 'Edit'),
        });
        const recipe = createRecipe();

        await component['openRecipeAsync'](recipe);

        expect(facade.handleDetailActionAsync).toHaveBeenCalledWith(expect.any(RecipeDetailActionResult), recipe, null, true);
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
            onlyMine: true,
        });
    });

    it('opens favorite recipe from favorite entry', () => {
        const { component } = setupComponent();
        const recipe = createRecipe();
        facade.getFavoriteRecipe.mockReturnValueOnce(of(recipe));
        facade.getRecipeDetailAsync.mockResolvedValueOnce(null);

        component['openFavoriteRecipe'](createFavoriteRecipe());

        expect(facade.getFavoriteRecipe).toHaveBeenCalledWith(createFavoriteRecipe());
        expect(facade.getRecipeDetailAsync).toHaveBeenCalledWith(recipe.id, expect.any(AbortSignal));
    });

    it('adds favorite recipe to meal after resolving recipe', () => {
        const { component } = setupComponent();
        const recipe = createRecipe();
        facade.getFavoriteRecipe.mockReturnValueOnce(of(recipe));

        component['addFavoriteRecipeToMeal'](createFavoriteRecipe());

        expect(facade.addToMeal).toHaveBeenCalledWith(recipe);
    });
});

type SetupOptions = { detailResult?: RecipeDetailActionResult; filterResult?: { onlyMine: boolean } | null };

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
        favoriteTotalCount: signal(0),
        getFavoriteRecipe: vi.fn().mockReturnValue(of(createRecipe())),
        getRecipeDetailAsync: vi.fn().mockResolvedValue(createRecipe()),
        handleDetailActionAsync: vi.fn().mockResolvedValue(void 0),
        hasActiveFilters: vi.fn((onlyMine: boolean) => onlyMine),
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

function emptyRecipeFilters(): RecipeFilters {
    return {
        search: null,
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
            onlyMine: true,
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
            onlyMine: true,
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
            onlyMine: true,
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
        component['searchModel'].update(model => ({ ...model, search: 'Rice', onlyMine: true, hasImage: false }));

        component['retryLoad']();

        expect(facade.requestView).toHaveBeenCalledTimes(2);
        expect(facade.requestView).toHaveBeenNthCalledWith(1, expect.objectContaining({ initial: true }));
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: SECOND_PAGE,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: 'Rice', hasImage: false },
            onlyMine: true,
        });
    });
});

describe('RecipeListComponent favorite actions', () => {
    it('keeps unavailable favorites from opening or adding a meal', () => {
        const { component } = setupComponent();
        facade.getFavoriteRecipe.mockReturnValue(of(null));
        component['openFavoriteRecipe'](createFavoriteRecipe());
        component['addFavoriteRecipeToMeal'](createFavoriteRecipe());
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(facade.addToMeal).not.toHaveBeenCalled();
    });

    it('toggles mobile search and delegates favorite actions', () => {
        const { component } = setupComponent();
        component['toggleMobileSearch']();
        expect(component['isMobileSearchOpen']()).toBe(true);
        component['toggleMobileSearch']();
        expect(component['isMobileSearchOpen']()).toBe(false);
        component['onRecipeFavoriteToggle'](createRecipe());
        component['removeFavorite'](createFavoriteRecipe());
        component['loadFavorites']();
        expect(facade.toggleRecipeFavorite).toHaveBeenCalledWith(createRecipe());
        expect(facade.removeFavorite).toHaveBeenCalledWith(createFavoriteRecipe());
        expect(facade.loadFavorites).toHaveBeenCalledTimes(1);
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

describe('RecipeListComponent presentation state', () => {
    it('distinguishes an empty collection from an empty search result', () => {
        const { component } = setupComponent();
        facade.recipeData.setData({ data: [], page: 1, limit: PAGE_SIZE, totalItems: 0, totalPages: 0 });
        expect(component['emptyState']()).toBe('empty');
        component['searchForm'].search().value.set('Rice');
        expect(component['emptyState']()).toBe('no-results');
        expect(component['isMobileSearchVisible']()).toBe(true);
        expect(component['allRecipesSectionLabelKey']()).toBe('RECIPE_LIST.ALL_RECIPES');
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
            onlyMine: true,
            category: 'soups',
            maxTotalTime: 0,
            caloriesFrom: 0,
            caloriesTo: 120,
            hasImage: false,
        }));
        expect(component['activeFilterChips']().map(chip => chip.id)).toEqual([
            'onlyMine',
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
            onlyMine: false,
            category: null,
            caloriesTo: null,
            hasImage: null,
        });
        expect(component['activeFilterChips']()).toEqual([]);
        expect(facade.requestView).toHaveBeenLastCalledWith({
            page: 1,
            limit: PAGE_SIZE,
            filters: { ...emptyRecipeFilters(), search: 'Rice' },
            onlyMine: false,
        });
    });

    it('does not reload when filters are unchanged', () => {
        const { component } = setupComponent();
        facade.openFilters.mockReturnValue(
            of({ onlyMine: true, category: null, maxTotalTime: null, caloriesFrom: null, caloriesTo: null, hasImage: null }),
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
    it('opens the favorites picker from the count button and delegates its three operations', async () => {
        const savedCount = 3;
        facade.favoriteTotalCount.set(savedCount);
        const { fixture } = setupComponent();
        const button = recipeListButton(fixture, '[data-tour-id="recipe-list-favorites"] button');
        expect(button.querySelector('.fd-ui-button__label')?.textContent.trim()).toBe(String(savedCount));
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

    it('reloads the visible list when the detail dialog closes without an action', async () => {
        const { fixture } = setupComponent();
        dialogService.open.mockReturnValue({ afterClosed: (): Observable<undefined> => of(undefined) });
        recipeListButton(fixture, 'button[aria-label="Recipe"]').click();
        await vi.waitUntil(() => facade.requestView.mock.calls.length > 1);

        expect(facade.requestView).toHaveBeenCalledTimes(2);
        expect(facade.requestView).toHaveBeenNthCalledWith(2, {
            page: 1,
            limit: PAGE_SIZE,
            filters: emptyRecipeFilters(),
            onlyMine: true,
        });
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

    await screen.setFiltersAsync({ search: '  Soup  ', onlyMine: false, category: 'soups', hasImage: false });
    const router = TestBed.inject(Router);
    expect(router.parseUrl(router.url).queryParams).toEqual({ search: 'Soup', onlyMine: 'false', category: 'soups', hasImage: 'false' });
    await expect(screen.openEntityAsync('outside-list')).rejects.toThrow('ID is not in the current recipe list.');
    expect(router.url).toMatch(/^\/recipes\?/);

    const requestId = facade.recipeData.begin();
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('fd-skeleton-card')).toBeInstanceOf(Element);
    expect(harness.routeNativeElement?.querySelector('button[aria-label="Recipe"]')).toBeNull();
    await expect(screen.openEntityAsync('recipe-1')).rejects.toThrow('ID is not in the current recipe list.');
    expect(router.url).toMatch(/^\/recipes\?/);

    const soup = createRecipe({ id: entityId<'recipe'>('soup-1'), name: 'Soup' });
    facade.recipeData.succeed(requestId, { data: [soup], page: 1, limit: PAGE_SIZE, totalItems: 1, totalPages: 1 });
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('fd-skeleton-card')).toBeNull();
    expect(screen.read()).toMatchObject({ items: [{ id: 'soup-1', name: 'Soup' }] });
    await expect(screen.openEntityAsync('recipe-1')).rejects.toThrow('ID is not in the current recipe list.');
    await screen.openEntityAsync('soup-1');
    expect(router.url).toBe('/recipes/soup-1/edit');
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
