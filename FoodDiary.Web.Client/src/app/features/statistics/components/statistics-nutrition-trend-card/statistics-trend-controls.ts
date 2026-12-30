import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { STATISTICS_METRICS, type StatisticsMetric, type StatisticsMode, type StatisticsReport } from '../../models/statistics-report';
import { metricLabel } from '../statistics-panel-values';

@Component({
    selector: 'fd-statistics-trend-controls',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, SkeletonComponent],
    templateUrl: './statistics-trend-controls.html',
    styleUrl: './statistics-trend-controls.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsTrendControlsComponent {
    private readonly language = injectCurrentLanguage();
    public readonly loading = input(false);
    public readonly data = input.required<StatisticsReport>();
    public readonly metricChange = output<StatisticsMetric>();
    public readonly modeChange = output<StatisticsMode>();
    public readonly back = output();

    protected readonly modes = [
        { key: 'bars', label: 'STATISTICS.TREND.BARS', icon: 'bar_chart' },
        { key: 'line', label: 'STATISTICS.TREND.LINE', icon: 'trending_up' },
    ] as const;
    protected readonly metrics = STATISTICS_METRICS.map(key => ({ key, label: metricLabel(key) }));
    protected readonly grainLabel = computed(() => `STATISTICS.TREND.GRAIN.${this.data().grain.toUpperCase()}`);
    protected readonly range = computed(() => {
        const { start, end } = this.data().chartRange;
        return new Intl.DateTimeFormat(resolveAppLocale(this.language()), { month: 'short', day: 'numeric' }).formatRange(start, end);
    });
}
