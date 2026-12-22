import { ChangeDetectionStrategy, Component, computed, input, linkedSignal } from '@angular/core';
import { FdUiLineChartComponent, type FdUiLineChartPoint, type FdUiLineChartReferenceLine } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';

const PERCENT = 100;
let nextChartId = 0;

@Component({
    selector: 'fd-measurement-chart',
    imports: [FdUiLineChartComponent],
    templateUrl: './measurement-chart.html',
    styleUrl: './measurement-chart.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementChartComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly points = input.required<readonly FdUiLineChartPoint[]>();
    public readonly minimum = input.required<number>();
    public readonly maximum = input.required<number>();
    public readonly target = input<number | null>(null);
    public readonly unit = input.required<string>();
    public readonly title = input.required<string>();
    public readonly accent = input.required<string>();
    public readonly dates = input.required<readonly string[]>();

    protected readonly gradientId = `measurement-area-${nextChartId++}`;
    protected readonly references = computed<readonly FdUiLineChartReferenceLine[]>(() => {
        const value = this.target();
        return value === null ? [] : [{ value, color: this.accent(), outOfRangeBehavior: 'hide' }];
    });
    protected readonly stops = computed(() => {
        const format = new Intl.NumberFormat(this.locale(), { maximumFractionDigits: 1 });
        const points = this.points();
        const range = this.maximum() - this.minimum();
        return points.flatMap(({ label, xPosition, value }, index) => {
            if (value === null || !Number.isFinite(value)) {
                return [];
            }
            const x = xPosition ?? index / Math.max(1, points.length - 1);
            const y = (this.maximum() - value) / range;
            return [{ x, y, text: `${label} · ${format.format(value)} ${this.unit()}` }];
        });
    });
    protected readonly inspected = linkedSignal({
        source: this.stops,
        computation: (): number | null => null,
    });
    protected readonly index = computed(() => this.inspected() ?? this.stops().length - 1);
    protected readonly cursor = computed(() => {
        const stop = this.stops()[this.index()];
        return stop === undefined ? null : { text: stop.text, x: `${stop.x * PERCENT}%`, y: `${stop.y * PERCENT}%`, below: stop.y < 1 / 2 };
    });

    // The native range advances one observation per keypress. Pointer input follows
    // calendar distance instead, since consecutive measurements may be weeks apart.
    protected inspect(event: PointerEvent, plot: HTMLElement, slider: HTMLInputElement): void {
        const { left, width } = plot.getBoundingClientRect();
        if (width === 0) {
            return;
        }
        if (event.type === 'pointerdown') {
            event.preventDefault();
            slider.focus({ preventScroll: true });
        }
        const x = (event.clientX - left) / width;
        let distance = Number.POSITIVE_INFINITY;
        let nearest = 0;
        for (const [index, stop] of this.stops().entries()) {
            const delta = Math.abs(stop.x - x);
            if (delta < distance) {
                nearest = index;
                distance = delta;
            }
        }
        this.inspected.set(nearest);
    }
}
