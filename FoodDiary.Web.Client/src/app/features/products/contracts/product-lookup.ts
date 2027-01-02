import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { PageOf } from '../../../shared/models/page-of.data';
import type { Product, ProductFilters, ProductOverview } from '../../../shared/models/product.data';
import type { ProductId } from '../../../shared/models/semantics/entity-id';
import type { OpenFoodFactsProduct } from '../models/open-food-facts.data';

export type { OpenFoodFactsProduct } from '../models/open-food-facts.data';

export type ProductLookup = (id: ProductId) => Observable<Product | null>;
export const PRODUCT_LOOKUP = new InjectionToken<ProductLookup>('ProductLookup');

export type RecentProducts = (limit: number) => Observable<Product[]>;
export const RECENT_PRODUCTS = new InjectionToken<RecentProducts>('RecentProducts');

export type ProductPicker = {
    recentPortions: (limit: number) => Observable<Product[]>;
    favorites: (page: number, limit: number, search?: string) => Observable<PageOf<Product>>;
    products: (page: number, limit: number, search?: string) => Observable<PageOf<Product>>;
    byBarcode: (barcode: string, page: number, limit: number) => Observable<PageOf<Product>>;
};
export const PRODUCT_PICKER = new InjectionToken<ProductPicker>('ProductPicker');

export type IngredientProducts = (query: {
    page: number;
    limit: number;
    filters: ProductFilters;
    includePublic: boolean;
    recentLimit: number;
    favoritesOnly: boolean;
}) => Observable<Pick<ProductOverview, 'recentItems' | 'allProducts'>>;
export const INGREDIENT_PRODUCTS = new InjectionToken<IngredientProducts>('IngredientProducts');

export type ExternalBarcodeLookup = (barcode: string) => Observable<OpenFoodFactsProduct | null>;
export const EXTERNAL_BARCODE_LOOKUP = new InjectionToken<ExternalBarcodeLookup>('ExternalBarcodeLookup');
