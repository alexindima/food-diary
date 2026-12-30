import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';

@Component({
    selector: 'fd-plan-week',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent, FdUiCardComponent],
    templateUrl: './plan-week.html',
    styleUrl: './plan-week.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanWeekComponent {
    protected readonly menu = inject(PlanMenuFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly average = computed(() => {
        const days = this.menu.visible();
        let calories = 0;
        for (const day of days) {
            if (day.calories === null) {
                return null;
            }
            calories += day.calories;
        }
        return days.length > 0 ? calories / days.length : null;
    });
    protected readonly columns = computed(() => {
        const types = new Set(this.menu.visible().flatMap(d => [...d.meals, ...(d.products ?? [])].map(meal => meal.mealTypeKey)));
        return ['BREAKFAST', 'LUNCH', 'SNACK', 'DINNER', 'OTHER'].map(key => `MEAL_PLANS.MEAL_TYPE.${key}`).filter(key => types.has(key));
    });
    protected readonly rows = computed(() =>
        this.menu.visible().map(day => ({
            ...day,
            cells: this.columns().map(key => [
                ...day.meals
                    .filter(meal => meal.mealTypeKey === key)
                    .map(meal => ({ id: meal.id, mealTypeKey: key, name: meal.recipeName })),
                ...(day.products ?? [])
                    .filter(item => item.mealTypeKey === key)
                    .map(item => ({ id: item.id, mealTypeKey: key, name: item.name })),
            ]),
        })),
    );
}
