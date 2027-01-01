import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    DOCUMENT,
    effect,
    ElementRef,
    inject,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { LocalizedNumberPipe } from '../../../shared/i18n/localized-number.pipe';
import { DaySummaryChartComponent } from './chart/day-summary-chart';
import { calculateDaySummaryPercent } from './day-nutrition-summary.utils';
import type { DayNutritionSummaryData } from './day-summary.types';
import { DaySummaryPlayback } from './day-summary-playback';
import { DaySummaryDetailsComponent, type SummaryMetric } from './details/day-summary-details';
import { DaySummaryEmptyComponent } from './empty/day-summary-empty';
import { DaySummaryPulseComponent } from './pulse/day-summary-pulse';

function isMetric(key: string): key is keyof typeof METRIC_ICONS {
    return Object.hasOwn(METRIC_ICONS, key);
}

const METRIC_ICONS = {
    calories: 'local_fire_department',
    protein: 'fitness_center',
    carbs: 'grass',
    fats: 'water_drop',
    fiber: 'spa',
};

@Component({
    selector: 'fd-day-nutrition-summary',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        DaySummaryChartComponent,
        DaySummaryPulseComponent,
        DaySummaryEmptyComponent,
        DaySummaryDetailsComponent,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiHintDirective,
        FdUiIconComponent,
    ],
    templateUrl: './day-nutrition-summary.html',
    styleUrl: './day-nutrition-summary.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'dismiss($event)' },
})
export class DayNutritionSummaryComponent {
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);

    public readonly data = input.required<DayNutritionSummaryData>();
    public readonly interactive = input(false);
    public readonly demo = input(false);

    private readonly legendSpace = viewChild.required<ElementRef<HTMLElement>>('legendSpace');
    private readonly legendButton = viewChild.required<FdUiButtonComponent, ElementRef<HTMLElement>>('legendButton', { read: ElementRef });
    private readonly side = viewChild.required<ElementRef<HTMLElement>>('side');
    private readonly sideButton = viewChild.required<FdUiButtonComponent>('sideButton');
    private trigger: HTMLElement | null = null;
    private observer?: IntersectionObserver;

    protected readonly playback = new DaySummaryPlayback(this.data);
    protected readonly pulseProgress = computed(() => {
        const { dailyGoal } = this.data();
        const { calories } = this.playback.frame().values;
        return dailyGoal > 0
            ? {
                  value: calculateDaySummaryPercent(calories, dailyGoal),
                  symbol: '%',
                  unit: 'DASHBOARD.DAY_SUMMARY.PULSE_OF_GOAL',
                  excess: calories > dailyGoal,
              }
            : { value: calories, symbol: '', unit: 'MEAL_RING.UNIT', excess: false };
    });
    protected readonly panel = signal<SummaryMetric['key'] | null>(null);
    protected readonly language = computed(() => this.translate.currentLang() ?? 'en');
    protected readonly time = computed(() => this.data().meals[this.playback.index()]?.time);
    protected readonly meals = computed(() => this.data().meals.slice(0, this.playback.index() + 1));
    protected readonly legendFits = signal(true);
    protected readonly showLegend = computed(() => {
        const { dailyGoal, nutrientBars } = this.data();
        return this.interactive() && (!this.playback.atEnd() || dailyGoal > 0 || nutrientBars?.some(bar => bar.target > 0) === true);
    });
    protected readonly legendHelpEnabled = computed(() => this.showLegend() && this.playback.atEnd() && this.legendFits());
    protected readonly showControl = computed(() => this.interactive() && (this.panel() !== null || this.playback.last() > 0));
    protected readonly control = computed(() => {
        if (this.panel() !== null) {
            return 'CLOSE';
        }
        if (this.playback.playing()) {
            return 'PAUSE';
        }
        if (this.playback.atEnd()) {
            return 'REPLAY';
        }
        return this.playback.index() === 0 ? 'PLAY' : 'CONTINUE';
    });
    private readonly bar = computed(() => this.data().nutrientBars?.find(item => item.id === this.panel()));
    protected readonly metric = computed<SummaryMetric | null>(() => {
        this.language();
        const key = this.panel();
        if (key === null) {
            return null;
        }
        const bar = this.bar();
        return {
            key,
            value: this.playback.target()[key],
            goal: bar?.target ?? this.data().dailyGoal,
            unit:
                bar !== undefined
                    ? bar.unitKey !== undefined && bar.unitKey.length > 0
                        ? this.translate.instant(bar.unitKey)
                        : bar.unit
                    : this.translate.instant('MEAL_RING.UNIT'),
            color: bar?.colorEnd ?? 'var(--accent)',
        };
    });
    protected readonly sideIcon = computed(() => {
        const metric = this.metric();
        return metric !== null ? METRIC_ICONS[metric.key] : 'auto_awesome';
    });
    protected readonly sideTitle = computed(() => {
        const bar = this.bar();
        if (bar !== undefined) {
            return bar.labelKey ?? bar.label;
        }
        return this.metric() !== null ? 'DASHBOARD.DAY_SUMMARY.CALORIES' : 'DASHBOARD.DAY_SUMMARY.PULSE_TITLE';
    });

    public constructor() {
        effect(() => {
            const data = this.data();
            this.interactive();
            untracked(() => {
                this.panel.set(null);
                this.trigger = null;
                this.playback.reset(data.dayKey);
            });
        });
        afterRenderEffect(() => {
            if (this.panel() === null) {
                return;
            }
            if (this.trigger?.matches(':focus-visible') === true) {
                this.sideButton().focus();
            }
            // On a phone the newly opened breakdown can be below the fold.
            const side = this.side().nativeElement;
            if (side.getBoundingClientRect().bottom > this.document.documentElement.clientHeight) {
                side.scrollIntoView({ block: 'nearest' });
            }
        });
        this.observeLegendFit();
        afterNextRender(() => {
            if (typeof IntersectionObserver !== 'undefined' && this.demo()) {
                this.observer = new IntersectionObserver(entries => {
                    if (entries.some(entry => entry.isIntersecting)) {
                        this.observer?.disconnect();
                        this.playback.enter();
                    }
                });
                this.observer.observe(this.host.nativeElement);
            }
        });
        this.destroyRef.onDestroy(() => this.observer?.disconnect());
    }

    private observeLegendFit(): void {
        afterRenderEffect(onCleanup => {
            if (!this.showLegend() || !this.playback.atEnd()) {
                return;
            }
            const space = this.legendSpace().nativeElement;
            const button = this.legendButton().nativeElement;
            const update = (): void => {
                this.legendFits.set(button.getBoundingClientRect().width <= space.getBoundingClientRect().width);
            };
            update();
            if (typeof ResizeObserver !== 'undefined') {
                const observer = new ResizeObserver(update);
                observer.observe(space);
                observer.observe(button);
                onCleanup(() => {
                    observer.disconnect();
                });
            }
        });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The landing tour also selects a meal from its adjacent list.
    public seekMeal(index: number): void {
        if (this.interactive() && Number.isInteger(index) && index >= 0 && index < this.data().meals.length) {
            this.observer?.disconnect();
            this.panel.set(null);
            this.playback.seek(index);
        }
    }

    protected select(key: string): void {
        if (!isMetric(key)) {
            return;
        }
        this.observer?.disconnect();
        this.playback.stop();
        if (this.panel() === key) {
            this.dismiss();
            return;
        }
        const active = this.document.activeElement;
        this.trigger = active instanceof HTMLElement && this.host.nativeElement.contains(active) ? active : null;
        this.panel.set(key);
    }

    protected dismiss(event?: Event): void {
        if (this.panel() !== null) {
            event?.stopPropagation();
            this.panel.set(null);
            this.trigger?.focus({ preventScroll: true });
            this.trigger = null;
        }
    }

    protected showFullDay(): void {
        if (!this.playback.atEnd()) {
            this.seekMeal(this.playback.last());
        }
    }

    protected activate(): void {
        this.observer?.disconnect();
        if (this.panel() !== null) {
            this.dismiss();
        } else if (this.interactive()) {
            this.playback.toggle();
        }
    }
}
