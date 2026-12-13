import { ChangeDetectionStrategy, Component, computed, inject, input, model, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    type FdUiBarChartCategory,
    FdUiBarChartComponent,
    type FdUiBarChartLayout,
    type FdUiBarChartReferenceLine,
    FdUiCardComponent,
    FdUiChartLegendComponent,
    FdUiIconComponent,
    FdUiLineChartComponent,
    type FdUiLineChartPoint,
    type FdUiLineChartReferenceLine,
    type FdUiLineChartSeries,
} from 'fd-ui-kit';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';
import type { FdUiTab } from 'fd-ui-kit/tabs/fd-ui-tabs';
import { merge, startWith } from 'rxjs';

import { DashboardWidgetHeaderComponent } from '../../../../components/shared/dashboard-widget-header/dashboard-widget-header';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import type { StatisticsNutritionDay, StatisticsTrendInsight } from '../../models/statistics-dashboard-card.models';

const PROTEIN_CALORIES_PER_GRAM = 4;
const FAT_CALORIES_PER_GRAM = 9;
const CARB_CALORIES_PER_GRAM = 4;
const FIBER_CALORIES_PER_GRAM = 2;
const PERCENT_MAX = 100;
const CHART_TICK_COUNT = 5;
const CHART_STEP = 500;
const DECIMAL_RADIX = 10;
const MIN_NUTRIENT_CHART_MAXIMUM = 20;
const MAX_NICE_NUTRIENT_TICK_FACTOR = 10;
const LARGE_RANGE_FRACTIONAL_TICK_FACTOR = 7.5;
const LARGE_RANGE_MINIMUM_MAGNITUDE = 10;
// eslint-disable-next-line @typescript-eslint/no-magic-numbers -- Standard nice-number scale factors.
const NICE_NUTRIENT_TICK_FACTORS = [1, 1.5, 2, 2.5, 5, 7.5] as const;

type StatisticsTrendChartMode = 'bars' | 'line';

@Component({
    selector: 'fd-statistics-nutrition-trend-card',
    imports: [
        DashboardWidgetHeaderComponent,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiBarChartComponent,
        FdUiCardComponent,
        FdUiChartLegendComponent,
        FdUiIconComponent,
        FdUiLineChartComponent,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './statistics-nutrition-trend-card.html',
    styleUrl: './statistics-nutrition-trend-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsNutritionTrendCardComponent {
    private readonly translateService = inject(TranslateService);

    protected readonly locale = injectCurrentLanguage();
    private readonly translationChange = toSignal(
        merge(this.translateService.onLangChange, this.translateService.onTranslationChange).pipe(startWith(null)),
        { initialValue: null },
    );

    public readonly tabs = input.required<FdUiTab[]>();
    public readonly selectedTab = model.required<string>();
    public readonly days = input.required<readonly StatisticsNutritionDay[]>();
    public readonly calorieGoal = input.required<number>();
    public readonly insights = input.required<readonly StatisticsTrendInsight[]>();

    protected readonly chartMode = signal<StatisticsTrendChartMode>('bars');
    protected readonly chartModeOptions: Array<FdUiSegmentedToggleOption<StatisticsTrendChartMode>> = [
        { value: 'bars', labelKey: 'STATISTICS.DASHBOARD.TREND.CHART_BARS' },
        { value: 'line', labelKey: 'STATISTICS.DASHBOARD.TREND.CHART_LINE' },
    ];
    private readonly chartNumberFormatter = computed(() => {
        this.translationChange();
        return new Intl.NumberFormat(resolveAppLocale(this.translateService.getCurrentLang()), { maximumFractionDigits: 0 });
    });

    protected readonly maxCalories = computed(() => {
        const maximum = Math.max(this.calorieGoal(), ...this.days().map(day => day.calories ?? 0), CHART_STEP);
        return Math.ceil(maximum / CHART_STEP) * CHART_STEP;
    });
    protected readonly maxNutrient = computed(() => {
        const maximum = Math.max(...this.days().flatMap(day => [day.protein, day.fat, day.carbs, day.fiber]), MIN_NUTRIENT_CHART_MAXIMUM);
        const rawTickStep = maximum / (CHART_TICK_COUNT - 1);
        const magnitude = DECIMAL_RADIX ** Math.floor(Math.log10(rawTickStep));
        const normalizedStep = rawTickStep / magnitude;
        const factor =
            NICE_NUTRIENT_TICK_FACTORS.find(
                candidate =>
                    candidate >= normalizedStep &&
                    (candidate !== LARGE_RANGE_FRACTIONAL_TICK_FACTOR || magnitude >= LARGE_RANGE_MINIMUM_MAGNITUDE),
            ) ?? MAX_NICE_NUTRIENT_TICK_FACTOR;
        return factor * magnitude * (CHART_TICK_COUNT - 1);
    });
    protected readonly chartMaximum = computed(() => {
        if (this.selectedTab() === 'macros') {
            return this.maxNutrient();
        }
        if (this.selectedTab() === 'distribution') {
            return PERCENT_MAX;
        }
        return this.maxCalories();
    });
    protected readonly ticks = computed(() =>
        Array.from({ length: CHART_TICK_COUNT }, (_, index) =>
            Math.round(this.chartMaximum() * ((CHART_TICK_COUNT - index - 1) / (CHART_TICK_COUNT - 1))),
        ),
    );
    private readonly distributionDays = computed(() =>
        this.days().map(day => {
            const protein = day.protein * PROTEIN_CALORIES_PER_GRAM;
            const fat = day.fat * FAT_CALORIES_PER_GRAM;
            const carbs = day.carbs * CARB_CALORIES_PER_GRAM;
            const fiber = day.fiber * FIBER_CALORIES_PER_GRAM;
            const total = protein + fat + carbs + fiber;
            return {
                ...day,
                protein: this.toPercent(protein, total),
                fat: this.toPercent(fat, total),
                carbs: this.toPercent(carbs, total),
                fiber: this.toPercent(fiber, total),
            };
        }),
    );
    protected readonly barChartLayout = computed<FdUiBarChartLayout>(() => {
        if (this.selectedTab() === 'macros') {
            return 'grouped';
        }
        if (this.selectedTab() === 'distribution') {
            return 'stacked';
        }
        return 'single';
    });
    protected readonly nutrientDefinitions = computed(() => {
        this.translationChange();
        return [
            {
                key: 'protein' as const,
                label: this.translateService.instant('STATISTICS.DASHBOARD.NUTRIENTS.PROTEIN'),
                color: 'var(--fd-color-nutrition-proteins)',
            },
            {
                key: 'fat' as const,
                label: this.translateService.instant('STATISTICS.DASHBOARD.NUTRIENTS.FAT'),
                color: 'var(--fd-color-orange-500)',
            },
            {
                key: 'carbs' as const,
                label: this.translateService.instant('STATISTICS.DASHBOARD.NUTRIENTS.CARBS'),
                color: 'var(--fd-color-nutrition-carbs)',
            },
            {
                key: 'fiber' as const,
                label: this.translateService.instant('STATISTICS.DASHBOARD.NUTRIENTS.FIBER'),
                color: 'var(--fd-color-rose-500)',
            },
        ];
    });
    protected readonly barChartCategories = computed<readonly FdUiBarChartCategory[]>(() => {
        const definitions = this.nutrientDefinitions();

        const days = this.selectedTab() === 'distribution' ? this.distributionDays() : this.days();
        return days.map(day => {
            if (this.selectedTab() === 'calories') {
                return {
                    label: day.label,
                    ariaLabel: `${day.label}: ${day.calories ?? 0}`,
                    values: [
                        {
                            label: this.translateService.instant('GENERAL.NUTRIENTS.CALORIES'),
                            value: day.calories,
                            color: 'var(--fd-color-primary-500)',
                        },
                    ],
                };
            }

            return {
                label: day.label,
                ariaLabel: day.label,
                values: definitions.map(({ key, label, color }) => ({
                    label,
                    value: day.calories === null ? null : day[key],
                    color,
                })),
            };
        });
    });
    protected readonly barChartReferenceLines = computed<readonly FdUiBarChartReferenceLine[]>(() => {
        if (this.selectedTab() !== 'calories' || this.calorieGoal() <= 0) {
            return [];
        }
        return this.calorieReferenceLines().map(line => ({ value: line.value, label: line.label, color: line.color }));
    });
    protected readonly calorieLinePoints = computed<readonly FdUiLineChartPoint[]>(() =>
        this.days().map(day => ({ label: day.label, value: day.calories })),
    );
    protected readonly calorieReferenceLines = computed<readonly FdUiLineChartReferenceLine[]>(() => {
        this.translationChange();
        if (this.selectedTab() !== 'calories' || this.calorieGoal() <= 0) {
            return [];
        }
        return [
            {
                value: this.calorieGoal(),
                label: this.translateService.instant('STATISTICS.DASHBOARD.TREND.GOAL', {
                    value: this.formatChartNumber(this.calorieGoal()),
                }),
                color: 'var(--fd-color-text-subtle)',
                lineStyle: 'dashed',
                outOfRangeBehavior: 'hide',
            },
        ];
    });
    protected readonly nutrientLineSeries = computed(() => this.buildNutrientSeries(this.days()));
    protected readonly distributionLineSeries = computed(() => this.buildNutrientSeries(this.distributionDays()));
    protected readonly selectedLineSeries = computed<readonly FdUiLineChartSeries[]>(() => {
        if (this.selectedTab() === 'macros') {
            return this.nutrientLineSeries();
        }
        if (this.selectedTab() === 'distribution') {
            return this.distributionLineSeries();
        }
        return [];
    });

    protected readonly chartUnitKey = computed(() => {
        if (this.selectedTab() === 'macros') {
            return 'GENERAL.UNITS.G';
        }
        if (this.selectedTab() === 'distribution') {
            return 'STATISTICS.DASHBOARD.TREND.PERCENT_UNIT';
        }
        return 'GENERAL.UNITS.KCAL';
    });

    protected onTabChange(value: string): void {
        this.selectedTab.set(value);
    }

    protected readonly formatChartNumber = (value: number): string => this.chartNumberFormatter().format(value);

    protected readonly insightIcons: ReadonlyMap<string, string> = new Map([
        ['calories', 'local_fire_department'],
        ['protein', 'fitness_center'],
        ['fat', 'water_drop'],
        ['completeness', 'calendar_month'],
    ]);

    private buildNutrientSeries(days: readonly StatisticsNutritionDay[]): readonly FdUiLineChartSeries[] {
        return this.nutrientDefinitions().map(({ key, label, color }) => ({
            label,
            color,
            fillColor: 'transparent',
            points: days.map(day => ({ label: day.label, value: day[key] })),
        }));
    }

    private toPercent(value: number, maximum: number): number {
        return maximum > 0 ? Math.max(0, (value / maximum) * PERCENT_MAX) : 0;
    }
}
