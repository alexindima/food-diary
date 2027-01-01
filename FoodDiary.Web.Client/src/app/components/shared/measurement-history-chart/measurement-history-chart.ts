import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    type FdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';

import { CalendarDatePipe } from '../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import type { HistoryCustomRange, HistoryRange } from '../../../shared/lib/history-range.utils';
import {
    buildMeasurementTrend,
    formatMeasurementPeriod,
    type MeasurementChartPeriod,
    type MeasurementChartPoint,
} from '../../../shared/measurements/measurement-chart.mapper';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { optionalCalendarDate } from '../../../shared/models/semantics/date-value';
import { SkeletonComponent } from '../skeleton/skeleton';
import { MeasurementHistoryPeriodComponent } from './measurement-history-period';
import { MeasurementHistoryPlotComponent } from './measurement-history-plot';

const FRACTION_DIGITS = 2;

@Component({
    selector: 'fd-measurement-history-chart',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        LocalizedNumberPipe,
        CalendarDatePipe,
        NgTemplateOutlet,
        SkeletonComponent,
        MeasurementHistoryPeriodComponent,
        MeasurementHistoryPlotComponent,
        TranslatePipe,
    ],
    templateUrl: './measurement-history-chart.html',
    styleUrl: './measurement-history-chart.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementHistoryChartComponent {
    protected readonly measurements = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();

    public readonly metric = input.required<'weight' | 'waist'>();
    public readonly latestValue = input<number | null>(null);
    public readonly latestDate = input<string | null>(null);
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly loadingFeedback = input<'local' | 'group'>('local');
    public readonly hasError = input(false);
    public readonly period = input.required<MeasurementChartPeriod | null>();
    public readonly chartPoints = input.required<readonly MeasurementChartPoint[]>();
    public readonly goalValue = input.required<number | null>();
    public readonly goalLabel = input.required<string>();
    public readonly highlightedDate = input<string | null>(null);
    public readonly selectedRange = input.required<HistoryRange>();
    public readonly rangeField = input.required<FieldTree<HistoryCustomRange | null>>();
    public readonly addEntry = output();
    public readonly showLatest = output();
    public readonly retry = output();
    public readonly highlightDate = output<string | null>();
    public readonly rangeChange = output<string>();

    protected readonly periodLabel = computed(() => formatMeasurementPeriod(this.period(), this.locale()));
    protected readonly trend = computed(() =>
        buildMeasurementTrend(this.chartPoints(), this.period(), {
            locale: this.locale(),
            displayValue: value => this.displayValue(value),
            goal: this.goalValue(),
        }),
    );
    protected readonly countKey = computed(
        () => `MEASUREMENT_HISTORY.MEASUREMENT_COUNT.${new Intl.PluralRules(this.locale()).select(this.trend()?.points.length ?? 0)}`,
    );
    protected readonly empty = computed(() => {
        const value = this.latestValue();
        return {
            title: value === null ? 'MEASUREMENT_HISTORY.EMPTY_TITLE' : 'MEASUREMENT_HISTORY.EMPTY_PERIOD_TITLE',
            date: optionalCalendarDate(this.latestDate()),
            value: value === null ? null : this.displayValue(value),
            canShowLatest: value !== null,
        };
    });

    private displayValue(value: number): number {
        return this.metric() === 'weight'
            ? this.measurements.displayWeight(value, FRACTION_DIGITS)
            : this.measurements.displayLength(value, FRACTION_DIGITS);
    }
}
