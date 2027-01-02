import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../../shared/i18n/localized-number.pipe';
import { type Product, readProductNutrient } from '../../../../../../shared/models/product.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../../shared/models/semantics/meal-quantity';
import { ProductThumbnailComponent } from '../../product-catalog/product-thumbnail';
import { PRODUCT_PORTION_PREVIEW_COUNT } from '../../product-list.config';
import type { ProductCardViewModel } from '../../product-list.types';

@Component({
    selector: 'fd-product-list-groups',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, FdUiIconComponent, LocalizedNumberPipe, ProductThumbnailComponent],
    templateUrl: './product-list-groups.html',
    styleUrl: './product-list-groups.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductListGroupsComponent {
    public readonly recentItems = input.required<ProductCardViewModel[]>();
    public readonly history = input(false);
    public readonly repeat = output<Product>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly portions = computed(() => {
        const items = this.recentItems().flatMap(item => {
            const product = item.product;
            const amount = product.lastPortionAmount;
            if (
                amount === null ||
                amount === undefined ||
                !Number.isFinite(amount) ||
                amount <= 0 ||
                amount > MAXIMUM_CONSUMED_QUANTITY ||
                !(product.baseAmount > 0)
            ) {
                return [];
            }
            const calories = readProductNutrient(product, 'caloriesPerBase');
            return [{ item, amount, calories: calories === null ? null : (calories * amount) / product.baseAmount }];
        });
        return this.history() ? items : items.slice(0, PRODUCT_PORTION_PREVIEW_COUNT);
    });
}
