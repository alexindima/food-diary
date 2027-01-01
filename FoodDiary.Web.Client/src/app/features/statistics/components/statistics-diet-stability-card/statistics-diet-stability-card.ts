import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import type { StatisticsReport } from '../../models/statistics-report';
import { comparisonLabel, metricLabel, NUTRIENTS, panelChange, panelNumber, PERCENT } from '../statistics-panel-values';

type NutrientMeter = { percent: string | null; fill: number; over: boolean };

function nutrientMeter(value: number | null, goal: number | null, language: string): NutrientMeter {
    if (value === null || goal === null || goal <= 0 || value < 0) {
        return { percent: null, fill: 0, over: false };
    }
    const over = value > goal;
    const percent = Math.round((PERCENT * value) / goal);
    // Above the goal, scale the whole bar to the intake so only the excess is hatched.
    const fill = (PERCENT * Math.min(value, goal)) / Math.max(value, goal);
    let label = `${panelNumber(percent, language)}%`;
    if (percent === 0 && value > 0) {
        label = '<1%';
    } else if (percent === PERCENT && value !== goal) {
        label = over ? '>100%' : '<100%';
    }
    return { percent: label, fill, over };
}

@Component({
    selector: 'fd-statistics-diet-stability-card',
    imports: [FdUiCardHeaderDirective, FdUiCardTitleDirective, TranslatePipe, FdUiCardComponent, FdUiIconComponent, SkeletonComponent],
    templateUrl: './statistics-diet-stability-card.html',
    styleUrl: './statistics-diet-stability-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsDietStabilityCardComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);
    public readonly comparisonLoading = input(false);
    protected readonly nutrients = NUTRIENTS;
    protected readonly rows = computed(() => {
        const report = this.data();
        const language = this.language();
        const comparisonLoading = this.comparisonLoading();
        const { values, goals, previous } = report.overall;
        return NUTRIENTS.map(nutrient => {
            const { key } = nutrient;
            const value = values[key];
            const goal = goals[key];
            const change = report.comparisonAvailable ? panelChange(value, previous[key], language) : null;
            return {
                ...nutrient,
                title: metricLabel(key),
                value: panelNumber(value, language),
                goal: panelNumber(goal, language),
                meter: nutrientMeter(value, goal, language),
                comparisonPending: comparisonLoading && value !== null,
                change,
                comparison: comparisonLabel(change),
            };
        });
    });
}
