import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, model, output } from '@angular/core';
import { form, FormField, max, min, required } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../../shared/models/semantics/meal-quantity';
import { MEAL_MANAGE_MIN_ITEM_AMOUNT } from '../../../lib/manage/meal-manage.config';
import type { MealPickerEntry } from '../../../lib/meal-picker/meal-picker-catalog.facade';
import { pickerFood, pickerUnit, validPortion } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { quickMealItemNutrition } from '../../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS } from '../../quick-meal-drawer/quick-meal-display';

const PRESET_COUNT = 3;
const HALF = 0.5;

function portions(entry: MealPickerEntry): number[] {
    const { product, amount } = entry;
    if (product === null) {
        return [HALF, 1, 2];
    }
    const candidates = [amount, product.defaultPortionAmount, product.baseAmount, product.lastPortionAmount, amount * 2, amount / 2];
    const choices = candidates.filter((value): value is number => typeof value === 'number' && validPortion(value));
    return Array.from(new Set(choices))
        .slice(0, PRESET_COUNT)
        .sort((left, right) => left - right);
}

@Component({
    selector: 'fd-meal-picker-portion',
    imports: [FormField, TranslatePipe, LocalizedNumberPipe, FdUiInputComponent, FdUiButtonComponent, FdUiCheckboxComponent],
    templateUrl: './meal-picker-portion.html',
    styleUrl: './meal-picker-portion.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPickerPortionComponent {
    public readonly entry = input.required<MealPickerEntry>();
    public readonly existing = input(0);
    public readonly scanning = input(false);
    public readonly editing = input(false);
    public readonly continuous = model(true);
    public readonly accept = output<MealPickerEntry>();
    public readonly dismissed = output();

    protected readonly language = injectCurrentLanguage();
    protected readonly macros = QUICK_MACROS;
    protected readonly preset = computed(() => portions(this.entry()));
    protected readonly unit = computed(() => pickerUnit(this.entry()));
    protected readonly amount = linkedSignal<number | null>(() => this.entry().amount);
    protected readonly limit = computed(() => MAXIMUM_CONSUMED_QUANTITY - this.existing());
    protected readonly quantity = form(this.amount, field => {
        required(field);
        min(field, MEAL_MANAGE_MIN_ITEM_AMOUNT);
        max(field, this.limit);
    });
    protected readonly nutrition = computed(() => quickMealItemNutrition(pickerFood({ ...this.entry(), amount: this.amount() ?? 0 })));
    protected readonly label = computed(() => {
        if (this.editing()) {
            return 'MEAL_PICKER.APPLY';
        }
        if (this.existing() > 0) {
            return 'MEAL_PICKER.ADD_MORE';
        }
        if (!this.scanning()) {
            return 'MEAL_PICKER.SELECT';
        }
        return this.continuous() ? 'MEAL_PICKER.ACCEPT_NEXT' : 'MEAL_PICKER.ACCEPT_RETURN';
    });

    protected save(): void {
        const amount = this.amount();
        if (amount !== null && validPortion(amount) && amount <= this.limit()) {
            this.accept.emit({ ...this.entry(), amount });
        }
    }
}
