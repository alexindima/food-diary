import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { capitalizeFirstLetter } from '../../../../shared/lib/text-display.utils';
import type { StatisticsReport } from '../../models/statistics-report';
import { metricUnit, panelChange, panelMetric, panelNumber, selectionDates } from '../statistics-panel-values';
import { StatisticsBreakdownComponent } from './statistics-breakdown';

@Component({
    selector: 'fd-statistics-meal-structure-card',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiSegmentedToggleComponent,
        SkeletonComponent,
        StatisticsBreakdownComponent,
    ],
    templateUrl: './statistics-meal-structure-card.html',
    styleUrl: './statistics-meal-structure-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsMealStructureCardComponent {
    private readonly language = injectCurrentLanguage();
    public readonly data = input.required<StatisticsReport>();
    public readonly loading = input(false);
    public readonly move = output<number>();
    public readonly meanChange = output<boolean>();
    public readonly drill = output();

    protected readonly options: Array<FdUiSegmentedToggleOption<'day' | 'mean'>> = [
        { value: 'day', labelKey: 'STATISTICS.PANELS.DAY' },
        { value: 'mean', labelKey: 'STATISTICS.PANELS.MEAN' },
    ];
    protected readonly grouped = computed(() => this.data().grain !== 'day');
    protected readonly average = computed(() => this.grouped() || this.data().mean);
    protected readonly intervalLabel = computed(() => {
        const { start, end } = this.data().selected;
        const format = new Intl.DateTimeFormat(this.language(), {
            weekday: this.average() ? undefined : 'long',
            day: 'numeric',
            month: 'short',
            year: this.average() ? 'numeric' : undefined,
        });
        return this.average() ? format.formatRange(start, end) : capitalizeFirstLetter(format.format(start));
    });
    protected readonly detail = computed(() => {
        const report = this.data();
        const { selected } = report;
        const metric = panelMetric(report.metric);
        const value = selected.values[metric];
        const compare = report.compare;
        const reference = compare ? selected.previous[metric] : selected.goals[metric];
        return {
            unit: metricUnit(metric),
            value: panelNumber(value, this.language(), metric),
            label: compare ? 'STATISTICS.PANELS.PREVIOUS' : 'STATISTICS.PANELS.GOAL',
            previousPeriodLabel: compare ? selectionDates(report, this.language()).previous : null,
            missing: compare ? 'STATISTICS.PANELS.NO_PREVIOUS' : 'NUTRITION_TREND.NO_GOAL',
            reference: reference === null ? null : panelNumber(reference, this.language(), metric),
            change: panelChange(value, reference, this.language(), metric),
        };
    });
}
