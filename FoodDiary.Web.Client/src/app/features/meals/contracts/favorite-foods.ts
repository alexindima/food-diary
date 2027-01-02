import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { FavoriteMeal } from '../../../shared/models/meal.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { FavoriteProduct } from '../../../shared/models/product.data';
import type { FavoriteRecipe } from '../../../shared/models/recipe.data';

export type FavoritesTab = 'overview' | 'products' | 'recipes' | 'meals';

export type FavoriteFoodsData = {
    tab: FavoritesTab;
    day?: Date;
    zone?: string;
    repeat?: (favorite: FavoriteMeal, refresh: () => void) => Observable<boolean>;
    removeMeal?: (meal: FavoriteMeal) => Observable<boolean>;
    restoreMeal?: (meal: FavoriteMeal) => Observable<boolean>;
    changed?: () => void;
};

export type PortionActions<T> = {
    page: (page: number, limit: number, search: string) => Observable<PageOf<T>>;
    save: (favorite: T, amount: number | null) => Observable<T>;
    remove: (favorite: T) => Observable<void>;
    restore: (favorite: T) => Observable<T>;
};

export const FAVORITE_PRODUCTS = new InjectionToken<PortionActions<FavoriteProduct>>('FavoriteProducts');
export const FAVORITE_RECIPES = new InjectionToken<PortionActions<FavoriteRecipe>>('FavoriteRecipes');
