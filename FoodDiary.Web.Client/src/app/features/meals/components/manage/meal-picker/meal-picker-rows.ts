import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { MealPickerEntry } from '../../../lib/meal-picker/meal-picker-catalog.facade';
import { MealPickerSelectionFacade, pickerFood, pickerName, pickerUnit } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { quickMealItemNutrition } from '../../../lib/quick/quick-meal-nutrition';
import { quickMealImage } from '../../quick-meal-drawer/quick-meal-display';
import { MealPickerPortionComponent } from './meal-picker-portion';

export function pickerRow(entry: MealPickerEntry): {
    entry: MealPickerEntry;
    name: string;
    unit: string;
    image: string;
    calories: number | null;
    brand: string;
} {
    const item = pickerFood(entry);
    return {
        entry,
        name: pickerName(entry),
        unit: pickerUnit(entry),
        image: quickMealImage(item),
        calories: quickMealItemNutrition(item).calories,
        brand: entry.product?.brand?.trim() ?? '',
    };
}

@Component({
    selector: 'fd-meal-picker-rows',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, MealPickerPortionComponent],
    templateUrl: './meal-picker-rows.html',
    styleUrl: './meal-picker-rows.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPickerRowsComponent {
    protected readonly selection = inject(MealPickerSelectionFacade);
    public readonly entries = input.required<readonly MealPickerEntry[]>();
    public readonly review = input(false);
    public readonly chooseMatch = input(false);
    public readonly choose = output<MealPickerEntry>();
    protected readonly language = injectCurrentLanguage();
    protected readonly expanded = signal<string | null>(null);
    protected readonly rows = computed(() =>
        this.entries().map(entry => {
            const selected = this.selection.selected().get(entry.key);
            const added = !this.chooseMatch() && selected !== undefined;
            const row = pickerRow(added ? selected : entry);
            return {
                ...row,
                added,
                icon: this.review() ? 'close' : added ? 'check' : 'add',
                action: this.chooseMatch() ? 'MEAL_PICKER.CHOOSE_MATCH' : added ? 'MEAL_PICKER.REMOVE' : 'MEAL_PICKER.PICK',
            };
        }),
    );

    protected edit(entry: MealPickerEntry): void {
        if (this.chooseMatch()) {
            this.choose.emit(entry);
        } else {
            this.expanded.update(key => (key === entry.key ? null : entry.key));
        }
    }

    protected toggle(entry: MealPickerEntry): void {
        if (this.chooseMatch()) {
            this.choose.emit(entry);
        } else if (this.selection.selected().has(entry.key)) {
            this.selection.remove(entry.key);
        } else {
            this.selection.set(entry);
        }
        this.expanded.set(null);
    }

    protected apply(entry: MealPickerEntry): void {
        this.selection.set(entry);
        this.expanded.set(null);
    }
}
