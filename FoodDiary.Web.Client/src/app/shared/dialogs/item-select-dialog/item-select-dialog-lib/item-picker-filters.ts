import { computed, DestroyRef, inject, type Signal, signal } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';

import {
    ProductListFiltersDialogComponent,
    type ProductListFiltersDialogData,
    type ProductListFiltersDialogResult,
} from '../../../../features/products/contracts/product-list-filters-dialog';
import {
    RecipeListFiltersDialogComponent,
    type RecipeListFiltersDialogData,
    type RecipeListFiltersDialogResult,
} from '../../../../features/recipes/contracts/recipe-list-filters-dialog';
import { ProductFilters } from '../../../models/product.data';
import { afterOwnedDialogClosed } from '../../../ui/after-owned-dialog-closed';
import type { ItemPickerQuery, ItemPickerTab } from './item-picker-search.service';

function hasFilters(data: ProductListFiltersDialogResult | RecipeListFiltersDialogResult): boolean {
    if (data.onlyMine || data.caloriesFrom !== null || data.caloriesTo !== null || data.hasImage !== null) {
        return true;
    }
    return 'productTypes' in data ? data.productTypes.length > 0 : Boolean(data.category) || data.maxTotalTime !== null;
}

export function injectItemPickerFilters(): {
    query: (tab: ItemPickerTab) => Partial<ItemPickerQuery>;
    open: (tab: ItemPickerTab) => void;
    active: Signal<Record<ItemPickerTab, boolean>>;
} {
    const dialogs = inject(FdUiDialogService);
    const owner = inject(DestroyRef);
    const empty = { onlyMine: false, caloriesFrom: null, caloriesTo: null, hasImage: null };
    const products = signal<ProductListFiltersDialogResult>({ ...empty, productTypes: [] });
    const recipes = signal<RecipeListFiltersDialogResult>({ ...empty, category: null, maxTotalTime: null });
    const active = computed(() => ({ all: false, products: hasFilters(products()), recipes: hasFilters(recipes()) }));
    function query(tab: ItemPickerTab): Partial<ItemPickerQuery> {
        if (tab === 'products') {
            return { productFilters: new ProductFilters({ ...products(), search: null }), onlyMine: products().onlyMine };
        }
        if (tab === 'recipes') {
            const { onlyMine, ...recipeFilters } = recipes();
            return { recipeFilters, onlyMine };
        }
        return {};
    }
    function open(tab: ItemPickerTab): void {
        if (tab === 'products') {
            const ref = dialogs.open<
                ProductListFiltersDialogComponent,
                ProductListFiltersDialogData,
                ProductListFiltersDialogResult | null
            >(ProductListFiltersDialogComponent, { data: products(), size: 'md' });
            afterOwnedDialogClosed(ref, owner).subscribe(result => {
                if (result !== null && result !== undefined) {
                    products.set(result);
                }
            });
        } else if (tab === 'recipes') {
            const ref = dialogs.open<RecipeListFiltersDialogComponent, RecipeListFiltersDialogData, RecipeListFiltersDialogResult | null>(
                RecipeListFiltersDialogComponent,
                { data: { ...recipes(), perServing: true }, size: 'md' },
            );
            afterOwnedDialogClosed(ref, owner).subscribe(result => {
                if (result !== null && result !== undefined) {
                    recipes.set(result);
                }
            });
        }
    }
    return { query, open, active };
}
