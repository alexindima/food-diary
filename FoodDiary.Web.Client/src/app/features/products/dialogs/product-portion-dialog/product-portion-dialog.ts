import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementUnit, type Product } from '../../../../shared/models/product.data';
import { isConsumedQuantity, MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import type { ProductPortionDraft } from '../../../meals/contracts/quick-meal';

type Mode = 'add' | 'replace';
const PIECE_STEP = 0.5;
const METRIC_STEP = 10;
const STEP_PRECISION = 6;
const PRESET_COUNT = 3;
const PIECES = [1, PIECE_STEP, 2];
const SMALL_PORTION = 100;
const MEDIUM_PORTION = 150;
const LARGE_PORTION = 200;
const METRIC = [SMALL_PORTION, MEDIUM_PORTION, LARGE_PORTION];
type PortionPreset = { value: number; label: string };

export function portionPresets(product: Product): PortionPreset[] {
    const choices: PortionPreset[] = [];
    const add = (value: number | null | undefined, label: string): void => {
        if (isConsumedQuantity(value) && !choices.some(p => p.value === value) && choices.length < PRESET_COUNT) {
            choices.push({ value, label });
        }
    };
    add(product.preferredPortionAmount, 'PRODUCT_PORTION.MINE');
    add(product.lastPortionAmount, 'PRODUCT_PORTION.LAST');
    add(product.defaultPortionAmount, 'PRODUCT_PORTION.STANDARD');
    add(product.baseAmount, 'PRODUCT_PORTION.BASE');
    for (const value of product.baseUnit === MeasurementUnit.PCS ? PIECES : METRIC) {
        add(value, 'PRODUCT_DETAIL.SERVING');
    }
    return choices;
}

@Component({
    selector: 'fd-product-portion',
    imports: [
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiIconComponent,
        FdUiSegmentedToggleComponent,
        FormField,
        LocalizedNumberPipe,
        TranslatePipe,
    ],
    templateUrl: './product-portion-dialog.html',
    styleUrl: './product-portion-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductPortionComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly product = input.required<Product>();
    public readonly draft = input.required<ProductPortionDraft>();
    public readonly fields = input.required<FieldTree<number | null>>();
    public readonly unit = input.required<string>();
    public readonly loading = input.required<boolean>();
    public readonly mode = model.required<Mode>();
    protected readonly modes: Array<FdUiSegmentedToggleOption<Mode>> = [
        { value: 'add', labelKey: 'PRODUCT_PORTION.MORE_AMOUNT' },
        { value: 'replace', labelKey: 'PRODUCT_PORTION.TOTAL' },
    ];
    protected readonly presets = computed(() => portionPresets(this.product()));
    protected readonly amount = computed(() => this.fields()().value());
    protected readonly step = computed(() => (this.product().baseUnit === MeasurementUnit.PCS ? PIECE_STEP : METRIC_STEP));
    protected readonly noDecrease = computed(() => {
        const amount = this.amount();
        return !isConsumedQuantity(amount) || amount <= this.step();
    });
    protected readonly noIncrease = computed(() => {
        const amount = this.amount();
        return !isConsumedQuantity(amount) || amount + this.step() > MAXIMUM_CONSUMED_QUANTITY;
    });
    protected choose(value: number): void {
        if (this.loading()) {
            return;
        }
        this.fields()().value.set(value);
    }
    protected adjust(direction: -1 | 1): void {
        const current = this.amount();
        if (!isConsumedQuantity(current)) {
            return;
        }
        const next = Number((current + direction * this.step()).toFixed(STEP_PRECISION));
        if (isConsumedQuantity(next)) {
            this.choose(next);
        }
    }
}
