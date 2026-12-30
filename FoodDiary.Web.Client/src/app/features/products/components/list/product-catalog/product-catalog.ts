import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../../../shared/i18n/localized-number-formatter';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../../shared/lib/nutrition.constants';
import { buildProductTypeTranslationKey } from '../../../../../shared/lib/product-type.utils';
import { MeasurementUnit, type Product, type ProductNutrient, readProductNutrient } from '../../../../../shared/models/product.data';
import { PRODUCT_LIST_PAGE_SIZE } from '../product-list.config';
import type { ProductCardViewModel } from '../product-list.types';
import { ProductThumbnailComponent } from './product-thumbnail';

const columns = [
    { field: 'proteinsPerBase', label: 'PROTEINS', icon: 'fitness_center', color: 'var(--fd-color-nutrition-proteins-text)' },
    { field: 'fatsPerBase', label: 'FATS', icon: 'water_drop', color: 'var(--fd-color-nutrition-fats-text)' },
    { field: 'carbsPerBase', label: 'CARBS', icon: 'grass', color: 'var(--fd-color-nutrition-carbs-text)' },
    { field: 'fiberPerBase', label: 'FIBER', icon: 'spa', color: 'var(--fd-color-nutrition-fiber-text)' },
] as const;

type CatalogRow = {
    item: ProductCardViewModel;
    product: Product;
    perPiece: boolean;
    amount: number;
    detail: string | undefined;
    detailKey: string;
    favoriteLabel: string;
    calories: string | null;
    nutrients: Array<(typeof columns)[number] & { value: string | null }>;
};

function catalogRow(item: ProductCardViewModel, language: string): CatalogRow {
    const { product } = item;
    const perPiece = product.baseUnit === MeasurementUnit.PCS;
    const amount = perPiece ? 1 : DEFAULT_NUTRITION_BASE_AMOUNT;
    const factor = product.baseAmount > 0 && Number.isFinite(product.baseAmount) ? amount / product.baseAmount : NaN;
    const format = (field: ProductNutrient, precision: number): string | null => {
        const value = readProductNutrient(product, field);
        return value !== null && Number.isFinite(value * factor)
            ? getLocalizedNumberFormatter(language, 0, precision).format(value * factor)
            : null;
    };
    const detail = [product.brand?.trim(), product.category?.trim()].find(Boolean);
    return {
        item,
        product,
        amount,
        perPiece,
        detail,
        detailKey: product.isOwnedByCurrentUser ? 'PRODUCT_LIST.OWN_PRODUCT' : buildProductTypeTranslationKey(product.productType),
        favoriteLabel: product.isFavorite === true ? 'PRODUCT_DETAIL.REMOVE_FAVORITE' : 'PRODUCT_DETAIL.ADD_FAVORITE',
        calories: format('caloriesPerBase', 0),
        nutrients: columns.map(column => ({ ...column, value: format(column.field, 1) })),
    };
}

@Component({
    selector: 'fd-product-catalog',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiHintDirective,
        SkeletonComponent,
        ProductThumbnailComponent,
    ],
    templateUrl: './product-catalog.html',
    styleUrl: './product-catalog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductCatalogComponent {
    private readonly language = injectCurrentLanguage();
    public readonly items = input.required<ProductCardViewModel[]>();
    public readonly favoriteLoadingIds = input.required<ReadonlySet<string>>();
    public readonly loading = input(false);

    public readonly openProduct = output<Product>();
    public readonly addToMeal = output<Product>();
    public readonly favoriteToggle = output<Product>();

    protected readonly columns = columns;
    protected readonly placeholders = Array.from({ length: PRODUCT_LIST_PAGE_SIZE }, (_, index) => index);
    protected readonly rows = computed(() => {
        const language = this.language();
        const pending = this.favoriteLoadingIds();
        return this.items().map(item => ({ ...catalogRow(item, language), saving: pending.has(item.product.id) }));
    });
}
