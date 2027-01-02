import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    type FdUiBarChartCategory,
    FdUiBarChartComponent,
    type FdUiBarChartReferenceLine,
    FdUiButtonComponent,
    FdUiCardHeaderDirective,
    FdUiCardHeadingComponent,
    FdUiCardSurfaceDirective,
    FdUiIconComponent,
    FdUiSegmentedToggleComponent,
    type FdUiSegmentedToggleOption,
    FdUiTrendChartComponent,
} from 'fd-ui-kit';
import { merge, startWith } from 'rxjs';

import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { NutritionTrendDayComponent } from './nutrition-trend-day';
import { DEFAULT_TREND_DAYS, NutritionTrendSelection, SHORT_TREND_DAYS } from './nutrition-trend-selection';
import {
    METRIC_LABEL_KEYS,
    nutrientColor,
    type NutritionInsightMetric,
    type NutritionTrendGoals,
    type NutritionTrendPoint,
    stackCalories,
    trendDay,
    type TrendNutrient,
    type TrendPoint,
    trendPoint,
} from './nutrition-trend-view';

export type { NutritionInsightMetric, NutritionTrendGoals, NutritionTrendPoint } from './nutrition-trend-view';

const TREND_TICK_COUNT = 5;
const CALORIE_SCALE_STEP = 500;
export type NutritionInsightKind =
    'empty' | 'calorie-excess' | 'carb-excess' | 'fat-excess' | 'protein-deficit' | 'fiber-deficit' | 'in-progress' | 'balanced';
export type NutritionTrendInsight = {
    kind: NutritionInsightKind;
    tone: 'neutral' | 'positive' | 'warning';
    metric?: NutritionInsightMetric;
    current?: number;
    goal?: number;
};

type InsightConfig = {
    titleKey: string;
    hintKey: string;
    icon: string;
};

const INSIGHT_CONFIG: Record<NutritionInsightKind, InsightConfig> = {
    empty: { titleKey: 'EMPTY_TITLE', hintKey: 'EMPTY_HINT', icon: 'restaurant_menu' },
    'calorie-excess': { titleKey: 'CALORIE_EXCESS_TITLE', hintKey: 'CALORIE_EXCESS_HINT', icon: 'trending_up' },
    'carb-excess': { titleKey: 'CARB_EXCESS_TITLE', hintKey: 'CARB_EXCESS_HINT', icon: 'trending_up' },
    'fat-excess': { titleKey: 'FAT_EXCESS_TITLE', hintKey: 'FAT_EXCESS_HINT', icon: 'trending_up' },
    'protein-deficit': { titleKey: 'PROTEIN_DEFICIT_TITLE', hintKey: 'PROTEIN_DEFICIT_HINT', icon: 'fitness_center' },
    'fiber-deficit': { titleKey: 'FIBER_DEFICIT_TITLE', hintKey: 'FIBER_DEFICIT_HINT', icon: 'spa' },
    'in-progress': { titleKey: 'IN_PROGRESS_TITLE', hintKey: 'IN_PROGRESS_HINT', icon: 'schedule' },
    balanced: { titleKey: 'BALANCED_TITLE', hintKey: 'BALANCED_HINT', icon: 'check' },
};

@Component({
    selector: 'fd-nutrition-weekly-trend-card',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardHeaderDirective,
        FdUiCardHeadingComponent,
        NutritionTrendDayComponent,
        FdUiButtonComponent,
        FdUiTrendChartComponent,
        FdUiBarChartComponent,
        FdUiIconComponent,
        FdUiSegmentedToggleComponent,
        TranslatePipe,
    ],
    templateUrl: './nutrition-weekly-trend-card.html',
    styleUrl: './nutrition-weekly-trend-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutritionWeeklyTrendCardComponent {
    private readonly translateService = inject(TranslateService);
    private readonly selection = inject(NutritionTrendSelection, { optional: true }) ?? new NutritionTrendSelection();
    private readonly translationChange = toSignal(
        merge(this.translateService.onLangChange, this.translateService.onTranslationChange).pipe(startWith(null)),
        { initialValue: null },
    );

    public readonly points = input.required<NutritionTrendPoint[]>();
    public readonly dailyGoal = input.required<number>();
    public readonly insight = input.required<NutritionTrendInsight>();
    public readonly isToday = input(true);
    public readonly details = output();
    public readonly interactive = input(false);
    public readonly currentDate = input<Date | null>(null);
    protected readonly currentDateKey = computed(() => {
        const date = this.currentDate();
        return date === null ? null : formatDate(date, 'yyyy-MM-dd', 'en-US');
    });
    public readonly nutrientGoals = input<NutritionTrendGoals>({});
    protected readonly activeNutrient = this.selection.activeNutrient;
    protected readonly titleKey = computed(() => {
        const key = this.activeNutrient();
        return key === null ? 'NUTRITION_TREND.TITLE' : METRIC_LABEL_KEYS[key];
    });
    protected readonly unitKey = computed(() => (this.activeNutrient() === null ? 'GENERAL.UNITS.KCAL' : 'GENERAL.UNITS.G'));
    protected readonly target = computed(() => this.selectedPoint()?.goals[this.activeNutrient() ?? 'calories'] ?? null);
    protected readonly varyingTargets = computed(() => {
        const key = this.activeNutrient() ?? 'calories';
        const values = this.trendPoints().map(point => point.goals[key]);
        return values.some(value => value !== values[0]) ? values : null;
    });
    protected readonly targetLabel = computed(() => {
        const goal = this.target();
        return goal === null && this.varyingTargets() === null
            ? null
            : this.formatTarget(goal, this.translateService.instant(this.unitKey()));
    });
    protected readonly average = computed(() => {
        const key = this.activeNutrient() ?? 'calories';
        const logged = this.trendPoints().filter(point => point.hasEntries);
        const sum = logged.reduce((total, point) => total + point[key], 0);
        return {
            label: logged.length > 0 ? this.chartFormatter().format(sum / logged.length) : null,
            count: logged.length,
            total: this.trendPoints().length,
        };
    });
    // Stepped targets describe individual dates. A zero target shares the baseline with the missing-day marks.
    protected readonly showGoalOnLine = computed(
        () => this.average().count === 0 && this.varyingTargets() === null && (this.target() ?? 0) > 0,
    );
    protected readonly selectedDate = linkedSignal(() => this.currentDateKey());
    protected readonly selectedPoint = computed(() => {
        const points = this.trendPoints();
        return (
            points.find(point => point.dateKey === this.selectedDate()) ??
            points.find(point => point.dateKey === this.currentDateKey()) ??
            points.at(-1)
        );
    });
    protected readonly chartFormatter = computed(() => {
        this.translationChange();
        return new Intl.NumberFormat(resolveTranslateLanguage(this.translateService), { maximumFractionDigits: 0 });
    });
    protected readonly selectedDay = computed(() => {
        const point = this.selectedPoint();
        return point === undefined ? null : trendDay(point, this.trendPoints(), this.chartFormatter());
    });
    protected selectDay(index: number): void {
        this.selectedDate.set(this.trendPoints()[index]?.dateKey ?? this.currentDateKey());
    }
    protected toggleNutrient(key: TrendNutrient): void {
        this.activeNutrient.update(active => (active === key ? null : key));
    }
    protected readonly visibleDays = this.selection.visibleDays;
    protected readonly rangeOptions: FdUiSegmentedToggleOption[] = [
        { value: String(SHORT_TREND_DAYS), labelKey: 'NUTRITION_TREND.THREE_DAYS' },
        { value: String(DEFAULT_TREND_DAYS), labelKey: 'NUTRITION_TREND.SEVEN_DAYS' },
    ];
    protected readonly insightView = computed(() => {
        this.translationChange();
        const keyPrefix = 'NUTRITION_TREND.INSIGHT';
        if (!this.isToday()) {
            return {
                title: this.translateService.instant(`${keyPrefix}.HISTORICAL_TITLE`),
                hint: this.translateService.instant(`${keyPrefix}.HISTORICAL_HINT`),
                comparison: null,
                icon: 'history',
                tone: 'neutral' as const,
                showDetails: false,
            };
        }

        const insight = this.insight();
        const config = INSIGHT_CONFIG[insight.kind];

        return {
            title: this.translateService.instant(`${keyPrefix}.${config.titleKey}`),
            hint: this.translateService.instant(`${keyPrefix}.${config.hintKey}`),
            comparison: this.buildInsightComparison(insight, keyPrefix),
            icon: config.icon,
            tone: insight.tone,
            showDetails: insight.kind !== 'empty',
        };
    });
    protected readonly trendPoints = computed(() => {
        this.translationChange();
        const locale = resolveTranslateLanguage(this.translateService);
        const fallback = { ...this.nutrientGoals(), calories: this.dailyGoal() };
        return this.points()
            .slice(-this.visibleDays())
            .map(point => trendPoint(point, locale, fallback));
    });
    protected readonly hasChartData = computed(() => this.trendPoints().some(point => point.calories > 0));
    // The public preview keeps its existing non-selectable chart and insight.
    protected readonly maxCalories = computed(() => {
        const upperBound = Math.max(this.dailyGoal(), ...this.trendPoints().map(stackCalories));
        return Math.max(CALORIE_SCALE_STEP, Math.ceil(upperBound / CALORIE_SCALE_STEP) * CALORIE_SCALE_STEP);
    });
    protected readonly ticks = computed(() =>
        Array.from({ length: TREND_TICK_COUNT }, (_, index) =>
            Math.round(this.maxCalories() * ((TREND_TICK_COUNT - 1 - index) / (TREND_TICK_COUNT - 1))),
        ),
    );
    protected readonly barChartCategories = computed<readonly FdUiBarChartCategory[]>(() => {
        const interactive = this.interactive();
        const metric = this.activeNutrient() ?? 'calories';
        const unit = this.translateService.instant(this.unitKey());
        const targets = this.varyingTargets();
        return this.trendPoints().map((point, index, points) => {
            const value = point.hasEntries
                ? `${this.chartFormatter().format(point[metric])} ${unit}`
                : this.translateService.instant('NUTRITION_TREND.NO_ENTRIES');
            const target = targets?.[index];
            const goalLabel = target === undefined ? '' : `, ${this.formatTarget(target, unit)}`;
            return {
                label: interactive ? `${point.weekday}\n${point.dayLabel}` : `${point.dayLabel}\n${point.monthLabel}`,
                ariaLabel: interactive ? `${point.label}: ${value}${goalLabel}` : `${point.label}: ${point.calories}`,
                highlighted: interactive ? point === this.selectedPoint() : index === points.length - 1,
                values: this.categoryValues(point),
            };
        });
    });

    private formatTarget(goal: number | null, unit: string): string {
        return goal === null
            ? this.translateService.instant('NUTRITION_TREND.NO_GOAL')
            : `${this.translateService.instant('NUTRITION_TREND.GOAL')} ${this.chartFormatter().format(goal)} ${unit}`;
    }

    private categoryValues(point: TrendPoint): FdUiBarChartCategory['values'] {
        if (this.interactive() && !point.hasEntries) {
            return [];
        }
        const key = this.activeNutrient();
        const label = (metric: NutritionInsightMetric): string => this.translateService.instant(METRIC_LABEL_KEYS[metric]);
        if (key !== null) {
            return [{ label: label(key), value: point[key], color: nutrientColor(key) }];
        }
        const total = stackCalories(point);
        if (this.interactive() && total <= 0) {
            return [{ label: label('calories'), value: point.calories, color: 'var(--fd-color-text-muted)' }];
        }
        return point.contributions.map(item => ({
            label: label(item.key),
            value: this.interactive() ? (item.calories / total) * point.calories : item.calories,
            color: this.interactive() ? nutrientColor(item.key) : `var(--fd-color-nutrition-${item.key})`,
        }));
    }
    protected readonly barChartReferenceLines = computed<readonly FdUiBarChartReferenceLine[]>(() => {
        this.translationChange();
        if (this.dailyGoal() <= 0) {
            return [];
        }
        const locale = resolveTranslateLanguage(this.translateService);
        return [
            {
                value: this.dailyGoal(),
                label: `${this.translateService.instant('NUTRITION_TREND.GOAL')} ${new Intl.NumberFormat(locale).format(this.dailyGoal())}`,
            },
        ];
    });
    protected changeVisibleDays(value: string): void {
        this.visibleDays.set(value === String(SHORT_TREND_DAYS) ? SHORT_TREND_DAYS : DEFAULT_TREND_DAYS);
        this.selectedDate.set(this.selectedPoint()?.dateKey ?? this.currentDateKey());
    }

    private buildInsightComparison(insight: NutritionTrendInsight, keyPrefix: string): string | null {
        if (insight.metric === undefined || insight.current === undefined || insight.goal === undefined) {
            return null;
        }

        const formatter = this.chartFormatter();
        const params = { current: formatter.format(insight.current), goal: formatter.format(insight.goal) };
        if (insight.metric === 'calories') {
            return this.translateService.instant(`${keyPrefix}.CALORIE_COMPARISON`, params);
        }

        return this.translateService.instant(`${keyPrefix}.NUTRIENT_COMPARISON`, {
            ...params,
            nutrient: this.translateService.instant(METRIC_LABEL_KEYS[insight.metric]),
        });
    }
}
