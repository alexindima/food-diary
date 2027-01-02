import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { CalendarDatePipe } from '../../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { optionalCalendarDate } from '../../../../../shared/models/semantics/date-value';
import type { ProductPortionDraft } from '../../../../meals/contracts/quick-meal';

const MACROS = [
    { key: 'proteins', label: 'GENERAL.NUTRIENTS.PROTEIN' },
    { key: 'fats', label: 'GENERAL.NUTRIENTS.FAT' },
    { key: 'carbs', label: 'GENERAL.NUTRIENTS.CARB' },
] as const;
const NUTRIENTS = [
    ...MACROS,
    { key: 'fiber', label: 'GENERAL.NUTRIENTS.FIBER' },
    { key: 'alcohol', label: 'GENERAL.NUTRIENTS.ALCOHOL' },
] as const;

type PortionMeter = {
    remaining: number;
    exceeded: boolean;
    goal: number | undefined;
    total: number | null;
    base: number;
    portion: number;
};

function meter(remaining: number, goal: number | undefined, added: number | null): PortionMeter {
    const ratio = (value: number): number =>
        goal !== undefined && goal > 0 ? PERCENT_MULTIPLIER * Math.min(1, Math.max(0, value / goal)) : 0;
    const total = goal !== undefined && goal > 0 ? Math.max(0, goal - remaining) : null;
    const base = ratio((total ?? 0) - (added ?? 0));
    return { remaining: Math.abs(remaining), exceeded: remaining < 0, goal, total, base, portion: ratio(total ?? 0) - base };
}

@Component({
    selector: 'fd-product-portion-balance',
    imports: [CalendarDatePipe, TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './product-portion-balance.html',
    styleUrl: './product-portion-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductPortionBalanceComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly draft = input.required<ProductPortionDraft>();
    public readonly mode = input.required<'add' | 'replace'>();
    public readonly unit = input.required<string>();
    public readonly amount = input.required<number | null>();
    public readonly loading = input.required<boolean>();
    protected readonly expanded = signal(false);
    protected readonly nutrients = computed(() => {
        const nutrition = this.draft().nutrition();
        return NUTRIENTS.filter(n => n.key !== 'alcohol' || (nutrition.alcohol !== null && nutrition.alcohol > 0)).map(n => ({
            ...n,
            value: nutrition[n.key],
        }));
    });
    protected readonly portionLabel = computed(() =>
        this.mode() === 'replace'
            ? 'PRODUCT_PORTION.RESULT'
            : this.draft().currentAmount() > 0
              ? 'PRODUCT_PORTION.EXTRA'
              : 'PRODUCT_DETAIL.SERVING',
    );
    protected readonly balance = computed(() => {
        const state = this.draft(),
            left = state.remaining();
        if (left === null || this.loading()) {
            return null;
        }
        const goals = state.goals(),
            values = state.nutrition();
        const energy = meter(left.calories, goals?.calories, values.calories);
        return {
            energy,
            date: optionalCalendarDate(state.day()),
            title: energy.exceeded
                ? state.today()
                    ? 'PRODUCT_PORTION.OVER'
                    : 'PRODUCT_PORTION.OVER_DATE'
                : state.today()
                  ? 'PRODUCT_PORTION.LEFT'
                  : 'PRODUCT_PORTION.LEFT_DATE',
            macros: MACROS.map(m => ({ ...m, ...meter(left[m.key], goals?.[m.key], values[m.key]) })),
        };
    });
    protected readonly status = computed(() => {
        const state = this.draft();
        if (this.loading() || state.loading()) {
            return 'COMMON.LOADING';
        }
        if (state.conflict() || state.totalAmount() === null) {
            return null;
        }
        if (state.failed()) {
            return 'QUICK_MEAL.BALANCE_RETRY';
        }
        if (state.incomplete()) {
            return 'PRODUCT_PORTION.PARTIAL';
        }
        return null;
    });
}
