import { CdkTrapFocus } from '@angular/cdk/a11y';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import { DOCUMENT } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    input,
    LOCALE_ID,
    model,
    signal,
    viewChild,
} from '@angular/core';

import { FdUiButtonComponent } from '../button/fd-ui-button';
import { CurrentLocalDayService } from '../calendar/current-local-day.service';
import { FdUiCalendarComponent } from '../calendar/fd-ui-calendar';
import { fdUiAddLocalDays, fdUiStartOfLocalDay, fdUiStartOfLocalWeek } from '../date/fd-ui-date.utils';
import { consumePickerEscape } from '../date/fd-ui-picker-events';
import { FdUiIconComponent } from '../icon/fd-ui-icon';

const WEEK_LAST_DAY_OFFSET = 6;
const PREVIOUS_WEEK_OFFSET = -7;
const NEXT_WEEK_OFFSET = 7;
let nextId = 0;

export function fdUiWeekRange(start: Date, locale: string, mode: 'compact' | 'full'): { label: string; description: string } {
    const end = fdUiAddLocalDays(start, WEEK_LAST_DAY_OFFSET);
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: mode === 'compact' ? 'short' : 'long' });
    // Intl.formatRange adds both years at New Year even when the requested fields omit the year.
    const label =
        mode === 'compact' && start.getFullYear() !== end.getFullYear()
            ? `${format.format(start)} – ${format.format(end)}`
            : format.formatRange(start, end);
    const description = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).formatRange(start, end);
    return { label, description };
}

@Component({
    selector: 'fd-ui-week-picker',
    imports: [CdkOverlayOrigin, CdkConnectedOverlay, CdkTrapFocus, FdUiButtonComponent, FdUiCalendarComponent, FdUiIconComponent],
    templateUrl: './fd-ui-week-picker.html',
    styleUrl: './fd-ui-week-picker.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiWeekPickerComponent {
    private readonly defaultLocale = inject(LOCALE_ID);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly trigger = viewChild.required<FdUiButtonComponent>('trigger');
    private readonly panel = viewChild<ElementRef<HTMLElement>>('panel');

    public readonly today = input<Date>();
    public readonly compact = input(false);
    protected readonly currentWeek = computed(() => fdUiStartOfLocalWeek(this.today() ?? this.localDay.today()));
    public readonly value = model<Date>(this.currentWeek());
    public readonly min = input<Date | null>(null);
    public readonly max = input<Date | null>();
    public readonly panelTitle = input('Choose a week');
    public readonly currentWeekLabel = input('Current week');
    public readonly returnToCurrentWeekLabel = input('Return to current week');
    public readonly previousWeekAriaLabel = input('Previous week');
    public readonly nextWeekAriaLabel = input('Next week');
    public readonly openCalendarAriaLabel = input('Choose a week');
    public readonly locale = input<string | null>(null);

    protected readonly isOpen = signal(false);
    protected readonly panelId = `fd-ui-week-picker-${nextId++}`;
    protected readonly rangeId = `${this.panelId}-range`;
    protected readonly displayMonth = signal<Date>(this.value());
    protected readonly effectiveMax = computed(() => {
        const max = this.max();
        return max === undefined ? this.currentWeek() : max;
    });
    protected readonly normalizedValue = computed(() => fdUiStartOfLocalWeek(this.value()));
    protected readonly range = computed(() =>
        fdUiWeekRange(this.normalizedValue(), this.effectiveLocale(), this.compact() ? 'compact' : 'full'),
    );
    protected readonly isCurrentWeek = computed(() => this.isSameDay(this.normalizedValue(), this.currentWeek()));
    protected readonly previousDisabled = computed(() =>
        this.isBeforeMinimum(fdUiAddLocalDays(this.normalizedValue(), PREVIOUS_WEEK_OFFSET)),
    );
    protected readonly nextDisabled = computed(() => this.isAfterMaximum(fdUiAddLocalDays(this.normalizedValue(), NEXT_WEEK_OFFSET)));
    protected readonly effectiveLocale = computed(() => this.locale() ?? this.defaultLocale);

    protected open(): void {
        this.displayMonth.set(this.normalizedValue());
        this.isOpen.set(true);
    }

    protected close(): void {
        if (!this.isOpen()) {
            return;
        }

        const restoreFocus = this.panel()?.nativeElement.contains(this.document.activeElement) === true;
        this.isOpen.set(false);
        if (restoreFocus) {
            this.trigger().focus();
        }
    }

    protected focusCalendar(): void {
        const activeAtAttach = this.document.activeElement;
        afterNextRender(
            () => {
                if (this.isOpen() && this.document.activeElement === activeAtAttach) {
                    const panel = this.panel()?.nativeElement;
                    (panel?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]:not(:disabled)') ?? panel)?.focus();
                }
            },
            { injector: this.injector },
        );
    }

    protected selectPreviousWeek(): void {
        this.selectWeek(fdUiAddLocalDays(this.normalizedValue(), PREVIOUS_WEEK_OFFSET));
    }

    protected selectNextWeek(): void {
        this.selectWeek(fdUiAddLocalDays(this.normalizedValue(), NEXT_WEEK_OFFSET));
    }

    protected selectCurrentWeek(): void {
        this.selectWeek(this.currentWeek());
        this.close();
    }

    protected onCalendarSelect(value: Date | null): void {
        if (value !== null) {
            this.selectWeek(value);
            this.close();
        }
    }

    protected onDisplayMonthChange(value: Date | null): void {
        if (value !== null) {
            this.displayMonth.set(value);
        }
    }

    protected onOverlayKeydown(event: KeyboardEvent): void {
        if (consumePickerEscape(event, this.isOpen())) {
            this.close();
        }
    }

    private selectWeek(date: Date): void {
        const normalized = fdUiStartOfLocalWeek(date);
        if (this.isBeforeMinimum(normalized) || this.isAfterMaximum(normalized)) {
            return;
        }

        this.value.set(normalized);
        this.displayMonth.set(normalized);
    }

    private isBeforeMinimum(date: Date): boolean {
        const minimum = this.min();
        return minimum !== null && date < fdUiStartOfLocalWeek(minimum);
    }

    private isAfterMaximum(date: Date): boolean {
        const maximum = this.effectiveMax();
        return maximum !== null && date > fdUiStartOfLocalWeek(maximum);
    }

    private isSameDay(left: Date, right: Date): boolean {
        return fdUiStartOfLocalDay(left).getTime() === fdUiStartOfLocalDay(right).getTime();
    }
}
