import { ChangeDetectionStrategy, Component, computed, input, output, type Signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MINUTES_PER_HOUR } from '../../../../shared/lib/time.constants';
import type { FastingSession, FastingWeekDay } from '../../../../shared/models/fasting.data';
import type { getFastingDurationDisplay } from '../../lib/fasting-session-state';
import { fastingDayKey } from '../../lib/fasting-time';

export type RhythmDay = {
    dayKey: string;
    durationLabel: string;
    progress: number;
    completed: boolean;
    count: number;
    reached: number;
    marked: number;
    durationHours: number;
};

type RecentSessionRow = {
    session: FastingSession;
    dateLabel: string;
    icon: string;
    time: string;
    duration: Signal<ReturnType<typeof getFastingDurationDisplay>>;
    typeLabelKey: string;
    protocolLabel: string;
    statusKey: string;
};

const WEEK_DAYS = 7;
const COMPLETE = 100;
@Component({
    selector: 'fd-fasting-redesign-history',
    imports: [FdUiCardSurfaceDirective, TranslatePipe, LocalizedNumberPipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './fasting-redesign-history.html',
    styleUrl: './fasting-redesign-history.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingRedesignHistoryComponent {
    public readonly week = input<FastingWeekDay[]>();
    public readonly history = input<readonly FastingSession[]>([]);
    private readonly foodDays = computed(() => {
        const dates = new Set<string>();
        for (const row of this.history()) {
            if (
                (row.occurrenceKind === 'EatDay' || row.occurrenceKind === 'EatingWindow') &&
                (row.status === 'Completed' || row.status === 'Interrupted')
            ) {
                dates.add(fastingDayKey(new Date(row.startedAtUtc), this.timeZone()));
            }
        }
        return dates;
    });
    public readonly session = input<FastingSession | null>(null);
    public readonly timeZone = input<string>();
    public readonly today = input.required<Date>();
    public readonly currentLocale = input.required<string>();
    public readonly rhythmDays = input.required<readonly RhythmDay[]>();
    public readonly recentRows = input.required<readonly RecentSessionRow[]>();
    public readonly historyRequested = output();
    public readonly sessionDetailsRequested = output<FastingSession>();
    protected readonly days = computed(() => {
        const today = this.today();
        const dayOffset = (today.getDay() + WEEK_DAYS - 1) % WEEK_DAYS;
        const active = this.session();
        const start = active?.endedAtUtc === null ? fastingDayKey(new Date(active.startedAtUtc), this.timeZone()) : null;
        const activeFood = active?.occurrenceKind === 'EatDay' || active?.occurrenceKind === 'EatingWindow';
        return this.rhythmDays().map((item, index) => {
            const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dayOffset + index);
            const key = fastingDayKey(date);
            const summary = this.week()?.find(d => d.date === key);
            const { count, reached, hours, marked, progress } = daySummary(item, summary);
            const live = start === key;
            const food = live ? activeFood : this.foodDays().has(key);

            return {
                date,
                dayNumber: date.getDate(),
                dayKey: item.dayKey,
                active: live,
                food,
                icon: dayIcon(food, live, count === reached),
                markedDay: count > 0 || live || food,
                today: dayOffset === index,
                count,
                reached,
                marked,
                progress,
                complete: count > 0 && count === reached,
                unit: hours < 1 ? 'FASTING.MINUTES' : 'FASTING.HOURS',
                duration: hours < 1 ? Math.round(hours * MINUTES_PER_HOUR) : hours,
            };
        });
    });
    protected readonly totals = computed(() =>
        this.days().reduce(
            (acc, day) => ({ count: acc.count + day.count, marked: acc.marked + day.marked, reached: acc.reached + day.reached }),
            { count: 0, marked: 0, reached: 0 },
        ),
    );
    protected readonly hasMarkedDays = computed(() => this.days().some(day => day.markedDay));
    protected readonly emptyWeekKey = computed(() =>
        this.days().some(day => day.active && !day.food) ? 'FASTING.REDESIGN.WEEK_PENDING' : 'FASTING.REDESIGN.WEEK_EMPTY',
    );
    protected readonly range = computed(() => {
        const first = this.days().at(0)?.date;
        const last = this.days().at(-1)?.date;
        if (first === undefined || last === undefined) {
            return '';
        }
        return new Intl.DateTimeFormat(this.currentLocale(), { day: 'numeric', month: 'short' }).formatRange(first, last);
    });
}

function dayIcon(food: boolean, live: boolean, completed: boolean): string {
    if (food) {
        return 'restaurant';
    }
    return live ? 'timer' : completed ? 'check' : 'schedule';
}

function daySummary(
    item: RhythmDay,
    summary: FastingWeekDay | undefined,
): { count: number; reached: number; hours: number; marked: number; progress: number } {
    if (summary === undefined) {
        return { ...item, hours: item.durationHours };
    }
    const { sessionCount: count, completedCount: reached, withCheckInCount: marked, durationHours: hours } = summary;
    return { count, reached, marked, hours, progress: count > 0 ? (COMPLETE * reached) / count : 0 };
}
