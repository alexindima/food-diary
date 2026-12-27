import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { StatisticsReport } from '../../models/statistics-report';
import {
    MACRO_NUTRIENTS,
    metricLabel,
    metricUnit,
    panelChange,
    panelMetric,
    panelNumber,
    selectionDates,
} from '../statistics-panel-values';

@Component({
    selector: 'fd-statistics-trend-selection',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './statistics-trend-selection.html',
    styleUrl: './statistics-trend-selection.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsTrendSelectionComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly tone = input<string>();
    public readonly selectBucket = output<number>();

    protected readonly dates = computed(() => selectionDates(this.data(), this.language()));
    protected readonly macros = computed(() => {
        const { metric, mode, selected } = this.data();
        if (metric !== 'macros' || mode !== 'line') {
            return null;
        }
        return MACRO_NUTRIENTS.map(({ key, color }) => ({
            key,
            label: metricLabel(key),
            color,
            grams: panelNumber(selected.values[key], this.language(), key),
        }));
    });
    protected readonly reading = computed(() => {
        const { metric, compare, selected } = this.data();
        const key = panelMetric(metric);
        const language = this.language();
        const current = selected.values[key];
        const reference = compare ? selected.previous[key] : selected.goals[key];
        return {
            unit: metricUnit(key),
            value: current === null ? null : panelNumber(current, language, key),
            reference: reference === null ? null : panelNumber(reference, language, key),
            missing: compare ? 'STATISTICS.TREND.EMPTY' : 'NUTRITION_TREND.NO_GOAL',
            difference: panelChange(current, reference, language, key),
        };
    });
}
