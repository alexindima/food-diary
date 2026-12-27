import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { shiftPeriod } from '../../lib/statistics-data-mapper';
import type { DateRange, StatisticsReport } from '../../models/statistics-report';
import { metricLabel, metricUnit, panelChange, panelMetric, panelNumber, PERCENT } from '../statistics-panel-values';

function previousDates(period: DateRange, language: string): string {
    const { start, end } = shiftPeriod(period, -1);
    return new Intl.DateTimeFormat(resolveAppLocale(language), {
        day: 'numeric',
        month: 'short',
        year: start.getFullYear() === period.end.getFullYear() ? undefined : 'numeric',
    }).formatRange(start, end);
}

function goalNote(tracked: number, delta: string | null): string {
    if (tracked === 0) {
        return 'STATISTICS.PANELS.PERIOD_PLAN';
    }
    if (delta === null) {
        return 'STATISTICS.PANELS.INCOMPLETE_GOAL';
    }
    return delta === '0' ? 'NUTRITION_TREND.ON_TARGET' : 'STATISTICS.PANELS.GOAL_DELTA';
}

@Component({
    selector: 'fd-statistics-overview-card',
    imports: [TranslatePipe, FdUiCardComponent, SkeletonComponent],
    templateUrl: './statistics-overview-card.html',
    styleUrl: './statistics-overview-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsOverviewCardComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);
    public readonly comparisonLoading = input(false);
    public readonly comparisonFailed = input(false);
    private readonly comparisonNote = computed(() => {
        if (this.comparisonLoading()) {
            return 'STATISTICS.PANELS.COMPARISON_LOADING';
        }
        return this.comparisonFailed() ? 'STATISTICS.PANELS.COMPARISON_UNAVAILABLE' : 'STATISTICS.PANELS.NO_COMPARISON';
    });

    protected readonly summary = computed(() => {
        const report = this.data();
        const { overall } = report;
        const language = this.language();
        const metric = panelMetric(report.metric);
        const value = overall.values[metric];
        const target = overall.goals[metric];
        const delta = panelChange(value, target, language, metric);
        const previous = report.comparisonAvailable ? overall.previous[metric] : null;
        return {
            label: metric === 'calories' ? 'STATISTICS.PANELS.AVERAGE' : 'STATISTICS.PANELS.DAILY',
            metric: metricLabel(metric),
            value: panelNumber(value, language, metric),
            valueNote: previous === null ? this.comparisonNote() : 'STATISTICS.PANELS.TRACKED_DAYS',
            goal: panelNumber(target, language, metric),
            goalMissing: target === null,
            goalNote: goalNote(overall.tracked, delta),
            delta,
            previous:
                previous === null ? null : { value: panelNumber(previous, language, metric), dates: previousDates(overall, language) },
            coverage: overall.days > 0 ? Math.round((PERCENT * overall.tracked) / overall.days) : 0,
            unit: metricUnit(metric),
        };
    });
}
