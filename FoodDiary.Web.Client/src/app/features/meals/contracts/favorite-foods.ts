import { type DestroyRef, InjectionToken } from '@angular/core';
import type { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { defer, EMPTY, type Observable, switchMap } from 'rxjs';

import type { FavoriteMeal } from '../../../shared/models/meal.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import type { FavoriteProduct } from '../../../shared/models/product.data';
import type { FavoriteRecipe } from '../../../shared/models/recipe.data';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';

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

export function openFavoriteFoods(dialog: FdUiDialogService, owner: DestroyRef, data: FavoriteFoodsData): Observable<boolean | undefined> {
    return defer(async () => import('../dialogs/favorite-foods-dialog/favorite-foods-dialog')).pipe(
        switchMap(({ FavoriteFoodsDialogComponent }) => {
            if (owner.destroyed) {
                return EMPTY;
            }
            const ref = dialog.open<InstanceType<typeof FavoriteFoodsDialogComponent>, FavoriteFoodsData, boolean>(
                FavoriteFoodsDialogComponent,
                { preset: 'list', size: 'md', data },
            );
            return afterOwnedDialogClosed(ref, owner);
        }),
    );
}
