import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { DaySummaryMeal, DaySummaryValues } from '../day-summary.types';

const PERCENT = 100;
const PAGE_SIZE = 3;
type Group = 'products' | 'meals';
type Source = { name: string; time: string; meal: string; amount: number; fallback: boolean };

export type SummaryMetric = {
    key: keyof DaySummaryValues;
    value: number;
    goal: number;
    unit: string;
    color: string;
};

function sources(meal: DaySummaryMeal, key: keyof DaySummaryValues, group: Group): Source[] {
    const time = meal.time;
    if (group === 'meals' || meal.products.length === 0) {
        return [{ name: meal.name, time, meal: '', amount: meal[key], fallback: group === 'products' }];
    }
    return meal.products.map(product => ({ name: product.name, amount: product[key], time, meal: meal.name, fallback: false }));
}

@Component({
    selector: 'fd-day-summary-details',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiSegmentedToggleComponent, FdUiButtonComponent],
    templateUrl: './day-summary-details.html',
    styleUrl: './day-summary-details.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySummaryDetailsComponent {
    private readonly translate = inject(TranslateService);
    public readonly metric = input.required<SummaryMetric>();
    public readonly meals = input.required<readonly DaySummaryMeal[]>();
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly groups: Array<FdUiSegmentedToggleOption<Group>> = [
        { value: 'products', labelKey: 'DASHBOARD.DAY_SUMMARY.PRODUCTS' },
        { value: 'meals', labelKey: 'DASHBOARD.DAY_SUMMARY.MEALS' },
    ];
    protected readonly group = linkedSignal<Group>(() => (this.metric().key === 'calories' ? 'meals' : 'products'));
    protected readonly rows = computed(() => {
        const { key, value } = this.metric();
        const group = this.group();
        return this.meals()
            .flatMap(meal => sources(meal, key, group))
            .filter(row => row.amount > 0)
            .sort((a, b) => b.amount - a.amount)
            .map(row => ({
                ...row,
                share: value > 0 ? Math.min(PERCENT, (row.amount / value) * PERCENT) : 0,
                caption: row.meal.length > 0 ? `${row.meal} · ${row.time}` : row.time,
            }));
    });
    protected readonly page = linkedSignal({ source: this.rows, computation: () => 0 });
    protected readonly pages = computed(() => Math.ceil(this.rows().length / PAGE_SIZE));
    protected readonly visible = computed(() => this.rows().slice(this.page() * PAGE_SIZE, (this.page() + 1) * PAGE_SIZE));
    protected readonly difference = computed(() => Math.abs(this.metric().goal - this.metric().value));
    protected readonly balance = computed(() =>
        this.metric().value > this.metric().goal ? 'DASHBOARD.DAY_SUMMARY.BALANCE_OVER' : 'DASHBOARD.DAY_SUMMARY.BALANCE_LEFT',
    );
}
