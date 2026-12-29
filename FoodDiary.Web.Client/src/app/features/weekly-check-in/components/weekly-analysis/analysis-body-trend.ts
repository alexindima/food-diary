import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { addLocalDays, DAYS_PER_WEEK } from '../../lib/weekly-dates';
import type { AnalysisBodyTrend, BodyTrendMetric } from '../../models/weekly-analysis.data';

const DECIMALS = 2;
const MIN_DISTANCE_CHANGE = 0.01;

type WeekValue = {
    label: string;
    value: number;
    count: number;
};

type MeasurementRow = {
    name: string;
    unit: string;
    latest: number;
    latestLabel: string;
    target: number | null;
    change: number | null;
    weeks: WeekValue[];
    note: string | null;
};

function insight(metric: BodyTrendMetric, current: boolean): string | null {
    if (!current) {
        return 'BODY_EARLIER';
    }
    if (metric.change === null || metric.firstWeekSamples < 2 || metric.lastWeekSamples < 2) {
        return 'BODY_SPARSE';
    }
    if (metric.target === null) {
        return null;
    }
    const previous = Math.abs(metric.firstWeekAverage - metric.target);
    const recent = Math.abs(metric.lastWeekAverage - metric.target);
    if (Math.abs(previous - recent) < MIN_DISTANCE_CHANGE) {
        return null;
    }
    return recent < previous ? 'BODY_NEARER' : 'BODY_FARTHER';
}

@Component({
    selector: 'fd-analysis-body-trend',
    imports: [TranslatePipe, LocalizedNumberPipe, FdUiIconComponent],
    templateUrl: './analysis-body-trend.html',
    styleUrl: './analysis-body-trend.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnalysisBodyTrendComponent {
    private readonly units = inject(MeasurementSystemService);
    public readonly trend = input.required<AnalysisBodyTrend>();
    protected readonly language = injectCurrentLanguage();
    protected readonly range = computed(() => {
        const start = parseLocalDateInputValue(this.trend().localStart);
        const end = parseLocalDateInputValue(this.trend().localEnd);
        const format = new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short', year: 'numeric' });
        return start !== null && end !== null && start <= end ? format.formatRange(start, end) : '';
    });
    protected readonly rows = computed(() => {
        const { weight, waist } = this.trend();
        return [
            this.row(weight, 'WEIGHT', this.units.weightUnitKey(), value => this.units.displayWeight(value, DECIMALS)),
            this.row(waist, 'WAIST', this.units.lengthUnitKey(), value => this.units.displayLength(value, DECIMALS)),
        ].filter(row => row !== null);
    });

    private row(metric: BodyTrendMetric | null, name: string, unit: string, convert: (value: number) => number): MeasurementRow | null {
        if (metric === null) {
            return null;
        }
        const latest = parseLocalDateInputValue(metric.latestDate);
        const end = parseLocalDateInputValue(this.trend().localEnd);
        const first = parseLocalDateInputValue(metric.firstWeekStart);
        const last = parseLocalDateInputValue(metric.lastWeekStart);
        if (latest === null || end === null || first === null || last === null) {
            return null;
        }
        const format = new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short' });
        const compact = new Intl.DateTimeFormat(this.language(), { day: '2-digit', month: '2-digit' });
        const week = (date: Date, average: number, count: number): WeekValue => ({
            label: `${compact.format(date)}–${compact.format(addLocalDays(date, DAYS_PER_WEEK - 1))}`,
            value: convert(average),
            count,
        });
        return {
            name,
            unit,
            latest: convert(metric.latestValue),
            latestLabel: format.format(latest),
            target: metric.target === null ? null : convert(metric.target),
            change: metric.change === null ? null : convert(metric.change),
            weeks:
                metric.change === null
                    ? []
                    : [
                          week(first, metric.firstWeekAverage, metric.firstWeekSamples),
                          week(last, metric.lastWeekAverage, metric.lastWeekSamples),
                      ],
            note: insight(metric, latest >= addLocalDays(end, 1 - DAYS_PER_WEEK)),
        };
    }
}
