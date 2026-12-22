import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import type { FdUiBarChartCategory, FdUiBarChartReferenceLineView } from '../bar-chart/fd-ui-bar-chart.types';
import { FdUiBarChartAxisComponent } from '../bar-chart/fd-ui-bar-chart-axis';
import { FdUiBarChartSurfaceComponent } from '../bar-chart/fd-ui-bar-chart-surface';
import { trendCategory, trendCurve, trendTicks } from './fd-ui-trend-chart-geometry';

const PERCENT = 100;

@Component({
    selector: 'fd-ui-trend-chart',
    imports: [FdUiBarChartAxisComponent, FdUiBarChartSurfaceComponent],
    templateUrl: './fd-ui-trend-chart.html',
    styleUrl: './fd-ui-trend-chart.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiTrendChartComponent {
    public readonly title = input.required<string>();
    public readonly categories = input.required<readonly FdUiBarChartCategory[]>();
    public readonly mode = input<'bars' | 'line'>('bars');
    public readonly axisUnit = input('');
    public readonly axisValueFormatter = input<(value: number) => string>(value => String(Math.round(value)));
    public readonly referenceValue = input<number | null>(null);
    public readonly referenceValues = input<ReadonlyArray<number | null> | null>(null);
    public readonly categorySelected = output<number>();

    private readonly data = computed(() => this.categories().map(trendCategory));
    private readonly targets = computed(() => {
        const values = this.referenceValues();
        return this.data().map((_, index) => {
            const value = values === null ? this.referenceValue() : values[index];
            return value !== null && value !== undefined && value > 0 && Number.isFinite(value) ? value : 0;
        });
    });
    private readonly target = computed(() => Math.max(0, ...this.targets()));
    private readonly upperBound = computed(() => Math.max(this.target(), ...this.data().map(item => item.total ?? 0)));
    private readonly ticks = computed(() => trendTicks(this.upperBound()));
    private readonly maximum = computed(() => this.ticks()[0] ?? 1);

    protected readonly showScale = computed(() => this.target() > 0 || this.data().some(item => item.total !== null));
    protected readonly tickLabels = computed(() => this.ticks().map(this.axisValueFormatter()));
    protected readonly references = computed<readonly FdUiBarChartReferenceLineView[]>(() => {
        const value = this.target();
        return value === 0 || this.referenceValues() !== null
            ? []
            : [
                  {
                      value,
                      top: PERCENT - (value / this.maximum()) * PERCENT,
                      color: 'var(--fd-color-text-muted)',
                      labelAtTop: false,
                  },
              ];
    });
    protected readonly targetPath = computed(() => {
        if (this.referenceValues() === null || this.target() === 0) {
            return null;
        }
        const values = this.targets();
        const width = PERCENT / values.length;
        const max = this.maximum();
        return values
            .map((value, index) => {
                if (value === 0) {
                    return '';
                }
                const y = PERCENT - (value / max) * PERCENT;
                const start = index > 0 && values[index - 1] !== 0 ? `V${y}` : `M${index * width},${y}`;
                return `${start}H${(index + 1) * width}`;
            })
            .join('');
    });
    protected readonly columns = computed(() => {
        const format = this.axisValueFormatter();
        const unit = this.axisUnit();
        const max = this.maximum();
        return this.data().map(item => {
            const value = item.total === null ? '—' : format(item.total);
            const summary = item.total === null ? value : `${value} ${unit}`;
            return {
                ...item,
                missing: item.total === null,
                value,
                height: ((item.total ?? 0) / max) * PERCENT,
                ariaLabel: item.ariaLabel ?? `${item.caption} ${item.label}, ${summary}`.trim(),
            };
        });
    });
    protected readonly lineColor = computed(() => this.data().find(item => item.segments.length > 0)?.segments[0]?.color);
    protected readonly curve = computed(() => {
        if (this.mode() !== 'line') {
            return null;
        }
        const path = trendCurve(this.columns());
        return path.line === '' ? null : path;
    });
}
