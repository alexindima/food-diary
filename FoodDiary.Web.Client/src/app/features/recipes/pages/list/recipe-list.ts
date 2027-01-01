import { Location, NgTemplateOutlet } from '@angular/common';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { form, FormField } from '@angular/forms/signals';
import { convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiSegmentedToggleComponent,
    FdUiSelectComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { debounceTime, skip } from 'rxjs';

import { ActiveFiltersComponent } from '../../../../components/shared/active-filters/active-filters';
import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { devQuery } from '../../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../shared/development/development-tools';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { resolveRecipeImageUrl } from '../../../../shared/lib/recipe-image.util';
import { getNumberProperty, isRecord } from '../../../../shared/lib/unknown-value.utils';
import type { FavoriteRecipe, Recipe } from '../../../../shared/models/recipe.data';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { RecipeDetailActionResult } from '../../components/detail/recipe-detail-lib/recipe-detail.types';
import { RecipeLibraryCardSkeletonComponent } from '../../components/list/recipe-list-sections/recipe-list-results/recipe-library-card-skeleton';
import { RecipeListRecentSkeletonComponent } from '../../components/list/recipe-list-sections/recipe-list-results/recipe-list-recent-skeleton';
import {
    type RecipeListEmptyState,
    RecipeListResultsComponent,
} from '../../components/list/recipe-list-sections/recipe-list-results/recipe-list-results';
import { RecipeFavoritesPickerComponent } from '../../dialogs/recipe-favorites-picker/recipe-favorites-picker';
import { recipeFilterChips } from '../../lib/list/recipe-list-filter-chips';
import {
    readRecipeListQuery,
    RECIPE_SEARCH_MAX_LENGTH,
    type RecipeListFilters,
    recipeListQueryKey,
    type RecipeScope,
    recipeSort,
    recipeSortOptions,
} from '../../lib/list/recipe-list-query';
import { RECIPE_LIST_QUERY_STATE } from '../../lib/list/recipe-list-query-state';
import { RecipeListRouteStateFacade } from '../../lib/list/recipe-list-route-state.facade';
import { RecipeListFacade } from '../../lib/recipe-list.facade';
import type { RecipeCardViewModel } from '../../lib/recipe-list.types';
import { injectRecipePlan } from '../../lib/recipe-plan';
import { injectRecipeWeight } from '../../lib/recipe-weight-dialog';
import { RECIPE_LIST_TOUR } from './recipe-list-tour';

function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

@Component({
    selector: 'fd-recipe-list',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiInputComponent,
        FdUiButtonComponent,
        FdUiPaginationComponent,
        NgTemplateOutlet,
        FdUiSegmentedToggleComponent,
        FdUiSelectComponent,
        ErrorStateComponent,
        PageHeaderComponent,
        PageBodyComponent,
        PageSkeletonComponent,
        FdPageContainerDirective,
        SkeletonComponent,
        ActiveFiltersComponent,
        RecipeLibraryCardSkeletonComponent,
        RecipeListRecentSkeletonComponent,
        RecipeListResultsComponent,
    ],
    templateUrl: './recipe-list.html',
    styleUrl: './recipe-list.scss',
    providers: [
        RecipeListFacade,
        RecipeListRouteStateFacade,
        { provide: RECIPE_LIST_QUERY_STATE, useExisting: RecipeListRouteStateFacade },
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipeListComponent {
    private readonly location = inject(Location);
    private readonly router = inject(Router);
    private readonly translateService = inject(TranslateService);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly viewportService = inject(ViewportService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly recipeListFacade = inject(RecipeListFacade);
    private readonly routeState = inject(RecipeListRouteStateFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly searchDebounceMs = inject(APP_SEARCH_DEBOUNCE_MS);
    protected readonly openPlan = injectRecipePlan(() => {
        this.reloadCurrentPage();
    });
    protected readonly openWeight = injectRecipeWeight(() => {
        this.reloadCurrentPage();
    });

    public readonly page = input(undefined, { transform: firstQueryValue });
    public readonly search = input(undefined, { transform: firstQueryValue });
    public readonly scope = input(undefined, { transform: firstQueryValue });
    public readonly sortBy = input(undefined, { transform: firstQueryValue });
    public readonly layout = input(undefined, { transform: firstQueryValue });
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.recipeData.isLoading(), this.recipeData.hasCurrentData()));
    protected readonly compact = computed(() => this.layout() === 'list');
    protected readonly initialLoading = computed(() => this.cardLoading() === 'initial');
    protected readonly canShowRecentSection = this.recipeListFacade.canShowRecentSection;
    protected readonly placeholders = Array.from({ length: this.recipeListFacade.pageSize / 2 }, (_, index) => index);
    public readonly category = input(undefined, { transform: firstQueryValue });
    public readonly maxTotalTime = input(undefined, { transform: firstQueryValue });
    public readonly caloriesFrom = input(undefined, { transform: firstQueryValue });
    public readonly caloriesTo = input(undefined, { transform: firstQueryValue });
    public readonly hasImage = input(undefined, { transform: firstQueryValue });
    private readonly currentLanguage = injectCurrentLanguage();

    private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
    private detailRequest?: { controller: AbortController; key: string };
    protected readonly searchLimit = RECIPE_SEARCH_MAX_LENGTH;

    protected readonly pageSize = this.recipeListFacade.pageSize;
    protected recipeData = this.recipeListFacade.recipeData;
    protected readonly recentRecipes = this.recipeListFacade.recentRecipes;

    protected readonly favoriteTotalCount = this.recipeListFacade.favoriteTotalCount;

    protected readonly errorKey = this.recipeListFacade.errorKey;
    protected readonly isMobileView = this.viewportService.isMobile;
    protected readonly recentRecipeItems = computed<RecipeCardViewModel[]>(() =>
        (this.recipeListFacade.showRecentSection() ? this.recentRecipes() : []).map(recipe => ({
            recipe,
            imageUrl: this.resolveImage(recipe),
        })),
    );
    protected readonly allRecipesSectionItems = this.recipeListFacade.allRecipesSectionItems;
    protected readonly allRecipeItems = computed<RecipeCardViewModel[]>(() =>
        this.allRecipesSectionItems().map(recipe => ({
            recipe,
            imageUrl: this.resolveImage(recipe),
        })),
    );
    protected readonly hasVisibleRecipes = this.recipeListFacade.hasVisibleRecipes;
    protected readonly activeFilterChips = computed(() =>
        recipeFilterChips(this.searchModel(), key => this.translateService.instant(key), this.currentLanguage()),
    );
    protected readonly isEmptyState = computed(
        () =>
            !this.hasVisibleRecipes() &&
            this.recipeData.totalItems === 0 &&
            !this.recipeListFacade.hasSearch(this.searchModel().search) &&
            !this.recipeListFacade.hasActiveFilters(this.buildRecipeFilters()),
    );
    protected readonly emptyState = computed<RecipeListEmptyState>(() => (this.isEmptyState() ? this.searchModel().scope : 'no-results'));
    protected readonly pageIndex = this.recipeListFacade.currentPageIndex;
    protected readonly scopeOptions = computed(() => {
        this.currentLanguage();
        const labels = this.translateService;
        const count = (n: number): string => (this.isMobileView() || this.initialLoading() ? '' : ` ${n}`);
        return [
            { value: 'mine', label: labels.instant('RECIPE_LIST.MINE') + count(this.recipeListFacade.mineTotalCount()) },
            { value: 'favorites', label: labels.instant('RECIPE_LIST.FAVORITES_TITLE') + count(this.favoriteTotalCount()) },
            { value: 'recent', label: labels.instant('RECIPE_LIST.RECENT') },
        ] satisfies Array<{ value: RecipeScope; label: string }>;
    });
    protected readonly sorting = computed(() => {
        this.currentLanguage();
        return recipeSortOptions(this.searchModel().scope === 'recent').map(({ value, labelKey }) => ({
            value,
            label: this.translateService.instant(labelKey),
        }));
    });
    protected readonly searchModel = this.routeState.current;
    protected readonly searchForm = form(this.searchModel);
    protected readonly isDeleting = this.recipeListFacade.isDeleting;
    protected readonly favoriteLoadingIds = this.recipeListFacade.favoriteLoadingIds;

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.cancelDetailRequest();
        });
        effect(() => {
            const key = recipeListQueryKey(this.searchModel());
            if (this.detailRequest?.key !== key) {
                this.cancelDetailRequest();
            }
        });
        this.routeState.bind(
            computed(() =>
                readRecipeListQuery(
                    convertToParamMap({
                        page: this.page() ?? null,
                        search: this.search() ?? null,
                        scope: this.scope() ?? null,
                        sortBy: this.sortBy() ?? null,
                        category: this.category() ?? null,
                        maxTotalTime: this.maxTotalTime() ?? null,
                        caloriesFrom: this.caloriesFrom() ?? null,
                        caloriesTo: this.caloriesTo() ?? null,
                        hasImage: this.hasImage() ?? null,
                    }),
                ),
            ),
        );

        const fields = ['search', 'page', 'scope', 'sortBy', 'category', 'maxTotalTime', 'caloriesFrom', 'caloriesTo', 'hasImage'];
        connectDevelopmentScreen({
            kind: 'recipe-list',
            read: () => ({
                filterFields: fields,
                filters: this.searchModel(),
                page: this.pageIndex() + 1,
                totalItems: this.recipeData.totalItems,
                provenance: this.recipeListFacade.requestProvenance(),
                items: this.recipeData.items().map(recipe => ({ id: recipe.id, name: recipe.name, servings: recipe.servings })),
                loading: this.recipeData.isLoading(),
                error: this.errorKey(),
            }),
            setFiltersAsync: async filters => {
                await this.routeState.writeAsync(readRecipeListQuery(convertToParamMap(devQuery(filters, fields))));
            },
            openEntityAsync: async id => {
                if (this.recipeData.isLoading() || !this.recipeData.items().some(recipe => recipe.id === id)) {
                    throw new DevelopmentToolError('ID is not in the current recipe list.');
                }
                this.rememberScroll();
                await this.recipeListFacade.navigateToEditRecipeAsync(id);
            },
        });
        const saved = getNumberProperty(this.location.getState(), 'recipeScroll');
        if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) {
            const restore = afterRenderEffect(() => {
                if (this.recipeData.state().status !== 'success') {
                    return;
                }
                this.container().nativeElement.closest('.fd-root__viewport')?.scrollTo({ top: saved, behavior: 'instant' });
                restore.destroy();
            });
        }

        this.recipeListFacade.requestView({
            page: this.routeState.initial.page,
            limit: this.pageSize,
            filters: this.buildRecipeFilters(),
            scope: this.searchModel().scope,
            initial: true,
        });

        toObservable(computed(() => this.searchModel().search))
            .pipe(skip(1), debounceTime(this.searchDebounceMs), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.requestChangedQuery();
            });
    }

    private rememberScroll(): void {
        const recipeScroll = this.container().nativeElement.closest('.fd-root__viewport')?.scrollTop ?? 0;
        const state = this.location.getState();
        this.location.replaceState(this.router.url, '', { ...(isRecord(state) ? state : {}), recipeScroll });
    }

    protected setScope(scope: RecipeScope): void {
        this.searchModel.update(query => ({ ...query, scope, sortBy: 'newest', page: 1 }));
        this.requestPage(1);
    }
    protected setSort(value: string | null): void {
        const sortBy = recipeSort(value);
        if (this.searchModel().sortBy === sortBy) {
            return;
        }
        this.searchModel.update(query => ({ ...query, sortBy, page: 1 }));
        this.requestPage(1);
    }
    protected setLayout(compact: boolean): void {
        void this.router.navigate([], {
            queryParams: { layout: compact ? 'list' : null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
            scroll: 'manual',
        });
    }

    protected async editAsync(recipe: Recipe, copy = false): Promise<void> {
        this.rememberScroll();
        if (copy) {
            await this.recipeListFacade.navigateToCopyRecipeAsync(recipe.id);
        } else if (recipe.isOwnedByCurrentUser && recipe.usageCount === 0) {
            await this.recipeListFacade.navigateToEditRecipeAsync(recipe.id);
        }
    }

    protected resolveImage(recipe: Recipe): string | undefined {
        return resolveRecipeImageUrl(recipe.imageUrl ?? undefined);
    }

    protected retryLoad(): void {
        this.reloadCurrentPage();
    }

    protected async onAddRecipeClickAsync(): Promise<void> {
        this.rememberScroll();
        await this.recipeListFacade.navigateToAddRecipeAsync();
    }

    private cancelDetailRequest(): void {
        this.detailRequest?.controller.abort();
        this.detailRequest = undefined;
    }

    protected async openRecipeAsync(recipe: Recipe, openCooking = false): Promise<void> {
        this.cancelDetailRequest();
        const request = new AbortController();
        const query = this.searchModel();
        this.detailRequest = { controller: request, key: recipeListQueryKey(query) };
        const currentRecipe = await this.recipeListFacade.getRecipeDetailAsync(recipe.id, request.signal);
        if (currentRecipe === null) {
            return;
        }
        const { RecipeDetailComponent } = await import('../../components/detail/recipe-detail/recipe-detail');
        if (request.signal.aborted || !this.routeState.isCurrent(query)) {
            return;
        }
        this.detailRequest = undefined;
        let favoriteChanged = false;
        this.fdDialogService
            .open(RecipeDetailComponent, {
                preset: 'detail',
                size: 'md',
                data: {
                    ...currentRecipe,
                    openCooking,
                    onFavoriteChange: (changed: boolean) => {
                        favoriteChanged = changed;
                    },
                },
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result instanceof RecipeDetailActionResult) {
                    this.onDetailClosed(result, currentRecipe, favoriteChanged);
                } else if (favoriteChanged) {
                    this.reloadCurrentPage();
                }
            });
    }

    private onDetailClosed(result: RecipeDetailActionResult, recipe: Recipe, favoriteChanged: boolean): void {
        if (result.action === 'Duplicate' || result.action === 'Edit') {
            this.rememberScroll();
        } else if (
            favoriteChanged ||
            result.favoriteChanged ||
            result.action === 'FavoriteChanged' ||
            result.action === 'PlanChanged' ||
            result.action === 'WeightChanged'
        ) {
            this.reloadCurrentPage();
        }
        const { search, scope } = this.searchModel();
        void this.recipeListFacade.handleDetailActionAsync(result, recipe, search, scope);
    }

    protected onPageChange(pageIndex: number): void {
        this.scrollToTop();
        this.requestPage(pageIndex + 1);
    }

    protected openFilters(): void {
        const currentFilters = this.buildRecipeFilters();
        this.recipeListFacade
            .openFilters({
                scope: this.searchModel().scope,
                sortBy: this.searchModel().sortBy,
                category: currentFilters.category ?? null,
                maxTotalTime: currentFilters.maxTotalTime ?? null,
                caloriesFrom: currentFilters.caloriesFrom ?? null,
                caloriesTo: currentFilters.caloriesTo ?? null,
                hasImage: currentFilters.hasImage ?? null,
            })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result !== null && result !== undefined && this.routeState.applyFilters(result)) {
                    this.requestPage(1);
                }
            });
    }

    protected removeFilter(id: string): void {
        this.routeState.removeFilter(id);
        this.requestPage(1);
    }

    protected resetSearchAndFilters(): void {
        this.clearSearch();
        this.resetFilters();
    }

    protected resetFilters(): void {
        this.routeState.resetFilters();
        this.requestPage(1);
    }

    protected startRecipeListTour(force = true): void {
        this.tourService.start(this.localizedTour.build(RECIPE_LIST_TOUR), { force });
    }

    protected clearSearch(): void {
        this.searchForm.search().value.set('');
    }

    protected onAddToMeal(recipe: Recipe): void {
        this.recipeListFacade.addToMeal(recipe);
    }

    protected onRecipeFavoriteToggle(recipe: Recipe): void {
        this.recipeListFacade.toggleRecipeFavorite(recipe).pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }

    protected toggleFavorites(): void {
        const before = this.favoriteTotalCount();
        this.fdDialogService
            .open(RecipeFavoritesPickerComponent, {
                size: 'md',
                data: {
                    repeat: (favorite: FavoriteRecipe) => this.recipeListFacade.addFavoriteToMeal(favorite),
                    remove: (favorite: FavoriteRecipe) => this.recipeListFacade.removePickerFavorite(favorite),
                    restore: (favorite: FavoriteRecipe) => this.recipeListFacade.restorePickerFavorite(favorite),
                },
            })
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (before !== this.favoriteTotalCount()) {
                    this.reloadCurrentPage();
                }
            });
    }

    private scrollToTop(): void {
        scrollElementIntoView(this.container().nativeElement);
    }

    private reloadCurrentPage(): void {
        this.requestPage(this.pageIndex() + 1);
    }

    private requestChangedQuery(): void {
        if (!this.recipeListFacade.isQueryActive(this.buildRecipeFilters(), this.searchModel().scope)) {
            this.requestPage(1);
        }
    }

    private requestPage(page: number): void {
        this.cancelDetailRequest();
        this.recipeListFacade.requestView({
            page,
            limit: this.pageSize,
            filters: this.buildRecipeFilters(),
            scope: this.searchModel().scope,
        });
    }

    private buildRecipeFilters(): RecipeListFilters {
        const model = this.searchModel();
        return {
            search: model.search,
            sortBy: model.sortBy,
            category: model.category,
            maxTotalTime: model.maxTotalTime,
            caloriesFrom: model.caloriesFrom,
            caloriesTo: model.caloriesTo,
            hasImage: model.hasImage,
        };
    }
}
