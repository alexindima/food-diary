import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import type { MealDaySummary } from '../../../../../shared/models/meal.data';

const PERCENT = 100;
@Component({
    selector: 'fd-meal-day-macros',
    imports: [TranslatePipe, FdUiIconComponent, FdUiHintDirective, LocalizedNumberPipe, SkeletonComponent],
    templateUrl: './meal-day-macros.html',
    styleUrl: './meal-day-macros.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.bars]': 'bars()', '[hidden]': 'nutrients().length === 0 && skeletonTracks().length === 0' },
})
export class MealDayMacrosComponent {
    public readonly bars = input(false);
    public readonly summary = input<MealDaySummary>();
    public readonly skeletonTracks = input<readonly boolean[]>([]);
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
                short: 'MEAL_LIST.SHORT_PROTEINS',
                partial: day.unknownNutrients?.includes('proteinsPerBase') === true,
                total: day.totalProteins,
                goal: day.proteinGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.FATS',
                icon: 'water_drop',
                color: 'var(--fd-color-orange-500)',
                short: 'MEAL_LIST.SHORT_FATS',
                partial: day.unknownNutrients?.includes('fatsPerBase') === true,
                total: day.totalFats,
                goal: day.fatGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.CARBS',
                icon: 'grass',
                color: 'var(--fd-color-nutrition-carbs)',
                short: 'MEAL_LIST.SHORT_CARBS',
                partial: day.unknownNutrients?.includes('carbsPerBase') === true,
                total: day.totalCarbs,
                goal: day.carbGoal,
            },
            {
                label: 'GOALS_PAGE.MACROS.FIBER',
                icon: 'spa',
                color: 'var(--fd-color-rose-500)',
                short: 'MEAL_LIST.SHORT_FIBER',
                partial: day.unknownNutrients?.includes('fiberPerBase') === true,
                total: day.totalFiber,
                goal: day.fiberGoal,
            },
        ]
            .filter(item => item.total !== undefined)
            .map(item => ({
                ...item,
                percent:
                    item.goal !== null && item.goal !== undefined && item.goal > 0
                        ? Math.min(PERCENT, (PERCENT * (item.total ?? 0)) / item.goal)
                        : null,
            }));
    });
}
