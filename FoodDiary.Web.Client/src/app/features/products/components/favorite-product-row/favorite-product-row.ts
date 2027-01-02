import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { createImageFailureState, FdUiButtonComponent, FdUiFocusWhenDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { NutrientBadgesComponent } from '../../../../components/shared/nutrient-badges/nutrient-badges';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../shared/lib/nutrition.constants';
import type { FavoriteProduct, ProductNutrient } from '../../../../shared/models/product.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';

@Component({
    selector: 'fd-favorite-product-row',
    imports: [
        FdUiFocusWhenDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        NutrientBadgesComponent,
        LocalizedNumberPipe,
    ],
    templateUrl: './favorite-product-row.html',
    styleUrl: './favorite-product-row.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteProductRowComponent {
    public readonly product = input.required<FavoriteProduct>();
    public readonly remove = output<FavoriteProduct>();
    public readonly removed = input(false);
    public readonly restoring = input(false);
    public readonly restoreFailed = input(false);
    public readonly restore = output<FavoriteProduct>();
    protected readonly undoMessageKey = computed(() =>
        this.restoreFailed() ? 'PRODUCT_FAVORITES.RESTORE_ERROR' : 'PRODUCT_FAVORITES.REMOVED',
    );
    public readonly focusRequested = input(false);
    public readonly focusHandled = output();

    public readonly removing = input(false);
    public readonly loading = input(false);
    public readonly disabled = input(false);
    public readonly add = output<FavoriteProduct>();
    protected readonly locale = injectCurrentLanguage();
    protected readonly name = computed(() => {
        const name = this.product().name?.trim();
        return name !== undefined && name.length > 0 ? name : this.product().productName;
    });
    protected readonly composition = computed(() => this.product().brand ?? this.product().barcode ?? '');
    protected readonly nutrition = computed(() => {
        const product = this.product();
        const base = product.baseAmount ?? (product.baseUnit.toUpperCase() === 'PCS' ? 1 : DEFAULT_NUTRITION_BASE_AMOUNT);
        const ratio = isConsumedQuantity(product.preferredPortionAmount) && base > 0 ? product.preferredPortionAmount / base : NaN;
        const scale = (key: ProductNutrient): number | null => {
            const value = product[key] * ratio;
            return product.unknownNutrients?.includes(key) === true || !Number.isFinite(value) ? null : value;
        };
        return {
            calories: scale('caloriesPerBase'),
            proteins: scale('proteinsPerBase'),
            fats: scale('fatsPerBase'),
            carbs: scale('carbsPerBase'),
            fiber: scale('fiberPerBase'),
            alcohol: scale('alcoholPerBase'),
        };
    });
    private readonly imageFailures = createImageFailureState(() => [this.product().imageUrl?.trim()]);
    protected readonly images = computed(() => {
        const cover = this.product().imageUrl?.trim();
        const failed = this.imageFailures.unavailable();
        if (cover !== undefined && cover.length > 0 && !failed.has(cover)) {
            return [cover];
        }
        return [];
    });
    protected imageFailed(url: string): void {
        this.imageFailures.markFailed(url);
    }
}
