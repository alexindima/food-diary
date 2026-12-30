import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { createImageFailureState, FdUiIconComponent } from 'fd-ui-kit';

import { ProductType } from '../../../../../shared/models/product.data';
import type { ProductCardViewModel } from '../product-list.types';

// Category icons keep photo-less lists lightweight and distinguish them from actual product photos.
const placeholders: Record<ProductType, { icon: string; color: string }> = {
    [ProductType.Meat]: { icon: 'lunch_dining', color: 'var(--fd-color-nutrition-fiber-text)' },
    [ProductType.Fruit]: { icon: 'apple', color: 'var(--fd-color-nutrition-fiber-text)' },
    [ProductType.Vegetable]: { icon: 'eco', color: 'var(--fd-color-nutrition-proteins-text)' },
    [ProductType.Cheese]: { icon: 'restaurant', color: 'var(--fd-color-nutrition-fats-text)' },
    [ProductType.Dairy]: { icon: 'egg', color: 'var(--fd-color-nutrition-carbs-text)' },
    [ProductType.Seafood]: { icon: 'water', color: 'var(--fd-color-nutrition-carbs-text)' },
    [ProductType.Grain]: { icon: 'grain', color: 'var(--fd-color-nutrition-fats-text)' },
    [ProductType.Beverage]: { icon: 'coffee', color: 'var(--fd-color-nutrition-proteins-text)' },
    [ProductType.Dessert]: { icon: 'cookie', color: 'var(--fd-color-nutrition-fats-text)' },
    [ProductType.Other]: { icon: 'restaurant_menu', color: 'var(--fd-color-text-muted)' },
    [ProductType.Unknown]: { icon: 'restaurant_menu', color: 'var(--fd-color-text-muted)' },
};

@Component({
    selector: 'fd-product-thumbnail',
    imports: [FdUiIconComponent],
    templateUrl: './product-thumbnail.html',
    styleUrl: './product-thumbnail.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { 'aria-hidden': 'true', '[style.color]': 'placeholder().color' },
})
export class ProductThumbnailComponent {
    public readonly item = input.required<ProductCardViewModel>();
    private readonly sources = computed(() => {
        const { product, imageUrl } = this.item();
        return [imageUrl, product.imageUrl, ...(product.images ?? []).map(image => image.imageUrl)]
            .map(url => url?.trim())
            .filter((url): url is string => Boolean(url));
    });
    protected readonly failures = createImageFailureState(this.sources);
    protected readonly url = computed(() => this.sources().find(source => !this.failures.unavailable().has(source)));
    protected readonly placeholder = computed(() => placeholders[this.item().product.productType ?? ProductType.Unknown]);
}
