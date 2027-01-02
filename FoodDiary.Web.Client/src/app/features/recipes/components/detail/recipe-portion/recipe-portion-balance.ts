import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiProgressRingComponent } from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { optionalCalendarDate } from '../../../../../shared/models/semantics/date-value';
import { RecipePortionFacade } from '../../../lib/detail/recipe-portion.facade';

export const RECIPE_MACROS = [
    { key: 'proteins', label: 'GENERAL.NUTRIENTS.PROTEIN' },
    { key: 'fats', label: 'GENERAL.NUTRIENTS.FAT' },
    { key: 'carbs', label: 'GENERAL.NUTRIENTS.CARB' },
] as const;

function meter(
    remaining: number,
    goal: number | undefined,
    before: number | undefined,
): { value: number; over: boolean; base: number; total: number; max: number; extra: number } {
    const max = goal ?? 0;
    const ratio = (left: number): number => (max > 0 ? Math.min(1, Math.max(0, 1 - left / max)) * PERCENT_MULTIPLIER : 0);
    const base = ratio(before ?? max);
    return {
        value: Math.abs(remaining),
        over: remaining < 0,
        base,
        total: Math.max(0, max - remaining),
        max,
        extra: Math.max(0, ratio(remaining) - base),
    };
}
@Component({
    selector: 'fd-recipe-portion-balance',
    imports: [TranslatePipe, CalendarDatePipe, LocalizedNumberPipe, FdUiProgressRingComponent, FdUiButtonComponent],
    templateUrl: './recipe-portion-balance.html',
    styleUrl: './recipe-portion-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePortionBalanceComponent {
    protected readonly portion = inject(RecipePortionFacade);
    protected readonly draft = this.portion.draft;
    protected readonly day = computed(() => optionalCalendarDate(this.draft.day()));
    protected readonly balance = computed(() => {
        const remaining = this.draft.remaining(),
            goals = this.draft.goals(),
            before = this.draft.before();
        if (remaining === null) {
            return null;
        }
        return {
            energy: meter(remaining.calories, goals?.calories, before?.calories),
            macros: RECIPE_MACROS.map(n => ({ ...n, ...meter(remaining[n.key], goals?.[n.key], before?.[n.key]) })),
        };
    });
    protected readonly status = computed(() => {
        if (this.draft.loading()) {
            return 'COMMON.LOADING';
        }
        if (this.draft.failed()) {
            return 'QUICK_MEAL.BALANCE_RETRY';
        }
        if (this.draft.incomplete()) {
            return 'PRODUCT_PORTION.PARTIAL';
        }
        return this.portion.error() === null ? 'RECIPE_PORTION.NO_GOAL' : '';
    });
}
