import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, map, type Observable, of, type Subscription, switchMap, timer } from 'rxjs';

import { APP_SEARCH_DEBOUNCE_MS } from '../../../../config/runtime-ui.tokens';
import { INGREDIENT_PRODUCTS } from '../../../../features/products/contracts/product-lookup';
import { INGREDIENT_RECIPES } from '../../../../features/recipes/contracts/recipe-lookup';
import type { PageOf } from '../../../models/page-of.data';
import { type Product, ProductFilters, type ProductOverview } from '../../../models/product.data';
import type { Recipe, RecipeFilters, RecipeOverview } from '../../../models/recipe.data';
import type { ItemSelection } from './item-select-dialog.types';

const PAGE_SIZE = 10;
const RECENT_PER_TYPE = 3;

export type ItemPickerTab = 'all' | 'products' | 'recipes';
export type ItemPickerQuery = {
    tab: ItemPickerTab;
    search: string;
    favorites: boolean;
    excludedRecipeId?: string | null;
    onlyMine?: boolean;
    productFilters?: ProductFilters;
    recipeFilters?: RecipeFilters;
};
type Food = Exclude<ItemSelection, { type: 'Text' }>;
export type ItemPickerEntry = Food & { key: string };
type PickerPage = {
    entries: ItemPickerEntry[];
    recentCount: number;
    nextProducts: number | null;
    nextRecipes: number | null;
};

export function itemPickerKey(item: Food): string {
    return item.type === 'Product' ? `product:${item.product.id}` : `recipe:${item.recipe.id}`;
}

function append(entries: Map<string, ItemPickerEntry>, food: Food): void {
    const key = itemPickerKey(food);
    if (!entries.has(key)) {
        entries.set(key, { ...food, key });
    }
}

// Interleave the two ordered result sets without hiding exact product hits behind recipe suggestions.
function appendRows(entries: Map<string, ItemPickerEntry>, products: Product[], recipes: Recipe[], excluded?: string | null): void {
    for (let index = 0; index < Math.max(products.length, recipes.length); index++) {
        const product = products[index];
        const recipe = recipes[index];
        if (product !== undefined) {
            append(entries, { type: 'Product', product });
        }
        if (recipe !== undefined && recipe.id !== excluded) {
            append(entries, { type: 'Recipe', recipe });
        }
    }
}

function nextPage(page?: Pick<PageOf<unknown>, 'page' | 'totalPages'>): number | null {
    return page !== undefined && page.page < page.totalPages ? page.page + 1 : null;
}

function productFilters(search: string, filters: ProductFilters = {}): ProductFilters {
    const { productTypes, caloriesFrom, caloriesTo, hasImage } = filters;
    return new ProductFilters({ search, productTypes, caloriesFrom, caloriesTo, hasImage });
}

function includePreview(query: ItemPickerQuery, previous: PickerPage | null): boolean {
    return previous === null && query.tab === 'all' && !query.favorites && query.search.length === 0;
}

type PickerSources = {
    products: Pick<ProductOverview, 'allProducts' | 'recentItems'> | null;
    recipes: Pick<RecipeOverview, 'allRecipes' | 'recentItems'> | null;
};

function mergePage(
    previous: PickerPage | null,
    { products, recipes }: PickerSources,
    showRecent: boolean,
    excluded?: string | null,
): PickerPage {
    const entries = new Map<string, ItemPickerEntry>();
    let recentCount = 0;
    if (previous !== null) {
        previous.entries.forEach(item => entries.set(item.key, item));
        recentCount = previous.recentCount;
    } else if (showRecent) {
        appendRows(entries, products === null ? [] : products.recentItems, recipes === null ? [] : recipes.recentItems, excluded);
        recentCount = entries.size;
    }
    appendRows(entries, products === null ? [] : products.allProducts.data, recipes === null ? [] : recipes.allRecipes.data, excluded);
    return {
        entries: [...entries.values()],
        recentCount,
        nextProducts: nextPage(products?.allProducts),
        nextRecipes: nextPage(recipes?.allRecipes),
    };
}

// eslint-disable-next-line @angular-eslint/use-injectable-provided-in -- Requests and paging cursors belong to one dialog.
@Injectable()
export class ItemPickerSearchService {
    private readonly products = inject(INGREDIENT_PRODUCTS);
    private readonly recipes = inject(INGREDIENT_RECIPES);
    private readonly delay = inject(APP_SEARCH_DEBOUNCE_MS);
    private readonly destroyRef = inject(DestroyRef);
    private readonly page = signal<PickerPage | null>(null);
    private query: ItemPickerQuery | null = null;
    private request?: Subscription;

    public readonly entries = computed(() => this.page()?.entries ?? []);
    public readonly recentCount = computed(() => this.page()?.recentCount ?? 0);
    public readonly loading = signal(false);
    public readonly error = signal(false);
    public readonly hasMore = computed(() => {
        const page = this.page();
        return page !== null && (page.nextProducts !== null || page.nextRecipes !== null);
    });

    public load(query: ItemPickerQuery, debounce = false): void {
        this.pause();
        this.page.set(null);
        this.query = { ...query, search: query.search.trim() };
        this.fetch(this.query, null, debounce && this.query.search.length > 0);
    }

    public pause(): void {
        this.request?.unsubscribe();
        this.loading.set(false);
    }

    public loadMore(): void {
        if (this.query !== null && this.hasMore() && !this.loading()) {
            this.fetch(this.query, this.page());
        }
    }

    public retry(): void {
        if (this.query !== null && this.error() && !this.loading()) {
            this.fetch(this.query, this.page());
        }
    }

    private fetch(query: ItemPickerQuery, previous: PickerPage | null, debounce = false): void {
        this.loading.set(true);
        this.error.set(false);
        this.request = (debounce ? timer(this.delay) : of(0))
            .pipe(
                switchMap(() => this.read(query, previous)),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: page => {
                    this.page.set(page);
                    this.loading.set(false);
                },
                error: () => {
                    this.loading.set(false);
                    this.error.set(true);
                },
            });
    }

    private read(query: ItemPickerQuery, previous: PickerPage | null): Observable<PickerPage> {
        const productPage = previous === null ? 1 : previous.nextProducts;
        const recipePage = previous === null ? 1 : previous.nextRecipes;
        const showRecent = includePreview(query, previous);
        const common = { limit: PAGE_SIZE, recentLimit: showRecent ? RECENT_PER_TYPE : 1, includePublic: query.onlyMine !== true };
        return forkJoin({
            products:
                productPage === null || query.tab === 'recipes'
                    ? of(null)
                    : this.products({
                          ...common,
                          page: productPage,
                          favoritesOnly: query.favorites,
                          filters: productFilters(query.search, query.productFilters),
                      }),
            recipes: recipePage === null || query.tab === 'products' ? of(null) : this.readRecipes(query, recipePage, common),
        }).pipe(map(sources => mergePage(previous, sources, showRecent, query.excludedRecipeId)));
    }

    private readRecipes(
        query: ItemPickerQuery,
        page: number,
        common: { limit: number; recentLimit: number; includePublic: boolean },
    ): Observable<Pick<RecipeOverview, 'allRecipes' | 'recentItems'>> {
        return this.recipes({
            ...common,
            page,
            scope: query.favorites ? 'favorites' : undefined,
            excludedRecipeId: query.excludedRecipeId ?? undefined,
            filters: { ...query.recipeFilters, search: query.search.length > 0 ? query.search : undefined },
        });
    }
}
