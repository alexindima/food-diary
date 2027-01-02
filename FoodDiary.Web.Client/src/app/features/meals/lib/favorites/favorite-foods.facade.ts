import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { defaultIfEmpty, finalize, forkJoin, from, map, mergeMap, type Observable, of, switchMap, timer, toArray } from 'rxjs';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { FavoriteMeal } from '../../../../shared/models/meal.data';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { profileMealInstant } from '../../../../shared/platform/profile-instant';
import { PRODUCT_LOOKUP } from '../../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../../recipes/contracts/recipe-lookup';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES, type FavoriteFoodsData, type FavoritesTab } from '../../contracts/favorite-foods';
import { MealListFacade } from '../list/meal-list.facade';
import { type QuickMealItem, QuickMealService } from '../quick/quick-meal.service';
import { injectMealDayBalance, remainingAfterMeal } from '../quick/quick-meal-balance.facade';
import { hasQuickMealBalanceData, quickMealDisplayBalance } from '../quick/quick-meal-nutrition';
import {
    type Choice,
    draftProjection,
    type Favorite,
    type FavoriteFood,
    freshProductPortion,
    freshRecipePortion,
    portionChoice,
    type PortionRow,
    portionRow,
} from './favorite-portions';

const SIZE = 10;
const SEARCH_DELAY = 250;
const CONCURRENT_LOOKUPS = 4;
const OVERVIEW_LIMIT = 3;
type Results = { foods: FavoriteFood[]; meals: FavoriteMeal[]; count: number; page: number };
type Removed = { label: string | null; row: Favorite; choice?: Choice };

function readPage<T>(page: number, request: (page: number) => Observable<PageOf<T>>): Observable<PageOf<T>> {
    return request(page).pipe(
        switchMap(result => {
            const last = Math.max(result.totalPages, 1);
            return page > last && result.totalItems > 0 ? request(last) : of(result);
        }),
    );
}

@Injectable()
export class FavoriteFoodsFacade {
    private readonly products = inject(FAVORITE_PRODUCTS);
    private readonly recipes = inject(FAVORITE_RECIPES);
    private readonly meals = inject(FavoriteMealService);
    private readonly details = inject(MealListFacade);
    private readonly lookupProduct = inject(PRODUCT_LOOKUP);
    private readonly lookupRecipe = inject(RECIPE_LOOKUP);
    private readonly owner = inject(DestroyRef);
    public readonly data = inject<FavoriteFoodsData>(FD_UI_DIALOG_DATA);
    public readonly draft = inject(QuickMealService);
    private readonly language = injectCurrentLanguage();
    public readonly active = this.draft.captureDraftSession();

    private readonly seed = this.draft.createDefaultDetails(
        this.data.day !== undefined && this.data.zone !== undefined ? profileMealInstant(this.data.day, this.data.zone) : undefined,
    );
    public readonly when = computed(() =>
        this.draft.hasItems() ? this.draft.details() : { ...this.seed, mealType: this.seed.suggestedMealType },
    );
    public readonly tab = signal(this.data.tab);
    public readonly search = signal('');
    public readonly page = signal(1);
    public readonly size = SIZE;
    public readonly selectedOnly = signal(false);
    public readonly pending = signal(false);
    public readonly error = signal('');
    public readonly focus = signal<string | null>(null);
    public readonly removed = signal<Removed[]>([]);
    private readonly choices = signal(new Map<string, Choice>());
    private readonly generation = signal(0);
    private readonly results = rxResource({
        params: () =>
            this.active()
                ? { tab: this.tab(), page: this.page(), search: this.search(), language: this.language(), generation: this.generation() }
                : undefined,
        stream: ({ params }) =>
            (params.search.length > 0 ? timer(SEARCH_DELAY) : of(0)).pipe(
                switchMap(() => this.request(params.tab, params.page, params.search)),
            ),
    });
    public readonly loading = this.results.isLoading;
    public readonly failed = computed(() => this.results.error() !== undefined);
    public readonly list = computed(() => (this.results.hasValue() ? this.results.value() : null));
    public readonly selected = computed(() =>
        [...this.choices().values()].filter(choice => choice.selected).map(choice => portionRow(choice, this.draft.items())),
    );
    public readonly rows = computed(() =>
        this.selectedOnly()
            ? this.selected()
            : (this.list()?.foods ?? []).map(food => portionRow(this.choices().get(food.id) ?? portionChoice(food), this.draft.items())),
    );
    public readonly canApply = computed(
        () =>
            this.selected().length > 0 &&
            this.selected().every(row => row.valid) &&
            this.active() &&
            !this.pending() &&
            !this.draft.isSaving(),
    );
    public readonly projection = computed(() => draftProjection(this.draft.items(), this.selected()));
    public readonly valid = computed(() => this.selected().every(row => row.valid));
    public readonly totals = computed(() => this.projection().totals);
    private readonly complete = computed(() => this.valid() && hasQuickMealBalanceData(this.totals()));
    public readonly balance = injectMealDayBalance(this.when, this.complete, this.active);
    public readonly remaining = computed(() => {
        const day = this.balance.result();
        const totals = this.totals();
        return day === null || day === 'incomplete' || !hasQuickMealBalanceData(totals)
            ? null
            : quickMealDisplayBalance(remainingAfterMeal(day, totals)).calories;
    });

    private request(tab: FavoritesTab, page: number, search: string): Observable<Results> {
        switch (tab) {
            case 'overview': {
                return forkJoin({
                    products: this.products.page(1, OVERVIEW_LIMIT, search),
                    recipes: this.recipes.page(1, OVERVIEW_LIMIT, search),
                    meals: this.meals.getPage(1, 1, search),
                }).pipe(
                    map(({ products, recipes, meals }) => ({
                        foods: [...products.data, ...recipes.data]
                            .sort((a, b) => b.createdAtUtc.localeCompare(a.createdAtUtc))
                            .slice(0, OVERVIEW_LIMIT),
                        meals: meals.data,
                        count: 0,
                        page: 1,
                    })),
                );
            }
            case 'meals': {
                return readPage(page, p => this.meals.getPage(p, SIZE, search)).pipe(
                    map(result => ({ foods: [], meals: result.data, count: result.totalItems, page: result.page })),
                );
            }
            case 'recipes':
            case 'products': {
                const source = tab === 'products' ? this.products : this.recipes;
                return readPage<FavoriteFood>(page, p => source.page(p, SIZE, search)).pipe(
                    map(result => ({ foods: result.data, meals: [], count: result.totalItems, page: result.page })),
                );
            }
        }
    }

    public refresh(): void {
        this.page.set(this.list()?.page ?? this.page());
        this.generation.update(v => v + 1);
    }

    public change(food: FavoriteFood, update: Partial<Omit<Choice, 'food'>>): void {
        this.error.set('');
        this.choices.update(current => new Map(current).set(food.id, { ...(current.get(food.id) ?? portionChoice(food)), ...update }));
        if (this.selected().length === 0) {
            this.selectedOnly.set(false);
        }
    }

    public save(row: PortionRow, reset = false): void {
        const food = row.food;
        if (!reset && !row.valid) {
            return;
        }
        const amount = reset ? null : row.amount;
        const request = 'productId' in food ? this.products.save(food, amount) : this.recipes.save(food, amount);
        this.run<FavoriteFood>(request, result => {
            this.choices.update(current =>
                new Map(current).set(result.id, { ...portionChoice(result), selected: row.selected, replace: row.replace }),
            );
            this.changed();
        });
    }

    public remove(row: Favorite): void {
        const request =
            'mealId' in row
                ? (this.data.removeMeal?.(row) ?? this.meals.remove(row.id))
                : 'productId' in row
                  ? this.products.remove(row)
                  : this.recipes.remove(row);
        this.run<boolean | void>(request, ok => {
            if (ok === false) {
                this.error.set('MEAL_FAVORITES.REMOVE_ERROR');
                return;
            }
            this.focus.set('undo');
            const label = row.name ?? ('productName' in row ? row.productName : 'recipeName' in row ? row.recipeName : null);
            this.removed.update(previous => [{ row, label, choice: this.choices().get(row.id) }, ...previous]);
            this.forget(row.id);
            this.changed();
        });
    }

    public undo(entry: Removed): void {
        const { row, choice } = entry;
        const request =
            'mealId' in row
                ? (this.data.restoreMeal?.(row).pipe(map(ok => (ok ? row : null))) ?? this.meals.restore(row.id))
                : 'productId' in row
                  ? this.products.restore(row)
                  : this.recipes.restore(row);
        this.run<Favorite | null>(request, restored => {
            if (restored === null) {
                this.error.set('MEAL_FAVORITES.RESTORE_ERROR');
                this.focus.set('undo');
                return;
            }
            if (choice !== undefined && !('mealId' in restored)) {
                this.choices.update(current => new Map(current).set(restored.id, { ...choice, food: restored }));
            }
            this.focus.set(restored.id);
            this.removed.update(previous => previous.filter(value => value !== entry));
            this.changed();
        });
    }

    private changed(): void {
        this.data.changed?.();
        this.refresh();
    }

    private forget(id: string): void {
        const next = new Map(this.choices());
        next.delete(id);
        this.choices.set(next);
        if (this.selected().length === 0) {
            this.selectedOnly.set(false);
        }
    }

    public repeat(row: FavoriteMeal, done: () => void): void {
        const refresh = (): void => {
            this.refresh();
        };
        const day = this.balance.day();
        const request =
            this.data.repeat?.(row, refresh) ??
            this.details.repeatMeal(
                row,
                { date: new Date(`${day ?? this.when().date}T12:00`) },
                {
                    timeZoneId: this.details.profileZone() ?? undefined,
                    mealTypes: [],
                    caloriesFrom: null,
                    caloriesTo: null,
                    hasImage: null,
                    hasAiSession: null,
                    dateRange: null,
                },
                refresh,
            );
        this.run(request, ok => {
            if (ok) {
                done();
            } else {
                this.error.set('MEAL_FAVORITES.ADD_ERROR');
            }
        });
    }

    public apply(done: () => void): void {
        if (!this.canApply()) {
            return;
        }
        const original = this.draft.items();
        const details = this.draft.details();
        const selection = this.selected();
        const request = from(selection).pipe(
            mergeMap(
                row =>
                    this.readFresh(row).pipe(
                        defaultIfEmpty(null),
                        map(item => ({ row, item })),
                    ),
                CONCURRENT_LOOKUPS,
            ),
            toArray(),
        );
        this.run(request, results => {
            const stale = results.filter(result => result.item === null);
            if (stale.length > 0) {
                for (const { row } of stale) {
                    this.forget(row.food.id);
                }
                this.refresh();
                this.error.set('FAVORITE_FOODS.CHANGED');
                return;
            }
            const byKey = new Map(results.map(({ row, item }) => [row.key, item]));
            const fresh = selection
                .map(row => byKey.get(row.key))
                .filter((item): item is QuickMealItem => item !== null && item !== undefined);
            if (
                this.draft.details() !== details ||
                fresh.length !== selection.length ||
                !this.draft.applyFavoritePortions(original, fresh, this.seed)
            ) {
                this.error.set('FAVORITE_FOODS.DRAFT_CHANGED');
                return;
            }
            done();
        });
    }

    private readFresh({ food, total }: PortionRow): Observable<QuickMealItem | null> {
        return 'productId' in food
            ? this.lookupProduct(food.productId).pipe(map(value => freshProductPortion(food, total, value)))
            : this.lookupRecipe.getById(food.recipeId).pipe(map(value => freshRecipePortion(food, total, value)));
    }

    private run<T>(request: Observable<T>, success: (value: T) => void): void {
        if (this.pending() || !this.active()) {
            return;
        }
        this.pending.set(true);
        this.error.set('');
        request
            .pipe(
                takeUntilDestroyed(this.owner),
                finalize(() => {
                    this.pending.set(false);
                }),
            )
            .subscribe({
                next: result => {
                    if (this.active()) {
                        success(result);
                    }
                },
                error: () => {
                    this.error.set('FAVORITE_FOODS.ERROR');
                },
            });
    }
}
