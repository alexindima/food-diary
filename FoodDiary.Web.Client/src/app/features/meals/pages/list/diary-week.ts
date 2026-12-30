import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCalendarComponent, FdUiCardComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { diaryWeekStart, shiftDay } from '../../lib/list/diary-calendar';

const DAYS_PER_WEEK = 7;
@Component({
    selector: 'fd-diary-week',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCalendarComponent, FdUiCardComponent],
    templateUrl: './diary-week.html',
    styleUrl: './diary-week.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiaryWeekComponent {
    public readonly selected = input.required<Date>();
    public readonly today = input.required<Date>();
    public readonly recorded = input.required<readonly string[]>();
    public readonly choose = output<Date>();
    protected readonly expanded = signal(false);
    private readonly language = injectCurrentLanguage();
    protected readonly locale = computed(() => resolveAppLocale(this.language()));
    protected readonly isToday = computed(() => formatDateInputValue(this.today()) === formatDateInputValue(this.selected()));
    protected readonly title = computed(() =>
        this.selected().toLocaleDateString(this.locale(), {
            ...(this.isToday() ? {} : { weekday: 'long' }),
            day: 'numeric',
            month: 'long',
            ...(this.selected().getFullYear() !== this.today().getFullYear() ? { year: 'numeric' } : {}),
        }),
    );
    protected readonly compactTitle = computed(() =>
        this.selected().toLocaleDateString(this.locale(), {
            day: 'numeric',
            month: 'short',
            ...(this.selected().getFullYear() !== this.today().getFullYear() ? { year: 'numeric' } : {}),
        }),
    );
    protected readonly days = computed(() => {
        const monday = diaryWeekStart(this.selected());
        const weekday = new Intl.DateTimeFormat(this.locale(), { weekday: 'short' });
        const full = new Intl.DateTimeFormat(this.locale(), { dateStyle: 'full' });
        return Array.from({ length: 7 }, (_, i) => {
            const day = shiftDay(monday, i);
            const key = formatDateInputValue(day);
            return {
                day,
                key,
                number: day.getDate(),
                weekday: weekday.format(day),
                label: full.format(day),
                hasMeals: this.recorded().includes(key),
                current: key === formatDateInputValue(this.selected()),
                today: key === formatDateInputValue(this.today()),
            };
        });
    });
    protected move(step: number): void {
        this.pick(shiftDay(this.selected(), step * DAYS_PER_WEEK));
    }
    protected pick(day: Date): void {
        this.expanded.set(false);
        this.choose.emit(day);
    }
}
