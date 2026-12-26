import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiLoaderComponent } from 'fd-ui-kit/loader/fd-ui-loader';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { optionalCalendarDate } from '../../../../shared/models/semantics/date-value';
import { WEIGHT_INPUT_FRACTION_DIGITS } from '../../lib/weight-history.constants';
import type { WeightHistoryCustomRange, WeightHistoryRange } from '../../lib/weight-history.types';
import {
    buildWeightHistoryTrend,
    formatWeightHistoryPeriod,
    type WeightHistoryChartPeriod,
    type WeightHistoryChartPoint,
} from '../../lib/weight-history-chart.mapper';
import { WeightHistoryPeriodComponent } from './weight-history-period';
import { WeightHistoryPlotComponent } from './weight-history-plot';

@Component({
    selector: 'fd-weight-history-chart-card',
    imports: [
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiLoaderComponent,
        LocalizedNumberPipe,
        CalendarDatePipe,
        SkeletonComponent,
        WeightHistoryPeriodComponent,
        WeightHistoryPlotComponent,
        TranslatePipe,
    ],
    templateUrl: './weight-history-chart-card.html',
    styleUrl: './weight-history-chart-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WeightHistoryChartCardComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();

    public readonly latestValue = input<number | null>(null);
    public readonly latestDate = input<string | null>(null);
    public readonly isLoading = input.required<boolean>();
    public readonly isRefreshing = input(false);
    public readonly hasError = input(false);
    public readonly period = input.required<WeightHistoryChartPeriod | null>();
    public readonly chartPoints = input.required<readonly WeightHistoryChartPoint[]>();
    public readonly desiredWeightKg = input.required<number | null>();
    public readonly goalLabel = input.required<string>();
    public readonly highlightedDate = input<string | null>(null);
    public readonly selectedRange = input.required<WeightHistoryRange>();
    public readonly rangeField = input.required<FieldTree<WeightHistoryCustomRange | null>>();
    public readonly addEntry = output();
    public readonly showLatest = output();
    public readonly retry = output();
    public readonly highlightDate = output<string | null>();
    public readonly rangeChange = output<string>();

    protected readonly periodLabel = computed(() => formatWeightHistoryPeriod(this.period(), this.locale()));
    protected readonly trend = computed(() =>
        buildWeightHistoryTrend(this.chartPoints(), this.period(), {
            locale: this.locale(),
            displayWeight: weight => this.measurements.displayWeight(weight, WEIGHT_INPUT_FRACTION_DIGITS),
            goalKg: this.desiredWeightKg(),
        }),
    );
    protected readonly countKey = computed(
        () => `WEIGHT_HISTORY.MEASUREMENT_COUNT.${new Intl.PluralRules(this.locale()).select(this.trend()?.points.length ?? 0)}`,
    );
    protected readonly empty = computed(() => {
        const value = this.latestValue();
        return {
            title: value === null ? 'WEIGHT_HISTORY.EMPTY_TITLE' : 'WEIGHT_HISTORY.EMPTY_PERIOD_TITLE',
            date: optionalCalendarDate(this.latestDate()),
            weight: value === null ? null : this.measurements.displayWeight(value, WEIGHT_INPUT_FRACTION_DIGITS),
            canShowLatest: value !== null,
        };
    });
}
