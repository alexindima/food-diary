import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type { StatisticsMeasures } from '../../models/statistics-report';
import { panelChange, panelNumber } from '../statistics-panel-values';

const MEASURES = [
    { key: 'water', icon: 'water_drop', color: 'var(--fd-color-sky-500)', route: null },
    { key: 'weight', icon: 'monitor_weight', color: 'var(--fd-color-teal-500)', route: '/weight-history' },
    { key: 'waist', icon: 'straighten', color: 'var(--fd-color-rose-500)', route: '/waist-history' },
] as const;
const WIDTH = 100;
const HEIGHT = 40;
const INSET = 4;
const DENSE_SERIES = 40;
const FEW_POINTS = 14;
type Series = StatisticsMeasures['weight'];
type MeasureSummary = { value: string; note: string; delta: string | null };
type Sparkline = { line: string; dots: string; dense: boolean; few: boolean };

function sparkline(series: Series, values: readonly number[], water: boolean): Sparkline {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const dots: string[] = [];
    const line: string[] = [];
    // Keep the full date axis. Water has gaps, while body measurements are joined with a dashed line.
    for (const [index, value] of series.entries()) {
        if (value === null) {
            continue;
        }
        const x = series.length === 1 ? WIDTH / 2 : INSET + ((WIDTH - 2 * INSET) * index) / (series.length - 1);
        const y = low === high ? HEIGHT / 2 : INSET + ((HEIGHT - 2 * INSET) * (high - value)) / (high - low);
        const point = `${x.toFixed(2)} ${y.toFixed(2)}`;
        const start = line.length === 0 || (water && series[index - 1] === null);
        line.push(`${start ? 'M' : 'L'}${point}`);
        if (start || values.length <= DENSE_SERIES) {
            dots.push(`M${point}h0`);
        }
    }
    return { line: line.join(''), dots: dots.join(''), dense: values.length > DENSE_SERIES, few: values.length < FEW_POINTS };
}

@Component({
    selector: 'fd-statistics-body-trend-card',
    imports: [RouterLink, TranslatePipe, FdUiCardComponent, FdUiIconComponent, SkeletonComponent],
    templateUrl: './statistics-body-trend-card.html',
    styleUrl: './statistics-body-trend-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsBodyTrendCardComponent {
    private readonly measurements = inject(MeasurementSystemService);
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsMeasures>();
    public readonly loading = input(false);

    protected readonly rows = computed(() => {
        const data = this.data();
        const units = { water: 'GENERAL.UNITS.ML', weight: this.measurements.weightUnitKey(), waist: this.measurements.lengthUnitKey() };
        return MEASURES.map(item => {
            const { key } = item;
            const values = data[key].filter(value => value !== null);
            const water = key === 'water';
            const result = water ? this.water(values) : this.measurement(values, key);
            return {
                ...item,
                ...result,
                label: `STATISTICS.PANELS.${key.toUpperCase()}`,
                unit: units[key],
                chart: sparkline(data[key], values, water),
            };
        });
    });

    private water(values: readonly number[]): MeasureSummary {
        const mean = values.length > 0 ? values.reduce((total, value) => total + value, 0) / values.length : null;
        return {
            value: panelNumber(mean, this.language(), 'water'),
            note: mean === null ? 'STATISTICS.PANELS.NO_WATER' : 'STATISTICS.PANELS.AVERAGE',
            delta: null,
        };
    }

    private measurement(values: readonly number[], key: 'weight' | 'waist'): MeasureSummary {
        const display = (value: number): number =>
            key === 'weight' ? this.measurements.displayWeight(value) : this.measurements.displayLength(value);
        const first = values[0];
        const last = values.at(-1);
        const delta = first !== undefined && last !== undefined && values.length > 1 ? display(last - first) : null;
        return {
            value: panelNumber(last === undefined ? null : display(last), this.language()),
            note: delta === null ? this.measurementNote(values.length) : 'STATISTICS.PANELS.PERIOD_CHANGE',
            delta: panelChange(delta, 0, this.language()),
        };
    }

    private measurementNote(count: number): string {
        return count === 0 ? 'STATISTICS.PANELS.NO_MEASURES' : 'STATISTICS.PANELS.SINGLE';
    }
}
