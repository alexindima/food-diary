import type { ProductType } from '../../../../../shared/models/product.data';

export type ProductListVisibilityFilter = 'all' | 'mine';

export type ProductListFiltersDialogData = {
    scopeSelectedOnPage?: boolean;
    onlyMine: boolean;
    productTypes: ProductType[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};

export type ProductListFiltersDialogResult = {
    onlyMine: boolean;
    productTypes: ProductType[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};
