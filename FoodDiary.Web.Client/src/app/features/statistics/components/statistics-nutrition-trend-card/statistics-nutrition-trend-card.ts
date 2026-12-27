import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCheckboxComponent, FdUiTrendChartComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../../shared/i18n/localized-number-formatter';
import type { StatisticsMetric, StatisticsMode, StatisticsReport } from '../../models/statistics-report';
import { metricUnit, panelMetric, panelNumber } from '../statistics-panel-values';
import { StatisticsTrendControlsComponent } from './statistics-trend-controls';
import { trendCategories, trendGoals, trendSeries } from './statistics-trend-data';
import { StatisticsTrendSelectionComponent } from './statistics-trend-selection';

@Component({
    selector: 'fd-statistics-nutrition-trend-card',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiCheckboxComponent,
        SkeletonComponent,
        StatisticsTrendControlsComponent,
        StatisticsTrendSelectionComponent,
        FdUiTrendChartComponent,
    ],
    templateUrl: './statistics-nutrition-trend-card.html',
    styleUrl: './statistics-nutrition-trend-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsNutritionTrendCardComponent {
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);
    public readonly metricChange = output<StatisticsMetric>();
    public readonly modeChange = output<StatisticsMode>();
    public readonly compareChange = output<boolean>();
    public readonly selectBucket = output<number>();
    public readonly back = output();

    protected readonly unit = computed(() => metricUnit(panelMetric(this.data().metric)));
    protected readonly series = computed(() => trendSeries(this.data()));
    protected readonly goals = computed(() => trendGoals(this.data()));
    protected readonly macroLine = computed(() => this.data().metric === 'macros' && this.data().mode === 'line');
    protected readonly axisUnit = computed(() => (this.macroLine() ? 'GENERAL.UNITS.G' : this.unit()));
    protected readonly chartFormatter = computed(() =>
        getLocalizedNumberFormatter(this.language(), 0, this.axisUnit() === 'GENERAL.UNITS.G' ? 1 : 0),
    );
    protected readonly chart = computed(() => trendCategories(this.data(), this.language(), key => this.translate.instant(key)));
    protected readonly comparison = computed(() => {
        const { metric, compare, buckets } = this.data();
        if (!compare || metric === 'macros') {
            return null;
        }
        return buckets.map(bucket => bucket.previous[metric]);
    });
    protected readonly summaries = computed(() => {
        const { metric, compare, weekdays, weekends, currentPeriod, previousPeriod, comparisonAvailable } = this.data();
        const items =
            compare || (comparisonAvailable && (weekdays.days === 0 || weekends.days === 0))
                ? [
                      { key: 'PREVIOUS', summary: previousPeriod },
                      { key: 'SELECTED', summary: currentPeriod },
                  ]
                : [
                      { key: 'WEEKDAYS', summary: weekdays },
                      { key: 'WEEKENDS', summary: weekends },
                  ];
        return items.map(({ key, summary }) => ({
            ...summary,
            label: `STATISTICS.TREND.${key}`,
            value: panelNumber(summary.average, this.language(), panelMetric(metric)),
        }));
    });
}
