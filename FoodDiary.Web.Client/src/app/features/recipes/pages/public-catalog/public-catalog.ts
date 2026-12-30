import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DOCUMENT,
    effect,
    inject,
    input,
    linkedSignal,
    RESPONSE_INIT,
    signal,
    untracked,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { form, FormField } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent, FdUiIconComponent, FdUiInputComponent, FdUiSelectComponent } from 'fd-ui-kit';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { debounceTime, map, type Observable, of, skip, switchMap } from 'rxjs';

import { ActiveFiltersComponent } from '../../../../components/shared/active-filters/active-filters';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { AuthService } from '../../../../services/auth.service';
import { fastingMinute } from '../../../../shared/lib/fasting-time';
import { type MealTypeOption, normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { MINUTES_PER_HOUR, MS_PER_HOUR, MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import { hasInvalidPaginationPage, readPaginationPage, resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { profileDayFormatter } from '../../../../shared/platform/profile-calendar-day';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { PublicCategoryFilterComponent } from '../../components/public-category-filter/public-category-filter';
import { PublicRecipeNavigationComponent } from '../../components/public-navigation/public-navigation';
import { CatalogDiaryFacade, mealTypeAt } from '../../lib/catalog-diary.facade';
import {
    CALORIE_PRESETS,
    CATALOG_SEARCH_LIMIT,
    CATALOG_SORTS,
    type CatalogFilters,
    catalogParams,
    filtersKey,
    firstQueryValue,
    normalizeFilters,
    PROTEIN_PRESETS,
    queryFilters,
    TIME_PRESETS,
} from '../../lib/catalog-filters';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
import { type CatalogNutrition, catalogQuery, type CatalogResults } from '../../lib/catalog-nutrition';
import { PublicCatalogFavoritesFacade } from '../../lib/public-catalog-favorites.facade';
import { PublicRecipesFacade } from '../../lib/public-recipes.facade';
import { normalizeRecipeLanguage } from '../../lib/recipe-language.utils';
import type { PublicRecipe, PublicRecipeFilters } from '../../models/public-recipe.data';
import { CatalogBalanceComponent } from './catalog-balance';
import { CatalogIntroComponent } from './catalog-intro';
import { CatalogResultsComponent } from './catalog-results';
const SEARCH_DELAY_MS = 350;
const FAST = '15';

@Component({
    selector: 'fd-public-recipe-catalog',
    imports: [
        ActiveFiltersComponent,
        CatalogBalanceComponent,
        CatalogIntroComponent,
        CatalogResultsComponent,

        NgTemplateOutlet,
        PageBodyComponent,

        PublicCategoryFilterComponent,
        FormField,
        TranslatePipe,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        PublicRecipeNavigationComponent,
    ],
    templateUrl: './public-catalog.html',
    styleUrl: './public-catalog.scss',
    providers: [PublicRecipesFacade, PublicCatalogFavoritesFacade, CatalogGoalsFacade, CatalogDiaryFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PublicRecipeCatalogComponent {
    protected readonly mobile = inject(ViewportService).isMobile;
    protected readonly favorites = inject(PublicCatalogFavoritesFacade);
    protected readonly goals = inject(CatalogGoalsFacade);
    protected readonly diary = inject(CatalogDiaryFacade);
    private readonly auth = inject(AuthService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly facade = inject(PublicRecipesFacade);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly document = inject(DOCUMENT);
    private readonly browser = inject(BrowserWindowService);
    protected readonly owner = computed(() => (this.auth.isAuthenticated() ? this.auth.getUserId() : null));
    protected readonly expanded = signal(false);
    protected readonly maxLength = CATALOG_SEARCH_LIMIT;
    protected readonly quickCategories = ['', 'breakfast', 'salads', 'soups', 'main_courses', 'snacks'];
    protected readonly fast = FAST;
    public readonly search = input(undefined, { transform: firstQueryValue });
    public readonly category = input(undefined, { transform: firstQueryValue });
    public readonly maxTotalTime = input(undefined, { transform: firstQueryValue });
    public readonly sortBy = input(undefined, { transform: firstQueryValue });
    public readonly language = input(undefined, { transform: firstQueryValue });
    public readonly page = input(undefined, { transform: firstQueryValue });
    public readonly saved = input(undefined, { transform: firstQueryValue });
    public readonly match = input(undefined, { transform: firstQueryValue });
    public readonly meal = input(undefined, { transform: firstQueryValue });
    private readonly selectedMeal = computed(() => normalizeMealType(this.meal()));
    private readonly autoClock = computed(() => {
        if (this.selectedMeal() !== null || this.owner() === null || this.match() === '0' || this.goals.remaining() === null) {
            return null;
        }
        return { calendar: profileDayFormatter(this.goals.zone()), day: this.goals.day() };
    });
    private readonly instant = linkedSignal({ source: this.autoClock, computation: () => new Date() });
    protected readonly mealType = computed(() => this.selectedMeal() ?? mealTypeAt(this.instant(), this.autoClock()?.calendar ?? null));
    private readonly snack = computed(() => this.mealType() === 'SNACK');
    public readonly maxCalories = input(undefined, { transform: firstQueryValue });
    public readonly minProtein = input(undefined, { transform: firstQueryValue });
    protected readonly appLanguage = toSignal(this.translate.onLangChange.pipe(map(event => event.lang)), {
        initialValue: this.translate.getCurrentLang() ?? 'en',
    });
    private readonly routeFilters = computed(() =>
        normalizeFilters(
            {
                search: this.search() ?? '',
                category: this.category() ?? '',
                maxTotalTime: this.maxTotalTime() ?? '',
                maxCalories: this.maxCalories() ?? '',
                minProtein: this.minProtein() ?? '',
                sortBy: this.sortBy() ?? '',
                language: this.language() ?? '',
                saved: this.saved() === '1' && this.owner() !== null,
                match: this.match() !== '0',
            },
            normalizeRecipeLanguage(this.appLanguage()),
        ),
    );
    protected readonly filters = linkedSignal(() => this.routeFilters());
    protected readonly filterForm = form(this.filters);
    protected readonly timeOptions = computed(() => {
        const selected = this.filterForm.maxTotalTime().value();
        const times = selected.length > 0 && !TIME_PRESETS.includes(selected) ? [...TIME_PRESETS, selected] : TIME_PRESETS;
        return this.options(times, 'PUBLIC_RECIPES.ANY_TIME', 'PUBLIC_RECIPES.TIME_UP_TO');
    });
    protected readonly calorieOptions = computed(() =>
        this.options(CALORIE_PRESETS, 'PUBLIC_RECIPES.CATALOG_UI.ANY', 'PUBLIC_RECIPES.CATALOG_UI.UP_TO'),
    );
    protected readonly proteinOptions = computed(() =>
        this.options(PROTEIN_PRESETS, 'PUBLIC_RECIPES.CATALOG_UI.ANY', 'PUBLIC_RECIPES.CATALOG_UI.AT_LEAST'),
    );
    protected readonly sortOptions = computed(() => {
        this.appLanguage();
        return Object.entries(CATALOG_SORTS).map(([value, key]) => ({ value, label: this.translate.instant(key) }));
    });
    protected readonly languages = computed(() => {
        this.appLanguage();
        return ['', 'ru', 'en'].map(value => ({
            value,
            label: this.translate.instant(`RECIPE_LANGUAGE.${value.length > 0 ? value.toUpperCase() : 'ALL'}`),
        }));
    });
    protected readonly chips = computed(() => {
        const language = normalizeRecipeLanguage(this.appLanguage());
        const filters = this.filters();
        const entries = [
            { id: 'maxTotalTime', options: this.timeOptions(), initial: '' },
            { id: 'maxCalories', options: this.calorieOptions(), initial: '' },
            { id: 'minProtein', options: this.proteinOptions(), initial: '' },
            { id: 'language', options: this.languages(), initial: language },
            { id: 'sortBy', options: this.sortOptions(), initial: 'newest' },
        ] as const;
        return entries.flatMap(({ id, options, initial }) => {
            const value = filters[id];
            const selected = options.find(option => option.value === value);
            if (value === initial || selected === undefined) {
                return [];
            }
            const label = this.chipLabel(id, value, selected.label);
            return [{ id, label, initial }];
        });
    });
    private readonly invalidUrlPage = computed(() => hasInvalidPaginationPage(this.page() ?? null));
    private readonly pendingDraft = computed(() => filtersKey(this.filters()) !== filtersKey(this.routeFilters()));
    // A draft can be cleared before its debounce expires. Only the committed URL cancels a request.
    private readonly catalog = rxResource({
        params: () => {
            const filters = this.routeFilters();
            if (filters.match && this.goals.loading()) {
                return undefined;
            }
            const remaining = filters.match ? this.goals.remaining() : null;
            return {
                query: { ...queryFilters(filters), page: readPaginationPage(this.page() ?? null) },
                remaining,
                snack: remaining !== null && this.snack(),
                owner: filters.saved ? this.owner() : null,
            };
        },
        stream: ({ params }) => this.lookup(params.query, params.remaining, params.snack),
    });
    private readonly current = computed(() => (this.catalog.hasValue() ? this.catalog.value() : null));
    protected readonly failed = computed(() => !this.pendingDraft() && this.catalog.error() !== undefined);
    protected readonly loading = computed(
        () => this.pendingDraft() || this.catalog.isLoading() || (!this.failed() && this.current() === null),
    );
    private readonly retained = linkedSignal<string | null, CatalogResults | null>({
        source: this.owner,
        computation: (owner, previous) => this.current() ?? (previous?.source === owner && this.loading() ? previous.value : null),
    });
    protected readonly results = this.retained.asReadonly();
    public constructor() {
        const response = inject(RESPONSE_INIT, { optional: true });
        if (response !== null) {
            effect(() => {
                if (this.failed()) {
                    response.status = HTTP_STATUS.ServiceUnavailable;
                }
            });
        }
        this.watchMealTime();
        toObservable(this.filters)
            .pipe(skip(1), debounceTime(SEARCH_DELAY_MS), takeUntilDestroyed())
            .subscribe(() => {
                if (this.pendingDraft()) {
                    this.changePage(0);
                }
            });
        effect(() => {
            const data = this.current();
            if (data === null || this.pendingDraft()) {
                return;
            }
            const currentPage = readPaginationPage(this.page() ?? null);
            const valid = resolvePaginationPage(currentPage, data.page.totalPages);
            const filters = this.routeFilters();
            if (
                valid !== currentPage ||
                this.invalidUrlPage() ||
                (this.category() ?? '') !== filters.category ||
                (this.search() ?? '') !== filters.search
            ) {
                untracked(() => {
                    this.writePage(valid, true);
                });
            }
        });
        effect(() => {
            const message = this.favorites.message();
            if (message !== null) {
                untracked(() => {
                    if (message === 'PUBLIC_RECIPES.ACTION_ERROR') {
                        this.toast.error(this.translate.instant(message));
                    } else {
                        this.toast.success(this.translate.instant(message));
                    }
                });
            }
        });
    }

    private watchMealTime(): void {
        const view = this.document.defaultView;
        if (view === null || !this.browser.isAvailable()) {
            return;
        }
        effect(onCleanup => {
            const clock = this.autoClock();
            if (clock === null) {
                return;
            }
            const refresh = (): void => {
                if (this.document.visibilityState === 'visible') {
                    this.instant.set(new Date());
                }
            };
            // Meal boundaries fall on whole profile hours, including in zones with fractional UTC offsets.
            const now = this.instant();
            const minute = fastingMinute(now, clock.calendar?.resolvedOptions().timeZone) % MINUTES_PER_HOUR;
            const delay = MS_PER_HOUR - minute * MS_PER_MINUTE - (now.getTime() % MS_PER_MINUTE);
            const timer = this.browser.setTimeout(refresh, delay);
            this.document.addEventListener('visibilitychange', refresh);
            view.addEventListener('focus', refresh);
            onCleanup(() => {
                this.browser.clearTimeout(timer);
                this.document.removeEventListener('visibilitychange', refresh);
                view.removeEventListener('focus', refresh);
            });
        });
    }

    private options(presets: string[], empty: string, key: string): Array<{ value: string; label: string }> {
        this.appLanguage();
        return [
            { value: '', label: this.translate.instant(empty) },
            ...presets.map(value => ({ value, label: this.translate.instant(key, { minutes: Number(value), value }) })),
        ];
    }

    private chipLabel(id: string, value: string, label: string): string {
        if (id === 'minProtein') {
            return this.translate.instant('PUBLIC_RECIPES.CATALOG_UI.PROTEIN_CHIP', { value });
        }
        if (id === 'language' && value.length > 0) {
            return this.translate.instant(`PUBLIC_RECIPES.CATALOG_UI.LANGUAGE_${value.toUpperCase()}`);
        }
        return label;
    }

    private lookup(query: PublicRecipeFilters, remaining: CatalogNutrition | null, snack: boolean): Observable<CatalogResults> {
        return this.facade.query(catalogQuery(query, remaining, snack)).pipe(
            map(page => ({ page, remaining })),
            switchMap(result => {
                if (remaining === null || result.page.totalItems > 0) {
                    return of(result);
                }
                // Only promise that disabling matching will help if the same criteria have results without goals.
                return this.facade.query({ ...query, page: 1 }).pipe(map(all => ({ ...result, limitedByGoals: all.totalItems > 0 })));
            }),
        );
    }

    protected removeFilter(id: string): void {
        const chip = this.chips().find(item => item.id === id);
        if (chip !== undefined) {
            this.apply({ [chip.id]: chip.initial });
        }
    }

    protected async toggleFavoriteAsync(recipe: PublicRecipe): Promise<void> {
        await this.favorites.toggleAsync(recipe);
        if (this.routeFilters().saved && this.favorites.message() === 'PUBLIC_RECIPES.REMOVED') {
            this.catalog.reload();
        }
    }

    protected async addAsync(recipe: PublicRecipe, portions: number): Promise<void> {
        const mealType = (this.results()?.remaining ?? null) === null ? undefined : this.mealType();
        if (await this.diary.chooseAsync(recipe, this.goals.remaining(), portions, mealType)) {
            this.catalog.reload();
        }
    }

    protected updateSearch(value: string | number | null): void {
        this.filterForm.search().value.set(String(value ?? ''));
    }

    protected changePage(index: number): void {
        this.writePage(index + 1);
    }

    protected changeMeal(meal: MealTypeOption): void {
        this.writePage(1, false, meal);
    }

    private writePage(page: number, replaceUrl = false, meal = this.selectedMeal()): void {
        const queryParams = { ...catalogParams(this.filters(), page), meal };
        void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl });
    }

    protected apply(patch: Partial<CatalogFilters>): void {
        this.filters.update(filters => ({ ...filters, ...patch }));
        this.changePage(0);
    }

    protected retry(): void {
        this.catalog.reload();
    }

    protected reset(): void {
        this.apply({
            search: '',
            category: '',
            maxTotalTime: '',
            maxCalories: '',
            minProtein: '',
            language: normalizeRecipeLanguage(this.appLanguage()),
            sortBy: 'newest',
        });
    }
}
