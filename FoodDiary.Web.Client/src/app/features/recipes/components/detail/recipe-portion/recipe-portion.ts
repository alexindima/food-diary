import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiInputComponent, FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { optionalCalendarDate } from '../../../../../shared/models/semantics/date-value';
import { RecipePortionFacade } from '../../../lib/detail/recipe-portion.facade';
import { RECIPE_MACROS, RecipePortionBalanceComponent } from './recipe-portion-balance';

const HALF = 0.5;
const CHOICES = [HALF, 1, 1 + HALF, 2];

@Component({
    selector: 'fd-recipe-portion',
    imports: [
        FormField,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiSegmentedToggleComponent,
        LocalizedNumberPipe,
        CalendarDatePipe,
        RecipePortionBalanceComponent,
    ],
    templateUrl: './recipe-portion.html',
    styleUrl: './recipe-portion.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePortionComponent {
    protected readonly portion = inject(RecipePortionFacade);
    protected readonly draft = this.portion.draft;
    protected readonly date = computed(() => optionalCalendarDate(this.draft.day()));
    protected readonly meal = computed(() => (this.draft.mealType() !== undefined ? `MEAL_TYPES.${this.draft.mealType()}` : ''));
    protected readonly nutrients = computed(() => RECIPE_MACROS.map(n => ({ ...n, value: this.draft.nutrition()[n.key] })));
    protected readonly decreaseDisabled = computed(() => (this.portion.input() ?? 0) <= this.portion.step());
    protected readonly choices = computed(() => {
        const recommended = this.portion.recommended();
        const options =
            recommended === null || CHOICES.includes(recommended) ? CHOICES : [...CHOICES.slice(0, -1), recommended].sort((a, b) => a - b);
        return options.map(value => ({
            value,
            recommended: value === recommended,
            selected: value === this.portion.amount(),
            label: this.portion.unit() === 'grams' ? value * (this.portion.grams() ?? 1) : value,
        }));
    });
    protected readonly modes: Array<FdUiSegmentedToggleOption<'add' | 'replace'>> = [
        { value: 'add', labelKey: 'PRODUCT_PORTION.MORE_AMOUNT' },
        { value: 'replace', labelKey: 'RECIPE_PORTION.REPLACE' },
    ];
    protected readonly units: Array<FdUiSegmentedToggleOption<'servings' | 'grams'>> = [
        { value: 'servings', labelKey: 'RECIPE_PORTION.SERVINGS' },
        { value: 'grams', labelKey: 'RECIPE_PORTION.GRAMS' },
    ];
}
