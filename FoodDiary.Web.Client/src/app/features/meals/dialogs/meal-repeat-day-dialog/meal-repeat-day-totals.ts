import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { MealRepeatDaySummary } from '../../lib/repeat-day/meal-repeat-day.types';

const PERCENT = 100;

@Component({
    selector: 'fd-meal-repeat-day-totals',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './meal-repeat-day-totals.html',
    styleUrl: './meal-repeat-day-totals.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'status', 'aria-atomic': 'true' },
})
export class MealRepeatDayTotalsComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly summary = input.required<MealRepeatDaySummary>();
    protected readonly nutrients = computed(() => {
        const values = this.summary();
        return [
            { key: 'PROTEIN', tone: 'protein', short: 'SHORT_PROTEINS', value: values.proteins },
            { key: 'FAT', tone: 'fat', short: 'SHORT_FATS', value: values.fats },
            { key: 'CARB', tone: 'carb', short: 'SHORT_CARBS', value: values.carbs },
            { key: 'FIBER', tone: 'fiber', short: 'SHORT_FIBER', value: values.fiber },
        ];
    });
    protected readonly total = computed(() => {
        const { calories, priorCalories } = this.summary();
        return calories === null || priorCalories === null ? null : calories + priorCalories;
    });
    protected readonly progress = computed(() => {
        const { goal, priorCalories } = this.summary();
        const total = this.total();
        if (total === null || priorCalories === null || goal === null || goal <= 0) {
            return null;
        }

        const delta = Math.round(goal) - Math.round(total);
        const width = PERCENT / Math.max(total, goal);
        const base = Math.min(priorCalories, goal);
        return {
            goal,
            delta,
            remaining: Math.abs(delta),
            prior: base * width,
            added: (Math.min(total, goal) - base) * width,
            over: Math.max(0, total - goal) * width,
            label: delta < 0 ? 'MEAL_LIST.EXCESS' : delta === 0 ? 'MEAL_LIST.REPEAT_DAY.REACHED' : 'MEAL_LIST.REPEAT_DAY.LEFT',
        };
    });
}
