import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    output,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { DayNutritionSummaryData, DaySummaryValues } from '../day-summary.types';
import { DaySummaryMetricDirective } from '../day-summary-metric.directive';
import { calorieReading, type ChartLayout, measureDayChart, nutrientReading } from './day-summary-chart.utils';
import { DaySummaryContourComponent } from './day-summary-contour';

@Component({
    selector: 'fd-day-summary-chart',
    imports: [DaySummaryContourComponent, DaySummaryMetricDirective, FdUiIconComponent, LocalizedNumberPipe, TranslatePipe],
    templateUrl: './day-summary-chart.html',
    styleUrl: './day-summary-chart.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DaySummaryChartComponent {
    private readonly translate = inject(TranslateService);
    public readonly data = input.required<DayNutritionSummaryData>();
    public readonly values = input.required<DaySummaryValues>();
    public readonly interactive = input(false);
    public readonly selected = input<string | null>(null);
    public readonly selectMetric = output<string>();

    private readonly visual = viewChild.required<DaySummaryContourComponent, ElementRef<HTMLElement>>(DaySummaryContourComponent, {
        read: ElementRef,
    });
    private readonly layout = viewChild.required<ElementRef<HTMLElement>>('layout');
    private readonly labels = viewChildren<ElementRef<HTMLElement>>('nutrientLabel');

    protected readonly geometry = signal<ChartLayout>({ unitsPerPixel: 1, below: false, ends: [] });
    protected readonly highlighted = signal<string | null>(null);
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly empty = computed(() => {
        const { meals, mealCount, dailyConsumed, nutrientBars } = this.data();
        return meals.length === 0 && (mealCount ?? 0) === 0 && dailyConsumed === 0 && nutrientBars?.some(bar => bar.current > 0) !== true;
    });
    protected readonly calories = computed(() => calorieReading(this.values().calories, this.data().dailyGoal));
    protected readonly bars = computed(() => (this.data().nutrientBars ?? []).map(bar => nutrientReading(bar, this.values())));

    public constructor() {
        afterRenderEffect(onCleanup => {
            const visual = this.visual().nativeElement;
            const layout = this.layout().nativeElement;
            const labels = this.labels().map(label => label.nativeElement);
            const update = (): void => {
                const chart = visual.getBoundingClientRect();
                if (chart.width > 0) {
                    this.geometry.set(
                        measureDayChart(
                            chart,
                            layout.getBoundingClientRect().width,
                            labels.map(label => label.getBoundingClientRect()),
                        ),
                    );
                }
            };
            update();
            if (typeof ResizeObserver === 'undefined') {
                return;
            }
            const observer = new ResizeObserver(update);
            for (const element of [visual, layout, ...labels]) {
                observer.observe(element);
            }
            onCleanup(() => {
                observer.disconnect();
            });
        });
    }
}
