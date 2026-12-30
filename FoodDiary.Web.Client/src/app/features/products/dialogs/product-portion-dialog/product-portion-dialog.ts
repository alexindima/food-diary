import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, max, min, required, validate } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveProductImageUrl } from '../../../../shared/lib/product-image.util';
import { MeasurementUnit, type Product, type ProductNutrient, readProductNutrient } from '../../../../shared/models/product.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { ProductThumbnailComponent } from '../../components/list/product-catalog/product-thumbnail';

export type ProductPortionDialogData = { product: Product; preferredAmount?: number; edit?: boolean };

const MIN_AMOUNT = 0.01;
const PIECE_STEP = 0.5;
const METRIC_STEP = 10;
const MAX_PIECE_PRESET = 3;
const PIECE_PRESETS = [PIECE_STEP, 1, 2, MAX_PIECE_PRESET];
const SMALL_PORTION = 100;
const MEDIUM_PORTION = 150;
const LARGE_PORTION = 200;
const METRIC_PRESETS = [SMALL_PORTION, MEDIUM_PORTION, LARGE_PORTION];
const STEP_PRECISION = 6;
const MACROS = [
    { key: 'proteinsPerBase', label: 'MEAL_MANAGE.MANUAL_PROTEINS', color: 'var(--fd-color-nutrition-proteins-text)' },
    { key: 'fatsPerBase', label: 'MEAL_MANAGE.MANUAL_FATS', color: 'var(--fd-color-nutrition-fats-text)' },
    { key: 'carbsPerBase', label: 'MEAL_MANAGE.MANUAL_CARBS', color: 'var(--fd-color-nutrition-carbs-text)' },
    { key: 'fiberPerBase', label: 'MEAL_MANAGE.MANUAL_FIBER', color: 'var(--fd-color-nutrition-fiber-text)' },
] as const;

function validAmount(amount: number | undefined): amount is number {
    return amount !== undefined && Number.isFinite(amount) && amount >= MIN_AMOUNT && amount <= MAXIMUM_CONSUMED_QUANTITY;
}

@Component({
    selector: 'fd-product-portion-dialog',
    imports: [
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiFormDirective,
        FdUiInputComponent,
        FormField,
        LocalizedNumberPipe,
        ProductThumbnailComponent,
        TranslatePipe,
    ],
    templateUrl: './product-portion-dialog.html',
    styleUrl: './product-portion-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductPortionDialogComponent {
    private readonly data = inject<ProductPortionDialogData>(FD_UI_DIALOG_DATA);
    protected readonly dialog = inject(FdUiDialogRef<ProductPortionDialogComponent, number>);
    protected readonly language = injectCurrentLanguage();

    protected readonly product = this.data.product;
    protected readonly editing = this.data.edit === true;
    protected readonly thumbnail = {
        product: this.product,
        imageUrl: resolveProductImageUrl(this.product.imageUrl, this.product.productType),
    };
    protected readonly unitKey = `PRODUCT_AMOUNT_UNITS_SHORT.${this.product.baseUnit}`;
    protected readonly baseCalories = readProductNutrient(this.product, 'caloriesPerBase');
    private readonly isPieces = this.product.baseUnit === MeasurementUnit.PCS;
    private readonly step = this.isPieces ? PIECE_STEP : METRIC_STEP;
    private readonly initial =
        [this.data.preferredAmount, this.product.defaultPortionAmount, this.product.baseAmount].find(validAmount) ?? 1;
    protected readonly presets = [
        ...new Set(
            [this.initial, this.product.defaultPortionAmount, ...(this.isPieces ? PIECE_PRESETS : METRIC_PRESETS)].filter(validAmount),
        ),
    ].sort((a, b) => a - b);
    protected readonly amount = signal<number | null>(this.initial);
    protected readonly fields = form(this.amount, path => {
        required(path);
        min(path, MIN_AMOUNT);
        max(path, MAXIMUM_CONSUMED_QUANTITY);
        validate(path, ({ value }) => (value() !== null && !Number.isFinite(value()) ? { kind: 'invalidNumber' } : undefined));
    });
    protected readonly decreaseDisabled = computed(() => {
        const amount = this.amount();
        return amount === null || this.fields().invalid() || amount <= MIN_AMOUNT;
    });
    protected readonly increaseDisabled = computed(() => {
        const amount = this.amount();
        return amount === null || this.fields().invalid() || amount >= MAXIMUM_CONSUMED_QUANTITY;
    });
    protected readonly nutrition = computed(() => {
        const quantity = this.amount();
        const ratio = quantity !== null && this.product.baseAmount > 0 && this.fields().valid() ? quantity / this.product.baseAmount : null;
        const scale = (key: ProductNutrient): number | null => {
            const value = readProductNutrient(this.product, key);
            return ratio === null || value === null ? null : value * ratio;
        };
        return { calories: scale('caloriesPerBase'), macros: MACROS.map(macro => ({ ...macro, value: scale(macro.key) })) };
    });

    protected adjust(direction: -1 | 1): void {
        const amount = this.amount();
        if (amount === null || this.fields().invalid()) {
            return;
        }
        const next = Math.max(MIN_AMOUNT, Math.min(MAXIMUM_CONSUMED_QUANTITY, amount + direction * this.step));
        this.amount.set(Number(next.toFixed(STEP_PRECISION)));
    }

    protected save(event: Event): void {
        event.preventDefault();
        const amount = this.amount();
        if (amount !== null && this.fields().valid()) {
            this.dialog.close(amount);
        }
    }
}
