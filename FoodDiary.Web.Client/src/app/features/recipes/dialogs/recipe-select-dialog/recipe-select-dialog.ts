import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { debounceTime, map, skip, tap } from 'rxjs';

import { ErrorStateComponent } from '../../../../components/shared/error-state/error-state';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { PagedData } from '../../../../shared/lib/paged-data.data';
import { resolveRecipeImageUrl } from '../../../../shared/lib/recipe-image.util';
import type { Recipe, RecipeFilters } from '../../../../shared/models/recipe.data';
import { acceptCurrentResourceResult } from '../../../../shared/state/resource-result';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { RecipeSelectFacade, type RecipeSelectFilterValues } from '../../lib/recipe-select.facade';
import { RecipeSelectDialogContentComponent } from './recipe-select-dialog-content/recipe-select-dialog-content';
import {
    RECIPE_SELECT_DIALOG_FIRST_PAGE,
    RECIPE_SELECT_DIALOG_NEXT_PAGE_OFFSET,
    RECIPE_SELECT_DIALOG_PAGE_SIZE,
} from './recipe-select-dialog-lib/recipe-select-dialog.config';
import type { RecipeSelectItemViewModel } from './recipe-select-dialog-lib/recipe-select-dialog.types';

@Component({
    selector: 'fd-recipe-select-dialog',
    templateUrl: './recipe-select-dialog.html',
    styleUrls: ['./recipe-select-dialog.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiPaginationComponent,
        FdUiInputComponent,
        RecipeSelectDialogContentComponent,
        ErrorStateComponent,
    ],
})
export class RecipeSelectDialogComponent {
    private readonly recipeSelectFacade = inject(RecipeSelectFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly searchDebounceMs = inject(APP_SEARCH_DEBOUNCE_MS);
    private readonly dialogRef = inject(FdUiDialogRef<RecipeSelectDialogComponent, Recipe | null>, {
        optional: true,
    });

    public readonly searchChanged = output<string>();
    public readonly embedded = input<boolean>(false);
    public readonly excludedRecipeId = input<string | null>(null);
    public readonly recipeSelected = output<Recipe>();
    public readonly createRecipeRequested = output();
    protected readonly searchModel = signal<RecipeSearchFormValues>({
        search: null,
        onlyMine: false,
        category: null,
        maxTotalTime: null,
        caloriesFrom: null,
        caloriesTo: null,
        hasImage: null,
    });
    protected readonly searchForm = form(this.searchModel);
    protected readonly searchValue = computed(() => this.searchModel().search);
    protected readonly onlyMineFilter = computed(() => this.searchModel().onlyMine);
    protected readonly activeFilterCount = computed(() => {
        const filters = this.searchModel();
        return (
            (filters.onlyMine ? 1 : 0) +
            (this.hasTextValue(filters.category) ? 1 : 0) +
            (filters.maxTotalTime !== null ? 1 : 0) +
            (filters.caloriesFrom !== null || filters.caloriesTo !== null ? 1 : 0) +
            (filters.hasImage !== null ? 1 : 0)
        );
    });
    protected readonly hasActiveFilters = computed(() => this.activeFilterCount() > 0);
    protected readonly searchSuffixIcon = computed(() => {
        const search = this.searchValue();
        return search !== null && search.length > 0 ? 'close' : undefined;
    });
    protected readonly recipeItems = computed<RecipeSelectItemViewModel[]>(() =>
        this.recipeData
            .items()
            .filter(recipe => recipe.id !== this.excludedRecipeId())
            .map(recipe => ({
                recipe,
                imageUrl: this.resolveImage(recipe),
            })),
    );

    protected readonly recipeData = new PagedData<Recipe>();
    protected currentPageIndex = 0;
    protected readonly pageSize = RECIPE_SELECT_DIALOG_PAGE_SIZE;
    private readonly requestedPage = signal<{ page: number; filters: RecipeFilters; includePublic: boolean } | undefined>(undefined);
    private readonly pageResource = rxResource({
        params: this.requestedPage,
        stream: ({ params, abortSignal }) =>
            this.recipeSelectFacade.query(params.page, this.pageSize, params.filters, params.includePublic).pipe(
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedPage, page => {
                        this.recipeData.setData(page);
                        this.currentPageIndex = page.page - 1;
                    }),
                ),
                tap({
                    error: acceptCurrentResourceResult({ params, abortSignal }, this.requestedPage, () => {
                        this.recipeData.clearData();
                    }),
                }),
            ),
    });
    protected readonly isLoading = this.pageResource.isLoading;
    protected readonly hasLoadError = computed(() => this.pageResource.status() === 'error');

    private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');

    public constructor() {
        effect(() => {
            this.searchChanged.emit(this.searchValue() ?? '');
        });
        this.loadRecipes(RECIPE_SELECT_DIALOG_FIRST_PAGE);

        toObservable(this.searchValue)
            .pipe(skip(1), debounceTime(this.searchDebounceMs), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.loadRecipes(RECIPE_SELECT_DIALOG_FIRST_PAGE);
            });
    }

    protected loadRecipes(page: number): void {
        this.pageResource.set(undefined);
        this.requestedPage.set({ page, filters: this.buildRecipeFilters(), includePublic: !this.onlyMineFilter() });
    }

    protected retryLoad(): void {
        this.pageResource.reload();
    }

    protected onPageChange(pageIndex: number): void {
        this.scrollToTop();
        this.currentPageIndex = pageIndex;
        this.loadRecipes(pageIndex + RECIPE_SELECT_DIALOG_NEXT_PAGE_OFFSET);
    }

    protected onRecipeClick(recipe: Recipe): void {
        this.handleSelection(recipe);
    }

    protected clearSearch(): void {
        this.searchForm.search().value.set('');
    }

    protected openFilters(): void {
        const currentFilters = this.searchModel();
        this.recipeSelectFacade
            .openFilters(this.toFilterValues(currentFilters))
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === null || result === undefined || this.hasSameFilters(currentFilters, result)) {
                    return;
                }

                this.searchModel.update(value => ({
                    ...value,
                    onlyMine: result.onlyMine,
                    category: result.category,
                    maxTotalTime: result.maxTotalTime,
                    caloriesFrom: result.caloriesFrom,
                    caloriesTo: result.caloriesTo,
                    hasImage: result.hasImage,
                }));
                this.currentPageIndex = 0;
                this.loadRecipes(RECIPE_SELECT_DIALOG_FIRST_PAGE);
            });
    }

    private toFilterValues(filters: RecipeSearchFilterValues): RecipeSelectFilterValues {
        return {
            onlyMine: filters.onlyMine,
            category: filters.category,
            maxTotalTime: filters.maxTotalTime,
            caloriesFrom: filters.caloriesFrom,
            caloriesTo: filters.caloriesTo,
            hasImage: filters.hasImage,
        };
    }

    private resolveImage(recipe: Recipe): string | undefined {
        return resolveRecipeImageUrl(recipe.imageUrl ?? undefined);
    }

    protected onCreateRecipeClick(): void {
        this.createRecipeRequested.emit();
    }

    private handleSelection(recipe: Recipe): void {
        if (!this.embedded() && this.dialogRef !== null) {
            this.dialogRef.close(recipe);
        } else {
            this.recipeSelected.emit(recipe);
        }
    }

    private scrollToTop(): void {
        scrollElementIntoView(this.container().nativeElement);
    }

    private buildRecipeFilters(): RecipeFilters {
        const filters = this.searchModel();
        const recipeFilters: RecipeFilters = {
            search: filters.search ?? undefined,
        };
        if (this.hasTextValue(filters.category)) {
            recipeFilters.category = filters.category;
        }
        if (filters.maxTotalTime !== null) {
            recipeFilters.maxTotalTime = filters.maxTotalTime;
        }
        if (filters.caloriesFrom !== null) {
            recipeFilters.caloriesFrom = filters.caloriesFrom;
        }
        if (filters.caloriesTo !== null) {
            recipeFilters.caloriesTo = filters.caloriesTo;
        }
        if (filters.hasImage !== null) {
            recipeFilters.hasImage = filters.hasImage;
        }

        return recipeFilters;
    }

    private hasSameFilters(current: RecipeSearchFilterValues, next: RecipeSearchFilterValues): boolean {
        return RECIPE_FILTER_COMPARE_KEYS.every(key => (current[key] ?? null) === (next[key] ?? null));
    }

    private hasTextValue(value: string | null): value is string {
        return value !== null && value.trim().length > 0;
    }
}

type RecipeSearchFilterValues = {
    onlyMine: boolean;
    category: string | null;
    maxTotalTime: number | null;
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};

type RecipeSearchFormValues = RecipeSearchFilterValues & {
    search: string | null;
};

const RECIPE_FILTER_COMPARE_KEYS: ReadonlyArray<keyof RecipeSearchFilterValues> = [
    'onlyMine',
    'category',
    'maxTotalTime',
    'caloriesFrom',
    'caloriesTo',
    'hasImage',
];
