import {
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    viewChildren,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    FdUiCardHeaderDirective,
    type FdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardTitleDirective,
    FdUiHintDirective,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { CalendarDatePipe } from '../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../shared/i18n/localized-number-formatter';
import { APP_LANGUAGE_RU, resolveAppLocale } from '../../../shared/lib/locale.constants';
import { measurementDateInputValue } from '../../../shared/lib/measurement-date.utils';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import type { WaistEntry } from '../../../shared/models/waist-entry.data';
import type { WeightEntry } from '../../../shared/models/weight-entry.data';
import { SkeletonComponent } from '../skeleton/skeleton';

const FRACTION_DIGITS = 2;
const WEEK_LENGTH = 7;
const MONTH_PREFIX_LENGTH = 7;
const DAY_OFFSETS: Readonly<Record<string, number>> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -WEEK_LENGTH,
    ArrowDown: WEEK_LENGTH,
};

@Component({
    selector: 'fd-measurement-history-calendar',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        CalendarDatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiHintDirective,
        FdUiIconComponent,
        SkeletonComponent,
        TranslatePipe,
    ],
    templateUrl: './measurement-history-calendar.html',
    styleUrl: './measurement-history-calendar.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MeasurementHistoryCalendarComponent {
    private readonly measurements = inject(MeasurementSystemService);

    public readonly metric = input.required<'weight' | 'waist'>();
    public readonly entries = input.required<readonly WeightEntry[] | readonly WaistEntry[]>();
    public readonly today = input.required<string>();
    public readonly month = input.required<string>();
    public readonly highlightedDate = input<string | null>(null);
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly loadingFeedback = input<'local' | 'group'>('local');
    public readonly hasError = input(false);

    public readonly selectDate = output<string>();
    public readonly highlightDate = output<string | null>();
    public readonly shiftMonth = output<number>();
    public readonly showAll = output();
    public readonly retry = output();

    private readonly dayButtons = viewChildren<ElementRef<HTMLButtonElement>>('dayButton');
    protected readonly language = injectCurrentLanguage();
    protected readonly unitKey = computed(() =>
        this.metric() === 'weight' ? this.measurements.weightUnitKey() : this.measurements.lengthUnitKey(),
    );
    protected readonly dayPattern = computed(() => (this.language() === APP_LANGUAGE_RU ? 'd MMMM' : 'MMMM d'));
    private readonly monthKey = computed(() => this.month().slice(0, MONTH_PREFIX_LENGTH));
    protected readonly isCurrentMonth = computed(() => this.monthKey() >= this.today().slice(0, MONTH_PREFIX_LENGTH));

    protected readonly calendar = computed(() => {
        const locale = resolveAppLocale(this.language());
        const first = new Date(`${this.monthKey()}-01T00:00:00Z`);
        const year = first.getUTCFullYear();
        const month = first.getUTCMonth();
        const offset = (first.getUTCDay() + WEEK_LENGTH - 1) % WEEK_LENGTH;
        const length = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
        const longDate = new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeZone: 'UTC' });

        return {
            title: `${first.toLocaleDateString(locale, { month: 'long', timeZone: 'UTC' })} ${year}`,
            weekdays: Array.from({ length: WEEK_LENGTH }, (_, index) => weekday.format(Date.UTC(year, month, 1 - offset + index))),
            days: Array.from({ length }, (_, index) => {
                const date = new Date(Date.UTC(year, month, index + 1));
                const iso = measurementDateInputValue(date.toISOString());
                return {
                    iso,
                    day: index + 1,
                    column: index === 0 ? offset + 1 : null,
                    label: longDate.format(date),
                    future: iso > this.today(),
                };
            }),
        };
    });

    // Keep the last measurement before the month for the first day's comparison.
    private readonly measurementsByDate = computed(() => {
        const entries = this.entries().map(entry => ({
            iso: measurementDateInputValue(entry.date),
            date: entry.date,
            value: 'weightKg' in entry ? entry.weightKg : entry.circumferenceCm,
        }));
        entries.sort((a, b) => a.iso.localeCompare(b.iso));
        const number = getLocalizedNumberFormatter(this.language(), 0, FRACTION_DIGITS);
        const cellNumber = new Intl.NumberFormat(resolveAppLocale(this.language()), {
            maximumFractionDigits: FRACTION_DIGITS,
            useGrouping: false,
        });
        return new Map(
            entries.map(({ iso, date, value }, index) => {
                const previous = entries[index - 1];
                const display = this.displayValue(value);
                const delta = previous === undefined ? null : this.displayValue(value - previous.value);
                return [
                    iso,
                    {
                        date,
                        value: number.format(display),
                        cellValue: cellNumber.format(display),
                        delta: delta === null ? null : `${delta > 0 ? '+' : ''}${number.format(delta === 0 ? 0 : delta).replace('-', '−')}`,
                        icon: trendIcon(delta),
                    },
                ];
            }),
        );
    });
    protected readonly days = computed(() => {
        const measurements = this.measurementsByDate();
        return this.calendar().days.map(day => ({ ...day, entry: day.future ? null : (measurements.get(day.iso) ?? null) }));
    });
    private readonly newestFirst = computed(() => [...this.days()].reverse());
    private readonly latest = computed(() => this.newestFirst().find(day => day.entry !== null));
    protected readonly summary = computed(() => {
        const highlighted = this.highlightedDate();
        const active = this.days().find(day => day.iso === highlighted && day.entry !== null) ?? this.latest();
        return active === undefined || active.entry === null ? null : { ...active.entry, iso: active.iso };
    });
    protected readonly tabStop = linkedSignal(() => this.latest()?.iso ?? this.newestFirst().find(day => !day.future)?.iso);

    private displayValue(value: number): number {
        return this.metric() === 'weight'
            ? this.measurements.displayWeight(value, FRACTION_DIGITS)
            : this.measurements.displayLength(value, FRACTION_DIGITS);
    }

    protected focusDay(iso: string, measured: boolean): void {
        this.tabStop.set(iso);
        this.highlightDate.emit(measured ? iso : null);
    }

    protected navigate(event: KeyboardEvent, index: number): void {
        const offset = DAY_OFFSETS[event.key];
        if (offset === undefined) {
            return;
        }
        event.preventDefault();
        const next = this.dayButtons()[index + offset]?.nativeElement;
        if (next !== undefined && !next.disabled) {
            next.focus();
        }
    }
}

function trendIcon(delta: number | null): string {
    if (delta === null || delta === 0) {
        return 'trending_flat';
    }
    return delta > 0 ? 'trending_up' : 'trending_down';
}
