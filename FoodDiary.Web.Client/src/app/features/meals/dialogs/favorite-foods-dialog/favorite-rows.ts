import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveProductImageUrl } from '../../../../shared/lib/product-image.util';
import { resolveRecipeImageUrl } from '../../../../shared/lib/recipe-image.util';
import { ProductType } from '../../../../shared/models/product.data';
import { FavoriteFoodsFacade } from '../../lib/favorites/favorite-foods.facade';
import type { PortionRow } from '../../lib/favorites/favorite-portions';
import { FavoriteQuantityComponent } from './favorite-quantity';
@Component({
    selector: 'fd-favorite-rows',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, FavoriteQuantityComponent],
    templateUrl: './favorite-rows.html',
    styleUrl: './favorite-foods-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteRowsComponent {
    protected readonly vm = inject(FavoriteFoodsFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly editing = signal<string | null>(null);
    protected readonly foods = computed(() =>
        this.vm.rows().map(row => ({
            ...row,
            caption:
                row.amount !== row.standard
                    ? 'FAVORITE_FOODS.ONCE'
                    : row.saved
                      ? 'FAVORITE_FOODS.PERSONAL'
                      : 'recipeId' in row.food
                        ? 'MEAL_PICKER.RECIPE'
                        : 'FAVORITE_FOODS.DEFAULT',
            image:
                'productId' in row.food
                    ? resolveProductImageUrl(row.food.imageUrl, ProductType.Unknown)
                    : (resolveRecipeImageUrl(row.food.imageUrl) ?? 'assets/images/stubs/receipt.png'),
        })),
    );
    protected edit(row: PortionRow): void {
        this.editing.update(key => (key === row.key ? null : row.key));
    }
}
