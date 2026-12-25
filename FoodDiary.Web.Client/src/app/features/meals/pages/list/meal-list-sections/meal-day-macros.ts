import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { MealDaySummary } from '../../../../../shared/models/meal.data';

@Component({
    selector: 'fd-meal-day-macros',
    imports: [TranslatePipe, FdUiIconComponent, FdUiHintDirective, LocalizedNumberPipe],
    templateUrl: './meal-day-macros.html',
    styleUrl: './meal-day-macros.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': 'nutrients().length === 0' },
})
export class MealDayMacrosComponent {
    public readonly summary = input<MealDaySummary>();
    protected readonly language = injectCurrentLanguage();
    protected readonly nutrients = computed(() => {
        const day = this.summary();
        if (day === undefined) {
            return [];
        }
        return [
            {
                label: 'GOALS_PAGE.MACROS.PROTEIN',
                icon: 'fitness_center',
                color: 'var(--fd-color-nutrition-proteins)',
                total: day.totalProteins,
                goal: day.proteinGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.FATS',
                icon: 'water_drop',
                color: 'var(--fd-color-orange-500)',
                total: day.totalFats,
                goal: day.fatGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.CARBS',
                icon: 'grass',
                color: 'var(--fd-color-nutrition-carbs)',
                total: day.totalCarbs,
                goal: day.carbGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.FIBER',
                icon: 'spa',
                color: 'var(--fd-color-rose-500)',
                total: day.totalFiber,
                goal: day.fiberGoal,
            },
        ].filter(item => item.total !== undefined);
    });
}
