import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, model } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiSegmentedToggleComponent } from 'fd-ui-kit';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { StatisticsFacade } from '../../lib/statistics.facade';
import { getDateRangeDayCount, MAX_STATISTICS_PERIOD_DAYS, type StatisticsRange } from '../../lib/statistics-data-mapper';
import { STATISTICS_RANGE_TABS } from '../../lib/statistics-tabs.config';

type Dates = { start: string | Date | null; end: string | Date | null };

@Component({
    selector: 'fd-statistics-period',
    imports: [FdUiButtonComponent, FdUiDateInputComponent, FdUiSegmentedToggleComponent, FormField, TranslatePipe],
    templateUrl: './statistics-period.html',
    styleUrl: './statistics-period.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StatisticsPeriodComponent {
    protected readonly facade = inject(StatisticsFacade);
    protected readonly tabs = STATISTICS_RANGE_TABS;
    public readonly editing = model(false);
    protected readonly active = computed(() => (this.editing() ? 'custom' : this.facade.selectedRange()));
    private readonly draft = linkedSignal<Dates>(() => {
        if (!this.editing()) {
            return { start: null, end: null };
        }
        const { start, end } = this.facade.currentRange();
        return { start: formatDateInputValue(start), end: formatDateInputValue(end) };
    });
    protected readonly fields = form(this.draft);
    protected readonly invalidStart = linkedSignal({ source: this.editing, computation: () => false });
    protected readonly invalidEnd = linkedSignal({ source: this.editing, computation: () => false });
    private readonly dates = computed(() => ({
        start: parseLocalDateInputValue(this.draft().start),
        end: parseLocalDateInputValue(this.draft().end),
    }));
    protected readonly error = computed(() => {
        const { start, end } = this.dates();
        if (start === null || end === null || this.invalidStart() || this.invalidEnd()) {
            return 'STATISTICS.DATES.REQUIRED';
        }
        if (end < start) {
            return 'STATISTICS.DATES.ORDER';
        }
        if (end > this.facade.today()) {
            return 'STATISTICS.DATES.FUTURE';
        }
        return getDateRangeDayCount({ start, end }) > MAX_STATISTICS_PERIOD_DAYS ? 'STATISTICS.PERIOD_TOO_LONG' : null;
    });
    protected reselect(value: StatisticsRange): void {
        if (value === 'custom') {
            this.editing.update(open => !open);
        }
    }
    protected choose(value: StatisticsRange): void {
        if (value === 'custom') {
            this.editing.set(true);
            return;
        }
        this.editing.set(false);
        this.facade.changeRange(value);
    }
    protected apply(): void {
        const { start, end } = this.dates();
        if (start === null || end === null || this.error() !== null) {
            return;
        }
        this.facade.applyCustom({ start, end });
        this.editing.set(false);
    }
}
