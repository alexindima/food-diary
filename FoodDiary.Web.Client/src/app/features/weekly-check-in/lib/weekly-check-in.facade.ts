import { afterNextRender, computed, DestroyRef, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, fromEvent, map } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { injectProfileCalendarDay, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { WeeklyCheckInService } from '../api/weekly-check-in.service';
import { WeeklyGoalService } from '../api/weekly-goal.service';
import type { WeeklyCheckInData } from '../models/weekly-check-in.data';
import type { UpsertWeeklyGoalPayload, WeeklyGoal } from '../models/weekly-goal.data';
import { buildWeeklyCheckInSuggestionRows, buildWeeklyCheckInTrendCards } from './weekly-check-in.mapper';
import { addLocalDays, DAYS_PER_WEEK } from './weekly-dates';
import { buildWeeklyReview } from './weekly-review.mapper';

const MONDAY_OFFSET = 6;

type LoadedWeekData = { zone: string; weekStart: CalendarDate; data: WeeklyCheckInData };

@Injectable()
export class WeeklyCheckInFacade {
    private readonly measurements = inject(MeasurementSystemService);
    private readonly service = inject(WeeklyCheckInService);
    private readonly goalService = inject(WeeklyGoalService);
    private readonly profile = inject(UserService).user;
    private readonly profileZone = computed(() => this.profile()?.timeZoneId);
    public readonly today = injectProfileCalendarDay(this.profileZone);
    public readonly zone = computed(
        () => profileDayFormatter(this.profileZone())?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    private readonly lastLoadedData = signal<LoadedWeekData | null>(null);
    public readonly currentWeekStart = computed(() => startOfLocalWeek(this.today()), { equal: (a, b) => a.getTime() === b.getTime() });
    public readonly selectedWeek = signal(this.currentWeekStart(), { equal: (a, b) => a.getTime() === b.getTime() });
    private readonly dataResource = rxResource({
        params: () => ({ weekStart: formatLocalDate(this.selectedWeek()), zone: this.zone() }),
        stream: ({ params }) => this.service.getData(params.weekStart, params.zone).pipe(map(data => ({ ...params, data }))),
    });
    public readonly goalWeekStart = computed(() => addLocalDays(this.selectedWeek(), DAYS_PER_WEEK));
    public readonly isSelectedWeekPast = computed(() => this.selectedWeek().getTime() < this.currentWeekStart().getTime());
    public readonly isGoalPeriodClosed = computed(() => this.goalWeekStart().getTime() < this.currentWeekStart().getTime());
    public readonly goalWeekStartIso = computed(() => formatLocalDate(this.goalWeekStart()));
    public readonly selectedWeekStartIso = computed(() => formatLocalDate(this.selectedWeek()));
    private readonly goalResource = rxResource({
        params: () => ({ weekStart: this.goalWeekStartIso(), zone: this.zone() }),
        stream: ({ params }) => this.goalService.getGoal(params.weekStart, params.zone),
    });
    private readonly selectedWeekGoalResource = rxResource({
        params: () => ({ weekStart: this.selectedWeekStartIso(), zone: this.zone() }),
        stream: ({ params }) => this.goalService.getGoal(params.weekStart, params.zone),
    });

    public readonly data = computed(() => {
        const loaded = this.dataResource.hasValue() ? this.dataResource.value() : this.lastLoadedData();
        return loaded?.zone === this.zone() && loaded.weekStart === formatLocalDate(this.selectedWeek()) ? loaded.data : null;
    });
    public readonly hasDataError = computed(() => this.dataResource.error() !== undefined);
    public readonly isLoading = computed(() => this.dataResource.isLoading() && this.data() === null);
    public readonly isRefreshing = computed(() => this.dataResource.isLoading() && this.data() !== null);

    public readonly thisWeek = computed(() => this.data()?.thisWeek);
    public readonly lastWeek = computed(() => this.data()?.lastWeek);
    public readonly trends = computed(() => this.data()?.trends);
    public readonly suggestions = computed(() => this.data()?.suggestions ?? []);
    public readonly suggestionRows = computed(() => buildWeeklyCheckInSuggestionRows(this.suggestions()));
    public readonly trendCards = computed(() => buildWeeklyCheckInTrendCards(this.trends(), this.measurements.system()));
    public readonly review = computed(() => buildWeeklyReview(this.thisWeek(), this.trends(), this.suggestions()));
    public readonly weeklyGoal = computed(() => (this.goalResource.hasValue() ? this.goalResource.value() : null));
    public readonly selectedWeekGoal = computed(() =>
        this.selectedWeekGoalResource.hasValue() ? this.selectedWeekGoalResource.value() : null,
    );
    public readonly isGoalLoading = this.goalResource.isLoading;
    public readonly isSelectedWeekGoalLoading = this.selectedWeekGoalResource.isLoading;
    public readonly hasGoalError = computed(() => this.goalResource.error() !== undefined);
    public readonly hasSelectedWeekGoalError = computed(() => this.selectedWeekGoalResource.error() !== undefined);

    public constructor() {
        const browserDocument = inject(DOCUMENT);
        const destroyRef = inject(DestroyRef);
        afterNextRender(() => {
            fromEvent(browserDocument, 'visibilitychange')
                .pipe(takeUntilDestroyed(destroyRef))
                .subscribe(() => {
                    if (!browserDocument.hidden) {
                        this.initialize();
                    }
                });
        });
        effect(() => {
            if (this.dataResource.hasValue()) {
                this.lastLoadedData.set(this.dataResource.value());
            }
        });
    }

    public initialize(): void {
        this.dataResource.reload();
        this.goalResource.reload();
        this.selectedWeekGoalResource.reload();
    }

    public async saveGoalAsync(payload: UpsertWeeklyGoalPayload): Promise<WeeklyGoal | null> {
        const goal = await firstValueFrom(this.goalService.upsertGoal(payload, this.zone()));
        if (goal.weekStart === this.selectedWeekStartIso()) {
            this.selectedWeekGoalResource.set(goal);
        } else if (goal.weekStart === this.goalWeekStartIso()) {
            this.goalResource.set(goal);
        }
        return goal;
    }

    public retryData(): void {
        this.dataResource.reload();
    }

    public retryNextWeekGoal(): void {
        this.goalResource.reload();
    }

    public retrySelectedWeekGoal(): void {
        this.selectedWeekGoalResource.reload();
    }
}

function formatLocalDate(date: Date): CalendarDate {
    return calendarDate(formatDateInputValue(date));
}

function startOfLocalWeek(date: Date): Date {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const daysSinceMonday = (result.getDay() + MONDAY_OFFSET) % DAYS_PER_WEEK;
    result.setDate(result.getDate() - daysSinceMonday);
    return result;
}
