import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { StatisticsReport } from '../../models/statistics-report';
import { comparisonLabel, metricLabel, metricUnit, panelChange, panelMetric, panelNumber, PERCENT } from '../statistics-panel-values';

@Component({
    selector: 'fd-statistics-overview-card',
    imports: [TranslatePipe, FdUiCardComponent, SkeletonComponent],
    templateUrl: './statistics-overview-card.html',
    styleUrl: './statistics-overview-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsOverviewCardComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);

    protected readonly summary = computed(() => {
        const report = this.data();
        const { overall } = report;
        const metric = panelMetric(report.metric);
        const value = overall.values[metric];
        const target = overall.goals[metric];
        const change = report.comparisonAvailable ? panelChange(value, overall.previous[metric], this.language(), metric) : null;
        return {
            title: metricLabel(metric),
            value: panelNumber(value, this.language(), metric),
            goal: panelNumber(target, this.language(), metric),
            change,
            comparison: comparisonLabel(change),
            coverage: overall.days > 0 ? Math.round((PERCENT * overall.tracked) / overall.days) : 0,
            unit: metricUnit(metric),
        };
    });
}
