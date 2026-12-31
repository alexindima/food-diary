import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    output,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';

import type { FdUiBarChartCategory, FdUiBarChartReferenceLineView } from '../bar-chart/fd-ui-bar-chart.types';
import { FdUiBarChartAxisComponent } from '../bar-chart/fd-ui-bar-chart-axis';
import { FdUiBarChartSurfaceComponent } from '../bar-chart/fd-ui-bar-chart-surface';
import { findOverlappingXAxisLabels } from '../line-chart/fd-ui-line-chart-x-axis-layout';
import { trendCategory, trendCurve, trendOverlay, trendSeries, trendTicks } from './fd-ui-trend-chart-geometry';

const PERCENT = 100;
const DATE_GAP_PX = 6;
const LABEL_GAP_PX = 4;
const BAR_OFFSET_PX = 6;
const LINE_OFFSET_PX = 11;
const FALLBACK_CLEARANCE_RATIO = 0.16;

function labelHeight(value: number | null, goal: number, maximum: number, clearance: number): number {
    if (value === null) {
        return 0;
    }
    const aboveGoal = goal > value && goal - value < maximum * clearance;
    return ((aboveGoal ? goal : value) / maximum) * PERCENT;
}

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
    public readonly allowZeroReference = input(false);
    public readonly connectReferenceGaps = input(false);
    public readonly comparisonValues = input<ReadonlyArray<number | null> | null>(null);
    public readonly multipleLines = input(false);
    public readonly dense = input(false);
    public readonly showValues = input(true);
    public readonly categorySelected = output<number>();

    private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('columnButton');
    private readonly plot = viewChild<ElementRef<HTMLElement>>('plot');
    private readonly valueLabel = viewChild<ElementRef<HTMLElement>>('valueLabel');
    private readonly clearance = signal(FALLBACK_CLEARANCE_RATIO);
    protected readonly labelOffset = computed(() => (this.mode() === 'line' ? LINE_OFFSET_PX : BAR_OFFSET_PX));
    private readonly dateLabels = viewChildren<ElementRef<HTMLElement>>('dateLabel');
    protected readonly hiddenDates = signal<ReadonlySet<number>>(new Set());
    protected readonly separate = computed(() => this.mode() === 'line' && this.multipleLines());
    private readonly data = computed(() => this.categories().map(category => trendCategory(category, this.separate())));
    private readonly series = computed(() => trendSeries(this.categories(), this.separate(), this.comparisonValues()));
    protected readonly comparisonBars = computed(() =>
        this.mode() === 'bars' ? this.series().find(series => series.comparison)?.points : undefined,
    );
    private readonly overlays = computed(() =>
        this.mode() === 'line' ? this.series().map(series => trendOverlay(series, this.maximum())) : [],
    );
    protected readonly selectedIndex = computed(() =>
        Math.max(
            0,
            this.data().findIndex(category => category.highlighted),
        ),
    );
    private readonly plottedTargets = computed(() => {
        const values = this.referenceValues();
        const targets = this.data().map((_, index) => {
            const value = values === null ? this.referenceValue() : values[index];
            if (value === 0 && this.allowZeroReference()) {
                return 0;
            }
            return value !== null && value !== undefined && value > 0 && Number.isFinite(value) ? value : null;
        });
        if (this.connectReferenceGaps()) {
            // Continue the previous step only up to another known target. Labels and totals use the original data.
            const last = targets.map(value => value !== null).lastIndexOf(true);
            for (let index = 1; index < last; index++) {
                if (targets[index] === null) {
                    targets[index] = targets[index - 1] ?? null;
                }
            }
        }
        return targets;
    });
    private readonly target = computed(() => {
        const known = this.plottedTargets().filter(value => value !== null);
        return known.length > 0 ? Math.max(...known) : null;
    });
    private readonly upperBound = computed(() =>
        Math.max(
            this.target() ?? 0,
            ...this.data().map(item => item.total ?? 0),
            ...this.series().flatMap(series => series.points.map(point => point ?? 0)),
        ),
    );
    private readonly ticks = computed(() => trendTicks(this.upperBound()));
    private readonly maximum = computed(() => this.ticks()[0]);

    protected readonly showScale = computed(
        () => this.target() !== null || this.series().length > 0 || this.data().some(item => item.total !== null),
    );
    protected readonly tickLabels = computed(() => this.ticks().map(this.axisValueFormatter()));
    protected readonly references = computed<readonly FdUiBarChartReferenceLineView[]>(() => {
        const value = this.target();
        return value === null || this.referenceValues() !== null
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
    private readonly targetPath = computed(() => {
        if (this.referenceValues() === null || this.target() === null) {
            return null;
        }
        const values = this.plottedTargets();
        const width = PERCENT / values.length;
        const max = this.maximum();
        return values
            .map((value, index) => {
                if (value === null) {
                    return '';
                }
                const y = PERCENT - (value / max) * PERCENT;
                const start = index > 0 && values[index - 1] !== null ? `V${y}` : `M${index * width},${y}`;
                return `${start}H${(index + 1) * width}`;
            })
            .join('');
    });
    protected readonly columns = computed(() => {
        const format = this.axisValueFormatter();
        const unit = this.axisUnit();
        const max = this.maximum();
        return this.data().map((item, index) => {
            const goal = this.plottedTargets()[index] ?? 0;
            const previous = this.comparisonBars()?.[index] ?? null;
            // Label the foreground bar when both dates have data. A lone comparison bar owns its own label.
            const visible = item.total ?? previous;
            const value = visible === null ? '—' : format(visible);
            const summary = item.total === null ? '—' : `${value} ${unit}`;
            return {
                ...item,
                points: this.overlays().flatMap(({ levels, marker, color, comparison }) => {
                    const level = levels[index];
                    return level === null || level === undefined ? [] : [{ level, marker, color, comparison }];
                }),
                missing: visible === null,
                value,
                height: ((item.total ?? 0) / max) * PERCENT,
                comparisonHeight: previous === null ? null : (previous / max) * PERCENT,
                labelHeight: labelHeight(visible, goal, max, this.clearance()),
                ariaLabel: item.ariaLabel ?? `${item.caption} ${item.label}, ${summary}`.trim(),
            };
        });
    });
    protected readonly lineColor = computed(() => this.data().find(item => item.segments.length > 0)?.segments[0]?.color);
    protected readonly paths = computed(() => {
        const paths: Array<{ className: string; line: string; area?: string; color?: string }> = [];
        const target = this.targetPath();
        if (target !== null) {
            paths.push({ className: 'trend__targets', line: target });
        }
        if (this.mode() === 'line' && !this.separate()) {
            const curve = trendCurve(this.columns());
            if (curve.line !== '') {
                paths.push({ className: 'trend__curve', ...curve });
            }
        }
        for (const { comparison, line, color } of this.overlays()) {
            paths.push({ className: comparison ? 'trend__overlay trend__overlay--comparison' : 'trend__overlay', line, color });
        }
        return paths;
    });

    public constructor() {
        // Every slot has the same plot and type size. Only the available plot height matters, not the axis or dates.
        afterRenderEffect(onCleanup => {
            const plot = this.plot()?.nativeElement;
            const label = this.valueLabel()?.nativeElement;
            const offset = this.labelOffset();
            if (plot === undefined || label === undefined || typeof ResizeObserver === 'undefined' || !this.showValues()) {
                return;
            }
            const observer = new ResizeObserver(() => {
                const height = plot.getBoundingClientRect().height;
                const textHeight = label.getBoundingClientRect().height;
                if (height > 0 && textHeight > 0) {
                    this.clearance.set((textHeight + offset + LABEL_GAP_PX) / height);
                }
            });
            observer.observe(plot);
            observer.observe(label);
            onCleanup(() => {
                observer.disconnect();
            });
        });
        afterRenderEffect(onCleanup => {
            const labels = this.dateLabels();
            if (!this.dense() || labels.length === 0) {
                return;
            }
            const update = (): void => {
                const bounds = labels.flatMap(({ nativeElement }, index) => {
                    const rect = nativeElement.getBoundingClientRect();
                    return rect.width > 0 ? [{ index, left: rect.left, right: rect.right }] : [];
                });
                const hidden = findOverlappingXAxisLabels(bounds, DATE_GAP_PX);
                this.hiddenDates.update(previous =>
                    previous.size === hidden.size && [...hidden].every(index => previous.has(index)) ? previous : hidden,
                );
            };
            update();
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(update);
                this.buttons().forEach(button => {
                    observer.observe(button.nativeElement);
                });
                labels.forEach(label => {
                    observer.observe(label.nativeElement);
                });
                onCleanup(() => {
                    observer.disconnect();
                });
            }
        });
    }

    protected onColumnKey(event: KeyboardEvent, index: number): void {
        const buttons = this.buttons();
        const destinations: Partial<Record<string, number>> = {
            ArrowLeft: index - 1,
            ArrowRight: index + 1,
            Home: 0,
            End: buttons.length - 1,
        };
        const next = destinations[event.key];
        if (next === undefined) {
            return;
        }
        event.preventDefault();
        buttons[next]?.nativeElement.focus();
    }
}
