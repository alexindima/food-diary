import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { requiredAt } from '../../../../shared/lib/required-at';
import type { StatisticsReport } from '../../models/statistics-report';
import { MACRO_NUTRIENTS, metricLabel, metricUnit, panelMetric, panelNumber, PERCENT } from '../statistics-panel-values';

const MEALS = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK', 'OTHER'];
const HOURS = ['EARLY', 'MORNING', 'NOON', 'AFTERNOON', 'EVENING'];
const COLORS = ['sky', 'primary', 'purple', 'orange', 'teal'];

// Assign leftover percentage points to the largest fractional parts so displayed shares sum to 100.
function shares(values: readonly number[]): string[] {
    const total = values.reduce((sum, value) => sum + value, 0);
    if (total === 0) {
        return values.map(() => '—');
    }
    const rows = values.map(value => {
        const percent = (PERCENT * value) / total;
        const whole = Math.floor(percent);
        return { whole, remainder: percent - whole };
    });
    const count = PERCENT - rows.reduce((sum, row) => sum + row.whole, 0);
    for (const row of [...rows].sort((a, b) => b.remainder - a.remainder).slice(0, count)) {
        row.whole += 1;
    }
    return rows.map(({ whole, remainder }) => (whole === 0 && remainder > 0 ? '<1%' : `${whole}%`));
}

@Component({
    selector: 'fd-statistics-breakdown',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './statistics-breakdown.html',
    styleUrl: './statistics-breakdown.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsBreakdownComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    protected readonly water = computed(() => this.data().metric === 'water');
    protected readonly metric = computed(() => panelMetric(this.data().metric));
    protected readonly unit = computed(() => metricUnit(this.metric()));
    protected readonly title = computed(() => metricLabel(this.metric()));
    protected readonly missing = computed(() => this.data().selected.values[this.metric()] === null);
    protected readonly macros = computed(() => {
        const { values, goals } = this.data().selected;
        const portions = shares(MACRO_NUTRIENTS.map(row => (values[row.key] ?? 0) * row.energy));
        return MACRO_NUTRIENTS.map(({ key, color }, index) => ({
            key,
            color,
            label: metricLabel(key),
            value: panelNumber(values[key], this.language()),
            goal: panelNumber(goals[key], this.language()),
            portion: requiredAt(portions, index),
        }));
    });
    protected readonly rows = computed(() => {
        const { parts } = this.data().selected;
        const labels = this.water() ? HOURS : MEALS;
        const total = parts.reduce((sum, value) => sum + value, 0);
        const portions = shares(parts);
        return parts.map((value, index) => ({
            label: `STATISTICS.PANELS.${requiredAt(labels, index)}`,
            color: `var(--fd-color-${this.water() ? 'sky' : requiredAt(COLORS, index)}-500)`,
            percent: total > 0 ? (PERCENT * value) / total : 0,
            portion: requiredAt(portions, index),
            value: panelNumber(value, this.language(), this.metric()),
        }));
    });
}
