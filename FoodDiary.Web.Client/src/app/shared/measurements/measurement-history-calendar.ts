import { computed, type Signal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import type { Observable } from 'rxjs';

import {
    buildDefaultHistoryCustomRange,
    formatHistoryDateInput,
    type HistoryCustomRange,
    type HistoryRange,
    isHistoryRange,
} from '../lib/history-range.utils';
import { compareDatesDesc } from '../lib/local-date.utils';
import { measurementDateInputValue, measurementMonthRange } from '../lib/measurement-date.utils';
import { type CalendarDate, calendarDate } from '../models/semantics/date-value';
import { MEASUREMENT_CALENDAR_FETCH_LIMIT } from './measurement-history.constants';
import { buildMeasurementHistoryFiltersForRange, calculateMeasurementHistoryRangeDates } from './measurement-history-range';

type DatedEntry = { date: CalendarDate };

/** Keeps the selected chart period and the visible calendar month on the same profile day. */
export class MeasurementHistoryCalendar<T extends DatedEntry> {
    private readonly viewedMonthEnd = signal<Date | null>(null);
    public readonly today = computed(() => formatHistoryDateInput(this.todayDate()));
    private readonly periodEnd = computed(() => this.viewedMonthEnd() ?? this.todayDate());
    public readonly selectedRange = signal<HistoryRange>('month');
    public readonly customRangeModel = signal<{ range: HistoryCustomRange | null }>({ range: null });
    public readonly currentRange = computed(() =>
        calculateMeasurementHistoryRangeDates(this.selectedRange(), this.customRangeModel().range, this.periodEnd()),
    );
    public readonly filters = computed(() =>
        buildMeasurementHistoryFiltersForRange(this.selectedRange(), this.customRangeModel().range, this.periodEnd()),
    );
    public readonly entriesDescending = computed(() => [...this.entries()].sort((a, b) => compareDatesDesc(a.date, b.date)));
    public readonly month = computed(() => {
        const end = this.currentRange().end;
        const visible = end > this.todayDate() ? this.todayDate() : end;
        return formatHistoryDateInput(new Date(visible.getFullYear(), visible.getMonth(), 1));
    });

    // Older months only need a cursor read if the latest page no longer contains
    // a previous measurement for the first date in the requested month.
    private readonly olderMonth = rxResource({
        params: () => {
            const month = this.month();
            const entries = this.entriesDescending();
            const oldest = entries.at(-1);
            if (
                oldest === undefined ||
                entries.length < MEASUREMENT_CALENDAR_FETCH_LIMIT ||
                measurementDateInputValue(oldest.date) < month
            ) {
                return undefined;
            }
            const end = measurementMonthRange(month)?.end;
            return end === undefined ? undefined : { dateTo: calendarDate(formatHistoryDateInput(end)), entries };
        },
        stream: ({ params }) => this.fetchPage(params.dateTo, MEASUREMENT_CALENDAR_FETCH_LIMIT),
    });

    public readonly loading = this.olderMonth.isLoading;
    public readonly failed = computed(() => this.olderMonth.error() !== undefined);
    public readonly visibleEntries = computed(() => (this.olderMonth.hasValue() ? this.olderMonth.value() : this.entriesDescending()));

    public constructor(
        private readonly todayDate: Signal<Date>,
        private readonly entries: Signal<T[]>,
        private readonly fetchPage: (dateTo: CalendarDate, limit: number) => Observable<T[]>,
    ) {}

    public showInitialMonth(date: string | null): void {
        if (date !== null && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) && date <= this.today()) {
            this.showMeasurement(date);
        }
    }

    public showMeasurement(date: string | null): void {
        const range = date === null ? null : measurementMonthRange(date);
        if (range !== null) {
            this.selectMonth(range.start);
        }
    }

    public shiftMonth(offset: number): void {
        const month = measurementMonthRange(this.month());
        if (month === null || (offset !== -1 && offset !== 1)) {
            return;
        }
        const next = new Date(month.start.getFullYear(), month.start.getMonth() + offset, 1);
        if (next <= this.todayDate()) {
            this.selectMonth(next);
        }
    }

    public retry(): void {
        this.olderMonth.reload();
    }

    public changeRange(value: string): void {
        if (!isHistoryRange(value) || value === this.selectedRange()) {
            return;
        }

        this.selectedRange.set(value);
        const custom = this.customRangeModel().range;
        if (value === 'custom') {
            if (custom === null || custom.start === null || custom.end === null) {
                this.customRangeModel.set({ range: buildDefaultHistoryCustomRange(this.periodEnd()) });
            }
            return;
        }

        if (custom !== null && custom.end !== null) {
            this.anchorMonth(custom.end);
        }
        this.customRangeModel.set({ range: null });
    }

    private selectMonth(month: Date): void {
        this.anchorMonth(month);
        this.selectedRange.set('month');
        this.customRangeModel.set({ range: null });
    }

    private anchorMonth(date: Date): void {
        const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
        this.viewedMonthEnd.set(formatHistoryDateInput(end) >= this.today() ? null : end);
    }
}
