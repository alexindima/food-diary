import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    LOCALE_ID,
    model,
    output,
    untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import {
    fdUiAddLocalDays,
    fdUiAddLocalMonths,
    fdUiFormatDateInputValue,
    fdUiStartOfLocalDay,
    fdUiStartOfLocalMonth,
} from '../date/fd-ui-date.utils';
import { FdUiSelectComponent, type FdUiSelectOption } from '../select/fd-ui-select';
import { CurrentLocalDayService } from './current-local-day.service';
import type { FdUiCalendarCell, FdUiCalendarMarker } from './fd-ui-calendar.types';
import { FdUiCalendarWeekComponent } from './fd-ui-calendar-week';

export type { FdUiCalendarMarker, FdUiCalendarMarkerTone } from './fd-ui-calendar.types';

export type FdUiCalendarSelectionMode = 'date' | 'week';
export type FdUiCalendarAppearance = 'standalone' | 'embedded' | 'month-grid';

const WEEK_DAYS_COUNT = 7;
const CALENDAR_WEEKS_COUNT = 6;
const UTC_WEEKDAY_REFERENCE_YEAR = 2024;
const UTC_WEEKDAY_REFERENCE_MONTH = 0;
const UTC_WEEKDAY_REFERENCE_DAY = 7;
const PREVIOUS_DAY_OFFSET = -1;
const NEXT_DAY_OFFSET = 1;
const PREVIOUS_WEEK_OFFSET = -WEEK_DAYS_COUNT;
const NEXT_WEEK_OFFSET = WEEK_DAYS_COUNT;
const PREVIOUS_MONTH_OFFSET = -1;
const NEXT_MONTH_OFFSET = 1;
const LAST_WEEKDAY_OFFSET = CALENDAR_WEEKS_COUNT;
const YEAR_PICKER_PAST_YEARS = 120;
const YEAR_PICKER_FUTURE_YEARS = 10;
const MONTHS_PER_YEAR = 12;

@Component({
    selector: 'fd-ui-calendar',
    imports: [FdUiButtonComponent, FdUiCalendarWeekComponent, FdUiSelectComponent, TranslatePipe],
    templateUrl: './fd-ui-calendar.html',
    styleUrl: './fd-ui-calendar.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiCalendarComponent {
    private readonly defaultLocale = inject(LOCALE_ID);
    private readonly translateService = inject(TranslateService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    private readonly localDay = inject(CurrentLocalDayService);

    private readonly language = toSignal(this.translateService.onLangChange.pipe(map(event => event.lang)), {
        initialValue: this.translateService.getCurrentLang() ?? this.defaultLocale,
    });
    public readonly referenceToday = input<Date | null>(null);
    private readonly today = computed(() => this.stripTime(this.referenceToday() ?? this.localDay.today()));
    private pendingFocusDate: Date | null = null;

    public readonly value = model<Date | null>(null);
    public readonly dateSelected = output<Date>();
    public readonly displayMonth = model<Date | null>(null);
    private readonly activeDate = linkedSignal(() => this.value() ?? untracked(this.displayMonth) ?? this.today());
    public readonly min = input<Date | null>(null);
    public readonly max = input<Date | null>(null);
    public readonly latestSelectableDate = input<Date | null>(null);
    public readonly weekStartsOn = input<0 | 1>(1);
    public readonly selectionMode = input<FdUiCalendarSelectionMode>('date');
    public readonly appearance = input<FdUiCalendarAppearance>('standalone');
    public readonly locale = input<string | null>(null);
    public readonly selectedWeekLabel = input<string | null>(null);
    public readonly markers = input<readonly FdUiCalendarMarker[]>([]);
    public readonly allowYearSelection = input(false);

    protected readonly monthGrid = computed(() => this.appearance() === 'month-grid');

    protected readonly visibleMonth = computed(() => {
        const month = this.displayMonth() ?? this.value() ?? this.activeDate();
        return this.startOfMonth(month);
    });

    protected readonly monthLabel = computed(() => {
        if (this.monthGrid()) {
            return `${this.monthOnlyLabel()} ${this.visibleYear()}`;
        }
        return new Intl.DateTimeFormat(this.effectiveLocale(), {
            month: 'long',
            year: 'numeric',
        }).format(this.visibleMonth());
    });

    protected readonly monthOnlyLabel = computed(() =>
        new Intl.DateTimeFormat(this.effectiveLocale(), { month: 'long' }).format(this.visibleMonth()),
    );
    protected readonly visibleYear = computed(() => this.visibleMonth().getFullYear());
    protected readonly previousMonthDisabled = computed(() => {
        const min = this.min();
        return min !== null && this.visibleMonth() <= this.startOfMonth(min);
    });
    protected readonly nextMonthDisabled = computed(() => {
        const max = this.max();
        return max !== null && this.visibleMonth() >= this.startOfMonth(max);
    });
    protected readonly yearOptions = computed<Array<FdUiSelectOption<number>>>(() => {
        const year = this.visibleYear();
        const first = this.min()?.getFullYear() ?? Math.min(year, this.today().getFullYear() - YEAR_PICKER_PAST_YEARS);
        const last = this.max()?.getFullYear() ?? Math.max(year, this.today().getFullYear() + YEAR_PICKER_FUTURE_YEARS);
        return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => ({
            value: first + index,
            label: String(first + index),
        }));
    });

    protected readonly weekdayLabels = computed(() => {
        const startIndex = this.weekStartsOn();
        return Array.from({ length: WEEK_DAYS_COUNT }, (_, index) => {
            const day = new Date(
                Date.UTC(
                    UTC_WEEKDAY_REFERENCE_YEAR,
                    UTC_WEEKDAY_REFERENCE_MONTH,
                    UTC_WEEKDAY_REFERENCE_DAY + ((startIndex + index) % WEEK_DAYS_COUNT),
                ),
            );
            return new Intl.DateTimeFormat(this.effectiveLocale(), { weekday: 'short', timeZone: 'UTC' }).format(day);
        });
    });

    private readonly effectiveLocale = computed(() => this.locale() ?? this.language());

    private readonly markersByDate = computed(() => {
        const byDate = new Map<string, Map<string, FdUiCalendarMarker>>();
        for (const marker of this.markers()) {
            const group = byDate.get(marker.date) ?? new Map<string, FdUiCalendarMarker>();
            group.set(`${marker.tone}:${marker.label}`, marker);
            byDate.set(marker.date, group);
        }
        return byDate;
    });

    protected readonly weeks = computed(() => {
        const todayIso = this.toIsoDate(this.today());
        const markersByDate = this.markersByDate();
        const monthStart = this.visibleMonth();
        const gridStart = this.startOfWeek(monthStart);
        const selectedValue = this.value();
        const selectedIso = selectedValue !== null ? this.toIsoDate(selectedValue) : null;
        const selectedWeekStart = selectedValue !== null ? this.startOfWeek(selectedValue) : null;
        const activeIso = this.toIsoDate(this.activeDate());

        return Array.from({ length: CALENDAR_WEEKS_COUNT }, (_week, weekIndex) =>
            Array.from({ length: WEEK_DAYS_COUNT }, (_day, dayIndex) => {
                const cellDate = this.addDays(gridStart, weekIndex * WEEK_DAYS_COUNT + dayIndex);
                const iso = this.toIsoDate(cellDate);
                const markers = [...(markersByDate.get(iso)?.values() ?? [])];
                const dateLabel = new Intl.DateTimeFormat(this.effectiveLocale(), {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                }).format(cellDate);
                const isSelected =
                    this.selectionMode() === 'week'
                        ? selectedWeekStart !== null && this.isSameWeek(cellDate, selectedWeekStart)
                        : iso === selectedIso;

                return {
                    date: cellDate,
                    iso,
                    label: String(cellDate.getDate()),
                    isCurrentMonth: cellDate.getMonth() === monthStart.getMonth(),
                    isToday: iso === todayIso,
                    isSelected,
                    isWeekSelected: this.selectionMode() === 'week' && isSelected,
                    isActive: iso === activeIso,
                    isDisabled: this.isSelectionOutOfRange(cellDate),
                    ariaLabel: [dateLabel, ...markers.map(marker => marker.label)].join('. '),
                    markers,
                } satisfies FdUiCalendarCell;
            }),
        );
    });

    protected readonly displayWeeks = computed(() =>
        this.monthGrid() ? this.weeks().filter(week => week.some(cell => cell.isCurrentMonth)) : this.weeks(),
    );

    protected selectDate(date: Date): void {
        if (this.isSelectionOutOfRange(date)) {
            return;
        }

        const normalized = this.selectionMode() === 'week' ? this.startOfWeek(date) : this.stripTime(date);
        if (this.pendingFocusDate !== null) {
            this.focusCell(normalized);
        }
        this.activeDate.set(normalized);
        this.value.set(normalized);
        this.dateSelected.emit(normalized);
    }

    protected showPreviousMonth(): void {
        this.changeMonth(-1);
    }

    protected showNextMonth(): void {
        this.changeMonth(1);
    }

    protected onYearChange(year: number | null): void {
        if (year === null || !this.yearOptions().some(option => option.value === year)) {
            return;
        }
        this.changeMonth((year - this.visibleYear()) * MONTHS_PER_YEAR);
    }

    protected onCellKeydown(event: KeyboardEvent, date: Date): void {
        const nextDate = this.getNextDateForKey(event, this.pendingFocusDate ?? date);

        if (nextDate === null) {
            return;
        }

        event.preventDefault();
        const normalized = this.clampDate(this.stripTime(nextDate), this.min(), this.max());
        if (this.monthGrid() && this.isSelectionOutOfRange(normalized)) {
            return;
        }
        this.activeDate.set(normalized);

        if (normalized.getMonth() !== this.visibleMonth().getMonth() || normalized.getFullYear() !== this.visibleMonth().getFullYear()) {
            this.displayMonth.set(this.startOfMonth(normalized));
        }

        this.focusCell(normalized);
    }

    private getNextDateForKey(event: KeyboardEvent, date: Date): Date | null {
        const handlers = new Map<string, () => Date>([
            ['ArrowLeft', (): Date => this.addDays(date, PREVIOUS_DAY_OFFSET)],
            ['ArrowRight', (): Date => this.addDays(date, NEXT_DAY_OFFSET)],
            ['ArrowUp', (): Date => this.addDays(date, PREVIOUS_WEEK_OFFSET)],
            ['ArrowDown', (): Date => this.addDays(date, NEXT_WEEK_OFFSET)],
            ['Home', (): Date => this.startOfWeek(date)],
            ['End', (): Date => this.addDays(this.startOfWeek(date), LAST_WEEKDAY_OFFSET)],
            ['PageUp', (): Date => this.addMonths(date, PREVIOUS_MONTH_OFFSET)],
            ['PageDown', (): Date => this.addMonths(date, NEXT_MONTH_OFFSET)],
        ]);

        const handler = handlers.get(event.key);
        if (handler !== undefined) {
            return handler();
        }

        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.selectDate(date);
        }

        return null;
    }

    private changeMonth(offset: number): void {
        const target = this.startOfMonth(
            this.clampDate(this.startOfMonth(this.addMonths(this.visibleMonth(), offset)), this.min(), this.max()),
        );
        this.displayMonth.set(target);
        this.activeDate.set(this.clampDate(target, this.min(), this.max()));
        this.focusCell(this.activeDate());
    }

    private focusCell(date: Date): void {
        this.pendingFocusDate = date;
        afterNextRender(
            () => {
                if (this.pendingFocusDate?.getTime() !== date.getTime()) {
                    return;
                }
                this.pendingFocusDate = null;
                const iso = this.toIsoDate(date);
                const host = this.host.nativeElement;
                const cell = host.querySelector(`[data-date="${iso}"]`);
                if (cell instanceof HTMLElement) {
                    cell.focus();
                }
            },
            { injector: this.injector },
        );
    }

    private startOfWeek(date: Date): Date {
        const normalized = this.stripTime(date);
        const delta = (normalized.getDay() - this.weekStartsOn() + WEEK_DAYS_COUNT) % WEEK_DAYS_COUNT;
        return this.addDays(normalized, -delta);
    }

    private isSameWeek(date: Date, weekStart: Date): boolean {
        return this.toIsoDate(this.startOfWeek(date)) === this.toIsoDate(weekStart);
    }

    private isSelectionOutOfRange(date: Date): boolean {
        const comparableDate = this.selectionMode() === 'week' ? this.startOfWeek(date) : date;
        const minimum = this.min();
        const max = this.max();
        const latest = this.latestSelectableDate();
        const maximum = latest !== null && (max === null || latest < max) ? latest : max;
        const comparableMinimum = minimum !== null && this.selectionMode() === 'week' ? this.startOfWeek(minimum) : minimum;
        const comparableMaximum = maximum !== null && this.selectionMode() === 'week' ? this.startOfWeek(maximum) : maximum;
        return this.isOutOfRange(comparableDate, comparableMinimum, comparableMaximum);
    }

    private startOfMonth(date: Date): Date {
        return fdUiStartOfLocalMonth(date);
    }

    private addDays(date: Date, days: number): Date {
        return fdUiAddLocalDays(date, days);
    }

    private addMonths(date: Date, months: number): Date {
        return fdUiAddLocalMonths(date, months);
    }

    private clampDate(date: Date, min: Date | null, max: Date | null): Date {
        if (min !== null && date < this.stripTime(min)) {
            return this.stripTime(min);
        }

        if (max !== null && date > this.stripTime(max)) {
            return this.stripTime(max);
        }

        return date;
    }

    private isOutOfRange(date: Date, min: Date | null, max: Date | null): boolean {
        const normalized = this.stripTime(date);
        if (min !== null && normalized < this.stripTime(min)) {
            return true;
        }

        if (max !== null && normalized > this.stripTime(max)) {
            return true;
        }

        return false;
    }

    private stripTime(date: Date): Date {
        return fdUiStartOfLocalDay(date);
    }

    private toIsoDate(date: Date): string {
        return fdUiFormatDateInputValue(date);
    }
}
