import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import {
    catchError,
    defaultIfEmpty,
    defer,
    EMPTY,
    filter,
    finalize,
    firstValueFrom,
    fromEvent,
    map,
    merge,
    type Observable,
    of,
    Subject,
    switchMap,
    take,
    takeUntil,
    tap,
} from 'rxjs';

import { developmentRequestContext } from '../../../shared/development/development-request-context';
import { RequestPagedData } from '../../../shared/lib/request-paged-data';
import type { FavoriteRecipe, Recipe } from '../../../shared/models/recipe.data';
import type { FavoriteRecipeId, RecipeId } from '../../../shared/models/semantics/entity-id';
import { resolvePaginationPage } from '../../../shared/navigation/pagination-query.utils';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { RecipeService } from '../api/recipe.service';
import type { RecipeDetailActionResult } from '../components/detail/recipe-detail-lib/recipe-detail.types';
import {
    RECIPE_LIST_OVERVIEW_FAVORITE_LIMIT,
    RECIPE_LIST_OVERVIEW_RECENT_LIMIT,
    RECIPE_LIST_PAGE_SIZE,
} from '../components/list/recipe-list.config';
import { RecipeListFiltersDialogComponent } from '../components/list/recipe-list-filters-dialog/recipe-list-filters-dialog';
import type {
    RecipeLibraryFiltersData,
    RecipeLibraryFiltersResult,
} from '../components/list/recipe-list-filters-dialog/recipe-list-filters-dialog.types';
import {
    createRecipeListQuery,
    type RecipeListFilters,
    type RecipeListQuery,
    recipeListQueryKey,
    recipeQueryFilters,
    type RecipeScope,
} from './list/recipe-list-query';
import { RECIPE_LIST_QUERY_STATE } from './list/recipe-list-query-state';
import { RecipeNavigationService } from './recipe-navigation.service';

type RecipeListRequest = {
    page: number;
    limit: number;
    filters: RecipeListFilters;
    scope: RecipeScope;
    initial?: boolean;
};

type RecipeOverviewRequest = {
    query: RecipeListQuery;
    limit: number;
    filters: RecipeListFilters;
    initial: boolean;
    requestId: number;
};

type FavoriteChanges = Map<RecipeId, FavoriteRecipeId | null>;

function applyFavoriteChanges(recipes: Recipe[], changes: FavoriteChanges): Recipe[] {
    if (changes.size === 0) {
        return recipes;
    }
    return recipes.map(recipe => {
        const favoriteRecipeId = changes.get(recipe.id);
        return favoriteRecipeId === undefined ? recipe : { ...recipe, isFavorite: favoriteRecipeId !== null, favoriteRecipeId };
    });
}

@Injectable()
export class RecipeListFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly recipeService = inject(RecipeService);
    private readonly navigationService = inject(RecipeNavigationService);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly quickMealService = inject(QuickMealService);
    private readonly favoriteRecipeService = inject(FavoriteRecipeService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly queryState = inject(RECIPE_LIST_QUERY_STATE, { optional: true });

    private readonly cancelLoad = new Subject<void>();
    private activeRouteQuery: RecipeListQuery | null = null;
    private readonly navigationError = signal<string | null>(null);
    private navigationVersion = 0;
    private favoriteCountRevision = 0;
    private pendingOverviewChanges: FavoriteChanges | null = null;
    private readonly requestedView = signal<RecipeOverviewRequest | undefined>(undefined);
    private readonly viewResource = rxResource({
        params: this.requestedView,
        stream: ({ params }) => this.readOverview(params).pipe(defaultIfEmpty(void 0)),
    });

    public readonly pageSize = RECIPE_LIST_PAGE_SIZE;
    private readonly isDeletingState = signal(false);
    public readonly isDeleting = this.isDeletingState.asReadonly();
    public readonly recipeData = new RequestPagedData<Recipe>(this.isDeleting);
    public readonly requestProvenance = this.recipeData.provenance;
    private readonly currentPageIndexState = signal(0);
    public readonly currentPageIndex = this.currentPageIndexState.asReadonly();
    public readonly recentRecipes = signal<Recipe[]>([]);
    public readonly favoriteRecipes = signal<FavoriteRecipe[]>([]);
    public readonly mineTotalCount = signal(0);
    public readonly favoriteTotalCount = signal(0);
    public readonly errorKey = computed(() => this.navigationError() ?? this.recipeData.error());
    private readonly isFavoritesLoadingMoreState = signal(false);
    public readonly isFavoritesLoadingMore = this.isFavoritesLoadingMoreState.asReadonly();
    private readonly favoriteLoadingIdsState = signal<ReadonlySet<string>>(new Set<string>());
    public readonly favoriteLoadingIds = this.favoriteLoadingIdsState.asReadonly();

    private readonly previewScope = signal<RecipeScope>('mine');
    private readonly filtersActive = signal(false);
    public readonly canShowRecentSection = computed(
        () =>
            this.currentPageIndex() === 0 &&
            this.previewScope() === 'mine' &&
            !this.filtersActive() &&
            !this.hasSearchValue(this.searchValue()),
    );
    public readonly showRecentSection = computed(() => this.canShowRecentSection() && this.recentRecipes().length > 0);
    public readonly allRecipesSectionItems = this.recipeData.items;
    public readonly hasVisibleRecipes = computed(() => this.showRecentSection() || this.allRecipesSectionItems().length > 0);
    public readonly allRecipesSectionLabelKey = computed(() =>
        this.hasSearchValue(this.searchValue()) ? 'RECIPE_LIST.SEARCH_RESULTS' : 'RECIPE_LIST.ALL_RECIPES',
    );

    private readonly searchValue = signal<string | null>(null);

    public constructor() {
        if (this.queryState !== null) {
            const state = this.queryState;
            this.applyRouteQuery(state.initial);
            merge(
                state.changes.pipe(filter(query => !this.matchesActiveRouteQuery(query))),
                this.navigationService.refreshRequested.pipe(map(() => state.current())),
            )
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(query => {
                    this.applyRouteQuery(query);
                    this.requestView({
                        page: query.page,
                        limit: this.pageSize,
                        filters: recipeQueryFilters(query),
                        scope: query.scope,
                    });
                });
        }
    }

    public requestView(request: RecipeListRequest): void {
        const overview = this.prepareOverview(request);
        this.viewResource.set(undefined);
        this.requestedView.set(overview);
    }

    public isQueryActive(filters: RecipeListFilters, scope: RecipeScope): boolean {
        return (
            this.activeRouteQuery !== null &&
            recipeListQueryKey(this.activeRouteQuery) ===
                recipeListQueryKey(createRecipeListQuery(this.activeRouteQuery.page, filters, scope))
        );
    }

    public openFilters(data: RecipeLibraryFiltersData): Observable<RecipeLibraryFiltersResult | null | undefined> {
        return this.dialogService
            .open<RecipeListFiltersDialogComponent, RecipeLibraryFiltersData, RecipeLibraryFiltersResult | null>(
                RecipeListFiltersDialogComponent,
                { preset: 'form', data },
            )
            .afterClosed();
    }

    public loadRecipes(page: number, limit: number, filters: RecipeListFilters, scope: RecipeScope): Observable<void> {
        return this.loadOverview({ page, limit, filters, scope });
    }

    public loadInitialOverview(page: number, limit: number, filters: RecipeListFilters, scope: RecipeScope): Observable<void> {
        return this.loadOverview({ page, limit, filters, scope, initial: true });
    }

    private loadOverview(request: RecipeListRequest): Observable<void> {
        const overview = this.prepareOverview(request);
        return overview === undefined ? EMPTY : this.readOverview(overview);
    }

    private prepareOverview({ page, limit, filters, scope, initial = false }: RecipeListRequest): RecipeOverviewRequest | undefined {
        const query = createRecipeListQuery(page, filters, scope);
        if (!initial && this.queryState !== null && !this.matchesActiveRouteQuery(query)) {
            this.writeRouteQuery(query);
            return undefined;
        }

        const filtersActive = this.hasActiveFilters(filters);
        const includeInitialSections = initial || (page === 1 && !this.hasSearchValue(filters.search ?? null) && !filtersActive);
        this.filtersActive.set(filtersActive);
        this.previewScope.set(query.scope);
        this.navigationVersion++;
        this.navigationError.set(null);
        const requestId = this.recipeData.begin({ queryKey: recipeListQueryKey(query) });
        if (!this.recipeData.hasCurrentData()) {
            this.recentRecipes.set([]);
        }
        this.cancelLoad.next();
        this.currentPageIndexState.set(query.page - 1);
        this.searchValue.set(query.search);

        return { query, limit, filters: { ...filters, search: query.search }, initial: includeInitialSections, requestId };
    }

    private readOverview({ query, limit, filters, initial, requestId }: RecipeOverviewRequest): Observable<void> {
        if (!this.recipeData.isCurrent(requestId)) {
            return EMPTY;
        }

        let recovering = false;
        const favoriteCountRevision = this.favoriteCountRevision;
        // Only writes confirmed while this particular overview is in flight can supersede its favorite markers.
        const favoriteChanges: FavoriteChanges = new Map();
        this.pendingOverviewChanges = favoriteChanges;
        return this.recipeService
            .queryOverview(
                {
                    page: query.page,
                    limit,
                    filters,
                    includePublic: query.scope !== 'mine',
                    scope: query.scope,
                    sortBy: query.sortBy,
                    recentLimit: initial ? RECIPE_LIST_OVERVIEW_RECENT_LIMIT : 1,
                    favoriteLimit: initial ? RECIPE_LIST_OVERVIEW_FAVORITE_LIMIT : 0,
                },
                developmentRequestContext(this.recipeData.bindRequest(requestId)),
            )
            .pipe(
                tap(data => {
                    if (!this.isCurrentRequest(requestId, query)) {
                        return;
                    }
                    if (favoriteCountRevision === this.favoriteCountRevision) {
                        this.favoriteCountRevision++;
                        this.isFavoritesLoadingMoreState.set(false);
                        this.favoriteTotalCount.set(data.favoriteTotalCount);
                    }
                    if (initial && favoriteChanges.size === 0) {
                        this.favoriteRecipes.set(data.favoriteItems);
                    }
                    const page = resolvePaginationPage(data.allRecipes.page, data.allRecipes.totalPages);
                    if (page !== data.allRecipes.page) {
                        recovering = true;
                        this.recoverPage({ ...query, page }, filters, requestId);
                        return;
                    }
                    if (this.queryState !== null) {
                        this.writeRouteQuery(query, true);
                    }
                    const rows = applyFavoriteChanges(data.allRecipes.data, favoriteChanges);
                    this.recipeData.succeed(requestId, { ...data.allRecipes, data: rows });
                    this.mineTotalCount.set(
                        data.mineTotalCount ?? (query.scope === 'mine' ? data.allRecipes.totalItems : this.mineTotalCount()),
                    );
                    this.recentRecipes.set(initial ? applyFavoriteChanges(data.recentItems, favoriteChanges) : []);
                    this.currentPageIndexState.set(data.allRecipes.page - 1);
                }),
                map(() => void 0),
                catchError((_error: unknown) => {
                    if (!this.isCurrentRequest(requestId, query)) {
                        return of(void 0);
                    }
                    this.recipeData.fail(requestId, 'ERRORS.LOAD_FAILED_TITLE');
                    this.recentRecipes.set([]);
                    if (initial) {
                        this.favoriteRecipes.set([]);
                        if (favoriteCountRevision === this.favoriteCountRevision) {
                            this.favoriteTotalCount.set(0);
                        }
                    }
                    return of(void 0);
                }),
                takeUntil(this.cancelLoad),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (this.pendingOverviewChanges === favoriteChanges) {
                        this.pendingOverviewChanges = null;
                    }
                    if (!recovering) {
                        this.recipeData.cancelPending(requestId);
                    }
                }),
            );
    }

    private recoverPage(query: RecipeListQuery, filters: RecipeListFilters, requestId: number): void {
        if (this.queryState !== null) {
            this.writeRouteQuery(query, true, requestId);
        } else {
            this.requestView({ page: query.page, limit: this.pageSize, filters, scope: query.scope });
        }
    }

    private isCurrentRequest(requestId: number, query: RecipeListQuery): boolean {
        return this.recipeData.isCurrent(requestId) && (this.queryState === null || this.queryState.isCurrent(query));
    }

    private writeRouteQuery(query: RecipeListQuery, replaceUrl = false, recoveryId?: number): void {
        const version = ++this.navigationVersion;
        void this.queryState?.writeAsync(query, { replaceUrl }).then(
            navigated => {
                if (!navigated && recoveryId !== undefined) {
                    this.recipeData.cancelPending(recoveryId);
                }
            },
            () => {
                if (version === this.navigationVersion) {
                    this.navigationError.set('ERRORS.LOAD_FAILED_TITLE');
                }
                if (recoveryId !== undefined) {
                    this.recipeData.cancelPending(recoveryId);
                }
            },
        );
    }

    private applyRouteQuery(query: RecipeListQuery): void {
        this.activeRouteQuery = query;
        this.currentPageIndexState.set(query.page - 1);
    }

    private matchesActiveRouteQuery(query: RecipeListQuery): boolean {
        return this.activeRouteQuery !== null && recipeListQueryKey(query) === recipeListQueryKey(this.activeRouteQuery);
    }

    public async navigateToAddRecipeAsync(): Promise<void> {
        await this.navigationService.navigateToRecipeAddAsync();
    }

    public async navigateToEditRecipeAsync(recipeId: string): Promise<void> {
        await this.navigationService.navigateToRecipeEditAsync(recipeId);
    }

    public async navigateToCopyRecipeAsync(recipeId: string): Promise<void> {
        await this.navigationService.navigateToRecipeCopyAsync(recipeId);
    }

    public async handleDetailActionAsync(
        result: RecipeDetailActionResult,
        recipe: Recipe,
        search: string | null,
        scope: RecipeScope,
    ): Promise<void> {
        if (result.action === 'Edit') {
            await this.navigateToEditRecipeAsync(recipe.id);
            return;
        }

        if (result.action === 'Duplicate') {
            await this.navigateToCopyRecipeAsync(recipe.id);
            return;
        }

        if (result.action === 'AddToMeal') {
            this.addToMeal(recipe);
            return;
        }

        if (result.action === 'Delete') {
            this.deleteRecipe(recipe, search, scope).subscribe();
        }
    }

    public deleteRecipe(recipe: Recipe, search: string | null, scope: RecipeScope): Observable<void> {
        if (!recipe.isOwnedByCurrentUser || recipe.usageCount > 0 || this.isDeleting()) {
            return of(void 0);
        }

        this.isDeletingState.set(true);

        return this.recipeService.deleteById(recipe.id).pipe(
            switchMap(() => {
                if (this.queryState === null) {
                    return this.loadRecipes(1, this.pageSize, { search }, scope);
                }

                const query = this.queryState.current();
                return this.loadRecipes(query.page, this.pageSize, recipeQueryFilters(query), query.scope);
            }),
            catchError(() => {
                this.toastService.error(this.translateService.instant('RECIPE_LIST.DELETE_ERROR'));
                return of(void 0);
            }),
            finalize(() => {
                this.isDeletingState.set(false);
            }),
        );
    }

    public addToMeal(recipe: Recipe): boolean {
        return this.quickMealService.addRecipe(recipe);
    }

    public loadFavorites(): Observable<void> {
        return defer(() => {
            const revision = ++this.favoriteCountRevision;
            this.isFavoritesLoadingMoreState.set(true);
            return this.favoriteRecipeService.getPage(1, 1).pipe(
                take(1),
                tap(result => {
                    if (revision === this.favoriteCountRevision) {
                        this.favoriteTotalCount.set(result.totalItems);
                    }
                }),
                map(() => void 0),
                catchError(() => of(void 0)),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (revision === this.favoriteCountRevision) {
                        this.isFavoritesLoadingMoreState.set(false);
                    }
                }),
            );
        });
    }

    public toggleRecipeFavorite(recipe: Recipe): Observable<void> {
        if (this.favoriteLoadingIds().has(recipe.id)) {
            return of(void 0);
        }

        this.setFavoriteLoading(recipe.id, true);

        if (recipe.isFavorite === true) {
            return this.removeRecipeFavorite(recipe);
        }

        return this.favoriteRecipeService.add(recipe.id, recipe.name).pipe(
            tap(favorite => {
                this.syncRecipeFavoriteState(recipe.id, favorite.id);
            }),
            switchMap(() => this.loadFavorites()),
            catchError(() => {
                this.toastService.error(this.translateService.instant('RECIPE_LIST.FAVORITE_ERROR'));
                return of(void 0);
            }),
            finalize(() => {
                this.setFavoriteLoading(recipe.id, false);
            }),
        );
    }

    public getFavoriteRecipe(favorite: FavoriteRecipe): Observable<Recipe | null> {
        return this.recipeService.getById(favorite.recipeId);
    }

    public async getRecipeDetailAsync(recipeId: RecipeId, request: AbortSignal): Promise<Recipe | null> {
        const recipe = await firstValueFrom(
            this.recipeService.getById(recipeId, true).pipe(
                catchError(() => of(null)),
                takeUntilDestroyed(this.destroyRef),
                takeUntil(fromEvent(request, 'abort')),
            ),
            { defaultValue: null },
        );
        if (this.destroyRef.destroyed || request.aborted) {
            return null;
        }
        if (recipe === null) {
            this.toastService.error(this.translateService.instant('ERRORS.LOAD_FAILED_MESSAGE'));
        }
        return recipe;
    }

    public removeFavorite(favorite: FavoriteRecipe): Observable<void> {
        return this.favoriteRecipeService.remove(favorite.id).pipe(
            tap(() => {
                this.favoriteRecipes.update(favorites => favorites.filter(item => item.id !== favorite.id));
                this.syncRecipeFavoriteState(favorite.recipeId, null);
                this.applyFavoriteCountDelta(-1);
            }),
            map(() => void 0),
        );
    }

    public addFavoriteToMeal(favorite: FavoriteRecipe): Observable<boolean> {
        return this.recipeService.getById(favorite.recipeId).pipe(
            map(recipe => {
                if (recipe === null) {
                    return false;
                }
                return this.addToMeal(recipe);
            }),
            catchError(() => of(false)),
        );
    }

    public removePickerFavorite(favorite: FavoriteRecipe): Observable<boolean> {
        return this.removeFavorite(favorite).pipe(
            map(() => true),
            catchError(() => of(false)),
        );
    }

    public restorePickerFavorite(favorite: FavoriteRecipe): Observable<boolean> {
        return this.favoriteRecipeService.add(favorite.recipeId, favorite.name ?? undefined).pipe(
            tap(restored => {
                favorite.id = restored.id;
                this.syncRecipeFavoriteState(favorite.recipeId, restored.id);
                this.applyFavoriteCountDelta(1);
            }),
            map(() => true),
            catchError(() => of(false)),
        );
    }

    public hasActiveFilters(filters: RecipeListFilters): boolean {
        return this.hasStructuredFilters(filters);
    }

    public hasSearch(search: string | null): boolean {
        return this.hasSearchValue(search);
    }

    private applyFavoriteCountDelta(delta: 1 | -1): void {
        this.favoriteTotalCount.update(count => Math.max(0, count + delta));
        if (this.isFavoritesLoadingMore() || this.pendingOverviewChanges !== null) {
            this.loadFavorites().subscribe();
        }
    }

    private syncRecipeFavoriteState(recipeId: RecipeId, favoriteRecipeId: FavoriteRecipeId | null): void {
        const changes = this.pendingOverviewChanges ?? new Map<RecipeId, FavoriteRecipeId | null>();
        changes.set(recipeId, favoriteRecipeId);
        this.recipeData.updateItems(items => applyFavoriteChanges(items, changes));
        this.recentRecipes.update(recipes => applyFavoriteChanges(recipes, changes));
    }

    private removeRecipeFavorite(recipe: Recipe): Observable<void> {
        const favoriteId = recipe.favoriteRecipeId;
        const request$ =
            favoriteId !== null && favoriteId !== undefined && favoriteId.length > 0
                ? this.favoriteRecipeService.remove(favoriteId)
                : this.favoriteRecipeService.getLookupPage().pipe(
                      switchMap(favorites => {
                          const match = favorites.find(favorite => favorite.recipeId === recipe.id);
                          return match === undefined ? of(null) : this.favoriteRecipeService.remove(match.id);
                      }),
                  );

        return request$.pipe(
            tap(() => {
                this.syncRecipeFavoriteState(recipe.id, null);
                const query = this.queryState?.current();
                if (query?.scope === 'favorites') {
                    this.requestView({ page: query.page, limit: this.pageSize, filters: recipeQueryFilters(query), scope: query.scope });
                }
            }),
            switchMap(() => this.loadFavorites()),
            catchError(() => {
                this.toastService.error(this.translateService.instant('RECIPE_LIST.FAVORITE_ERROR'));
                return of(void 0);
            }),
            finalize(() => {
                this.setFavoriteLoading(recipe.id, false);
            }),
        );
    }

    private setFavoriteLoading(recipeId: string, isLoading: boolean): void {
        this.favoriteLoadingIdsState.update(current => {
            const next = new Set(current);
            if (isLoading) {
                next.add(recipeId);
            } else {
                next.delete(recipeId);
            }

            return next;
        });
    }

    private hasSearchValue(value: string | null): boolean {
        return value !== null && value.trim().length > 0;
    }

    private hasStructuredFilters(filters: RecipeListFilters): boolean {
        return (
            this.hasSearchValue(filters.category ?? null) ||
            this.hasOptionalValue(filters.maxTotalTime) ||
            this.hasOptionalValue(filters.caloriesFrom) ||
            this.hasOptionalValue(filters.caloriesTo) ||
            this.hasOptionalValue(filters.hasImage)
        );
    }

    private hasOptionalValue(value: number | boolean | null | undefined): boolean {
        return value !== null && value !== undefined;
    }
}
