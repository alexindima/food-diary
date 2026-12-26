import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { requiredAt } from '../../../shared/lib/required-at';
import type { MeasurementTrend } from '../../../shared/measurements/measurement-chart.mapper';
import { MeasurementUnitPipe } from '../../../shared/measurements/measurement-display.pipe';

const PERCENT = 100;
const HIT_RADIUS_PX = 16;

// The kit line chart cannot control/emit a highlighted point, while its interactive
// trend chart uses equidistant categories. A dated series needs both capabilities.
@Component({
    selector: 'fd-measurement-history-plot',
    imports: [LocalizedNumberPipe, MeasurementUnitPipe, TranslatePipe],
    templateUrl: './measurement-history-plot.html',
    styleUrl: './measurement-history-plot.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementHistoryPlotComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly metric = input.required<'weight' | 'waist'>();
    public readonly trend = input.required<MeasurementTrend>();
    public readonly goalLabel = input.required<string>();
    public readonly highlightedDate = input<string | null>(null);
    public readonly highlightDate = output<string | null>();

    protected readonly goalDirection = computed(() => {
        const goal = this.trend().goalY ?? 0;
        return goal < 0 ? '↑' : goal > PERCENT ? '↓' : '';
    });
    protected readonly activeIndex = computed(() => {
        const date = this.highlightedDate();
        return this.trend().points.findIndex(point => point.date === date);
    });
    protected readonly index = computed(() => (this.activeIndex() < 0 ? this.trend().points.length - 1 : this.activeIndex()));
    protected readonly active = computed(() => requiredAt(this.trend().points, this.index()));

    protected pointAt(event: PointerEvent, plot: HTMLElement): void {
        const bounds = plot.getBoundingClientRect();
        if (bounds.width === 0) {
            return;
        }
        const x = ((event.clientX - bounds.left) / bounds.width) * PERCENT;
        const nearest = this.trend().points.reduce((left, right) => (Math.abs(left.x - x) <= Math.abs(right.x - x) ? left : right));
        const date = (Math.abs(nearest.x - x) * bounds.width) / PERCENT <= HIT_RADIUS_PX ? nearest.date : null;
        if (date !== this.highlightedDate()) {
            this.highlightDate.emit(date);
        }
    }

    protected onLeave(event: PointerEvent): void {
        if (event.pointerType !== 'touch') {
            this.highlightDate.emit(null);
        }
    }

    protected onKey(event: KeyboardEvent): void {
        const last = this.trend().points.length - 1;
        const next: Record<string, number> = {
            ArrowLeft: this.index() - 1,
            ArrowDown: this.index() - 1,
            ArrowRight: this.index() + 1,
            ArrowUp: this.index() + 1,
            Home: 0,
            End: last,
        };
        const index = next[event.key];
        if (event.key === 'Escape') {
            this.highlightDate.emit(null);
        } else if (index !== undefined) {
            event.preventDefault();
            this.highlightDate.emit(requiredAt(this.trend().points, Math.max(0, Math.min(index, last))).date);
        }
    }
}
