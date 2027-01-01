import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { type MealPickerContext, MealPickerSelectionFacade, pickerFood } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { injectMealDayBalance } from '../../../lib/quick/quick-meal-balance.facade';
import { QUICK_MACROS, quickMealImage } from '../../quick-meal-drawer/quick-meal-display';
import { MealPickerRowsComponent } from './meal-picker-rows';

const PERCENT = 100;
const PREVIEW_LIMIT = 3;

@Component({
    selector: 'fd-meal-picker-summary',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiIconComponent, MealPickerRowsComponent],
    templateUrl: './meal-picker-summary.html',
    styleUrl: './meal-picker-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.review]': 'review()', '[class.empty]': '!count()' },
})
export class MealPickerSummaryComponent {
    protected readonly selection = inject(MealPickerSelectionFacade);
    public readonly context = input.required<MealPickerContext>();
    public readonly reviewingCode = input(false);
    public readonly review = model(false);
    public readonly confirm = output();
    protected readonly language = injectCurrentLanguage();
    protected readonly macros = QUICK_MACROS;
    protected readonly count = computed(() => this.selection.items().length);
    protected readonly preview = computed(() =>
        this.selection
            .items()
            .slice(0, PREVIEW_LIMIT)
            .map(row => quickMealImage(pickerFood(row))),
    );
    protected readonly totals = this.selection.totals;
    protected readonly meal = computed(() => this.context().mealType ?? 'OTHER');
    private readonly diary = injectMealDayBalance(
        this.context,
        computed(() => this.context().calorieOffset !== null),
    );
    protected readonly balance = computed(() => {
        const daily = this.diary.result();
        const offset = this.context().calorieOffset;
        const calories = this.totals().calories;
        if (
            daily === null ||
            daily === 'incomplete' ||
            calories === null ||
            offset === null ||
            daily.calorieGoal <= 0 ||
            this.diary.loading()
        ) {
            return null;
        }
        const after = daily.calories - offset - calories;
        return {
            remaining: Math.abs(Math.round(after)),
            label: Math.round(after) < 0 ? 'MEAL_PICKER.OVER' : 'MEAL_PICKER.LEFT',
            width: Math.max(0, Math.min(PERCENT, PERCENT * (1 - after / daily.calorieGoal))),
        };
    });
}
