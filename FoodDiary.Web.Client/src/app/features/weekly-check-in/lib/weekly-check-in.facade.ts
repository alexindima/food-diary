import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom, map } from 'rxjs';

import { MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { WeeklyCheckInService } from '../api/weekly-check-in.service';
import { WeeklyGoalService } from '../api/weekly-goal.service';
import type { WeeklyCheckInData } from '../models/weekly-check-in.data';
import type { UpsertWeeklyGoalPayload, WeeklyGoal } from '../models/weekly-goal.data';
import { buildWeeklyCheckInSuggestionRows, buildWeeklyCheckInTrendCards } from './weekly-check-in.mapper';
import { buildWeeklyReview } from './weekly-review.mapper';

const DAYS_PER_WEEK = 7;
const MONDAY_OFFSET = 6;

type LoadedWeekData = { weekStart: CalendarDate; data: WeeklyCheckInData };

@Injectable()
export class WeeklyCheckInFacade {
    private readonly measurements = inject(MeasurementSystemService);
    private readonly service = inject(WeeklyCheckInService);
    private readonly goalService = inject(WeeklyGoalService);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly lastLoadedData = signal<LoadedWeekData | null>(null);
    private readonly currentWeekStart = computed(() => startOfLocalWeek(this.localDay.today()));
    public readonly selectedWeek = signal(this.currentWeekStart());
    private readonly dataResource = rxResource({
        params: () => formatLocalDate(this.selectedWeek()),
        stream: ({ params }) => this.service.getData(params).pipe(map(data => ({ weekStart: params, data }))),
    });
    public readonly goalWeekStart = computed(() => addLocalDays(this.selectedWeek(), DAYS_PER_WEEK));
    public readonly isSelectedWeekPast = computed(() => this.selectedWeek().getTime() < this.currentWeekStart().getTime());
    public readonly isGoalPeriodClosed = computed(() => this.goalWeekStart().getTime() < this.currentWeekStart().getTime());
    public readonly goalWeekStartIso = computed(() => formatLocalDate(this.goalWeekStart()));
    public readonly selectedWeekStartIso = computed(() => formatLocalDate(this.selectedWeek()));
    private readonly goalResource = rxResource({
        params: this.goalWeekStartIso,
        stream: ({ params }) => this.goalService.getGoal(params),
    });
    private readonly selectedWeekGoalResource = rxResource({
        params: this.selectedWeekStartIso,
        stream: ({ params }) => this.goalService.getGoal(params),
    });

    public readonly data = computed(() => {
        const loaded = this.dataResource.hasValue() ? this.dataResource.value() : this.lastLoadedData();
        return loaded?.weekStart === formatLocalDate(this.selectedWeek()) ? loaded.data : null;
    });
    public readonly hasDataError = computed(() => this.dataResource.error() !== undefined);
    public readonly isLoading = computed(() => this.dataResource.isLoading() && this.data() === null);
    public readonly isRefreshing = computed(() => this.dataResource.isLoading() && this.data() !== null);

    public readonly thisWeek = computed(() => this.data()?.thisWeek);
    public readonly trends = computed(() => this.data()?.trends);
    public readonly suggestions = computed(() => this.data()?.suggestions ?? []);
    public readonly suggestionRows = computed(() => buildWeeklyCheckInSuggestionRows(this.suggestions()));
    public readonly trendCards = computed(() => buildWeeklyCheckInTrendCards(this.trends(), this.measurements.system()));
    public readonly review = computed(() => buildWeeklyReview(this.thisWeek(), this.trends(), this.suggestions()));
    public readonly weeklyGoal = computed(() => (this.goalResource.hasValue() ? this.goalResource.value() : null));
    public readonly selectedWeekGoal = computed(() =>
        this.selectedWeekGoalResource.hasValue() ? this.selectedWeekGoalResource.value() : null,
    );
    public readonly isGoalLoading = computed(() => this.goalResource.isLoading());
    public readonly isSelectedWeekGoalLoading = computed(() => this.selectedWeekGoalResource.isLoading());
    public readonly hasGoalError = computed(() => this.goalResource.error() !== undefined);
    public readonly hasSelectedWeekGoalError = computed(() => this.selectedWeekGoalResource.error() !== undefined);

    public constructor() {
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
        const goal = await firstValueFrom(this.goalService.upsertGoal(payload));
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
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return calendarDate(`${year}-${month}-${day}`);
}

function startOfLocalWeek(date: Date): Date {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const daysSinceMonday = (result.getDay() + MONDAY_OFFSET) % DAYS_PER_WEEK;
    result.setDate(result.getDate() - daysSinceMonday);
    return result;
}

function addLocalDays(date: Date, days: number): Date {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    result.setDate(result.getDate() + days);
    return result;
}
