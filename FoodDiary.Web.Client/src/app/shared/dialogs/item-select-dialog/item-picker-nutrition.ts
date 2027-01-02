import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../i18n/localized-number.pipe';
import type { PickerTotals } from './item-select-dialog-lib/item-picker-selection';

@Component({
    selector: 'fd-item-picker-nutrition',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './item-picker-nutrition.html',
    styleUrl: './item-picker-nutrition.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemPickerNutritionComponent {
    public readonly values = input.required<PickerTotals>();
    public readonly total = input(false);
    protected readonly language = injectCurrentLanguage();
    protected readonly macros = [
        { field: 'proteins', label: 'QUICK_MEAL.PROTEIN' },
        { field: 'fats', label: 'QUICK_MEAL.FAT' },
        { field: 'carbs', label: 'QUICK_MEAL.CARB' },
    ] as const;
}
