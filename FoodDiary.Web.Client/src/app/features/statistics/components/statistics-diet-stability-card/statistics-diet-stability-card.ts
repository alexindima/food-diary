import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { StatisticsReport } from '../../models/statistics-report';
import { comparisonLabel, metricLabel, NUTRIENTS, panelChange, panelNumber, PERCENT } from '../statistics-panel-values';

@Component({
    selector: 'fd-statistics-diet-stability-card',
    imports: [TranslatePipe, FdUiCardComponent, FdUiIconComponent, SkeletonComponent],
    templateUrl: './statistics-diet-stability-card.html',
    styleUrl: './statistics-diet-stability-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsDietStabilityCardComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);
    protected readonly nutrients = NUTRIENTS;
    protected readonly rows = computed(() => {
        const report = this.data();
        const { values, goals, previous } = report.overall;
        return NUTRIENTS.map(nutrient => {
            const { key } = nutrient;
            const value = values[key];
            const goal = goals[key];
            const change = report.comparisonAvailable ? panelChange(value, previous[key], this.language()) : null;
            const progress = value === null || goal === null || goal <= 0 ? null : Math.min(PERCENT, (PERCENT * value) / goal);
            return {
                ...nutrient,
                title: metricLabel(key),
                value: panelNumber(value, this.language()),
                goal: panelNumber(goal, this.language()),
                progress,
                change,
                comparison: comparisonLabel(change),
            };
        });
    });
}
