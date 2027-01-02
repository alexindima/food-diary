import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { resolveProductImageUrl } from '../../../../../shared/lib/product-image.util';
import { type Product, readProductNutrient } from '../../../../../shared/models/product.data';
import { ProductThumbnailComponent } from '../../list/product-catalog/product-thumbnail';

const nutrients = [
    { key: 'caloriesPerBase', label: 'CALORIES', unit: 'KCAL' },
    { key: 'proteinsPerBase', label: 'PROTEINS', unit: 'G' },
    { key: 'fatsPerBase', label: 'FATS', unit: 'G' },
    { key: 'carbsPerBase', label: 'CARBS', unit: 'G' },
] as const;

@Component({
    selector: 'fd-product-locked-summary',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, ProductThumbnailComponent],
    templateUrl: './product-locked-summary.html',
    styleUrl: './product-locked-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductLockedSummaryComponent {
    public readonly product = input.required<Product>();
    public readonly allowCopy = input.required<boolean>();
    public readonly copyProduct = output();
    protected readonly language = injectCurrentLanguage();
    protected readonly thumbnail = computed(() => {
        const product = this.product();
        return { product, imageUrl: resolveProductImageUrl(product.imageUrl, product.productType) };
    });
    protected readonly values = computed(() => nutrients.map(item => ({ ...item, value: readProductNutrient(this.product(), item.key) })));
}
