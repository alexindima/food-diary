import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, required, validate } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { finalize, firstValueFrom, tap } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { translatedMessage } from '../../../shared/i18n/translated-message';
import { compareDatesDesc } from '../../../shared/lib/local-date.utils';
import { measurementDateInputValue, measurementMonthRange, toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import { parseDecimalInput } from '../../../shared/lib/number.utils';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { type MeasurementSystem, MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import { type CalendarDate, calendarDate } from '../../../shared/models/semantics/date-value';
import type { DesiredWeightResponse, WeightGoalHistoryItem } from '../../../shared/models/user.data';
import type {
    CreateWeightEntryPayload,
    WeightEntry,
    WeightEntrySummaryFilters,
    WeightEntrySummaryPoint,
} from '../../../shared/models/weight-entry.data';
import { createHistorySummary, type HistorySummaryRequest } from '../../../shared/state/history-summary';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { WeightEntriesService } from '../api/weight-entries.service';
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG, WEIGHT_CALENDAR_FETCH_LIMIT, WEIGHT_INPUT_FRACTION_DIGITS } from './weight-history.constants';
import type { WeightHistoryCustomRange, WeightHistoryDateRange, WeightHistoryRange } from './weight-history.types';
import { buildBmiViewModel } from './weight-history-bmi.mapper';
import { buildWeightHistoryChartPeriod, buildWeightHistoryChartPoints } from './weight-history-chart.mapper';
import { injectWeightHistoryDay } from './weight-history-day';
import {
    buildDefaultWeightHistoryCustomRange,
    buildWeightHistoryFiltersForRange,
    calculateWeightHistoryRangeDates,
    formatWeightHistoryDateInput,
    isWeightHistoryRange,
} from './weight-history-range.utils';

type WeightEntryFormModel = {
    date: string;
    weight: string;
};

type DesiredWeightFormModel = {
    weight: string;
};

type WeightCustomRangeFormModel = {
    range: WeightHistoryCustomRange | null;
};

type PageRead = HistorySummaryRequest<WeightEntrySummaryFilters> & { pageVersion: number };

@Injectable()
export class WeightHistoryFacade {
    private readonly weightEntriesService = inject(WeightEntriesService);
    private readonly userService = inject(UserService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly translate = inject(TranslateService);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly todayDate = injectWeightHistoryDay(computed(() => this.userService.user()?.timeZoneId));

    public readonly userHeightCm = signal<number | null>(null);
    private readonly defaultRange: WeightHistoryRange = 'month';
    private readonly editingEntry = signal<WeightEntry | null>(null);
    private readonly initialized = signal(false);
    private lastLoadedRangeKey: string | null = null;
    private pageRequestVersion = 0;
    private readonly requestedPage = signal<PageRead | undefined>(undefined);
    private readonly summary = createHistorySummary<WeightEntrySummaryFilters, WeightEntrySummaryPoint>(
        filters => this.weightEntriesService.getSummary(filters),
        () => {
            this.pageLoadError.set(true);
        },
    );
    private currentMeasurementSystem: MeasurementSystem = this.measurements.system();

    private readonly viewedMonthEnd = signal<Date | null>(null);
    public readonly today = computed(() => formatWeightHistoryDateInput(this.todayDate()));
    private readonly periodEnd = computed(() => this.viewedMonthEnd() ?? this.todayDate());
    public readonly selectedRange = signal<WeightHistoryRange>(this.defaultRange);
    public readonly currentRange = computed<WeightHistoryDateRange>(() =>
        calculateWeightHistoryRangeDates(this.selectedRange(), this.customRangeModel().range, this.periodEnd()),
    );
    public readonly entries = signal<WeightEntry[]>([]);
    public readonly latestEntry = signal<WeightEntry | null>(null);
    public readonly isLoading = signal(false);
    private readonly loadedPage = signal(false);
    public readonly initialLoading = computed(() => !this.loadedPage() && this.isLoading());
    public readonly customRangeModel = signal<WeightCustomRangeFormModel>({ range: null });
    public readonly entriesDescending = computed(() => [...this.entries()].sort((a, b) => compareDatesDesc(a.date, b.date)));
    public readonly calendarMonth = computed(() => {
        const end = this.currentRange().end;
        const visible = end > this.todayDate() ? this.todayDate() : end;
        return formatWeightHistoryDateInput(new Date(visible.getFullYear(), visible.getMonth(), 1));
    });

    // The initial page includes the current month. Older months only need one bounded
    // cursor read when the recent entries no longer cover their first comparison.
    private readonly olderMonth = rxResource({
        params: () => {
            const month = this.calendarMonth();
            const entries = this.entriesDescending();
            const oldest = entries.at(-1);
            if (oldest === undefined || entries.length < WEIGHT_CALENDAR_FETCH_LIMIT || measurementDateInputValue(oldest.date) < month) {
                return undefined;
            }
            const end = measurementMonthRange(month)?.end;
            return end === undefined ? undefined : { dateTo: calendarDate(formatWeightHistoryDateInput(end)), entries };
        },
        stream: ({ params }) => this.weightEntriesService.getHistoryPage(params.dateTo, WEIGHT_CALENDAR_FETCH_LIMIT),
    });
    public readonly calendarLoading = this.olderMonth.isLoading;
    public readonly calendarError = computed(() => this.olderMonth.error() !== undefined);
    public readonly calendarEntries = computed(() => (this.olderMonth.hasValue() ? this.olderMonth.value() : this.entriesDescending()));
    public readonly isSaving = signal(false);
    private readonly entryErrorKey = signal<string | null>(null);
    public readonly entryError = translatedMessage(this.translate, this.entryErrorKey);
    private readonly deleteErrorKey = signal<string | null>(null);
    public readonly deleteError = translatedMessage(this.translate, this.deleteErrorKey);
    private readonly goalActionErrorKey = signal<string | null>(null);
    public readonly goalActionError = translatedMessage(this.translate, this.goalActionErrorKey);
    public readonly entrySaveVersion = signal(0);
    public readonly isEditing = signal(false);
    public readonly weightGoal = signal<DesiredWeightResponse>({ desiredWeightKg: null, startWeightKg: null, startedAtUtc: null });
    public readonly desiredWeightKg = computed(() => this.weightGoal().desiredWeightKg);
    public readonly weightGoalHistory = signal<WeightGoalHistoryItem[]>([]);
    public readonly hasCompletedWeightGoals = computed(() => this.weightGoalHistory().some(goal => goal.status !== 'Active'));
    public readonly lastCompletedWeightGoal = computed(() => this.weightGoalHistory().find(goal => goal.status !== 'Active') ?? null);
    public readonly isDesiredWeightSaving = signal(false);
    public readonly desiredWeightSaveVersion = signal(0);
    public readonly summaryPoints = this.summary.points;
    public readonly chartPeriod = computed(() => buildWeightHistoryChartPeriod(this.summary.appliedFilters()));
    public readonly isSummaryLoading = this.summary.loading;
    public readonly pageLoadError = signal(false);
    public readonly summaryLoadError = this.summary.failed;
    public readonly customRangeForm = form(this.customRangeModel);

    public readonly formModel = signal<WeightEntryFormModel>({
        date: this.today(),
        weight: '',
    });
    private readonly submitWeightEntryFormAsync = async (): Promise<void> => {
        await this.submitAsync();
    };
    public readonly form = form(
        this.formModel,
        path => {
            disabled(path.date, { when: () => this.isSaving() });
            disabled(path.weight, { when: () => this.isSaving() });
            required(path.date);
            required(path.weight);
            validate(path.weight, ({ value }) => {
                const parsed = this.parseDisplayedWeight(value());
                const weightKg = parsed === null ? null : this.measurements.canonicalWeight(parsed);
                return weightKg === null || weightKg < MIN_WEIGHT_KG
                    ? { kind: 'weightRange', message: 'Weight is out of range' }
                    : undefined;
            });
        },
        {
            submission: {
                action: this.submitWeightEntryFormAsync,
            },
        },
    );

    private goalDraftRevision?: string;
    public readonly desiredWeightModel = signal<DesiredWeightFormModel>({ weight: '' });
    public readonly desiredWeightForm = form(this.desiredWeightModel, path => {
        disabled(path.weight, { when: () => this.isDesiredWeightSaving() });
        validate(path.weight, ({ value }) =>
            this.parseDesiredWeight(value()) === undefined ? { kind: 'goalRange', message: 'Goal is out of range' } : undefined,
        );
    });

    public readonly chartPoints = computed(() =>
        buildWeightHistoryChartPoints(this.summaryPoints(), resolveTranslateLanguage(this.translate)),
    );

    public readonly latestWeight = computed<number | null>(() => this.latestEntry()?.weightKg ?? null);
    public readonly latestWeightDate = computed<string | null>(() => this.latestEntry()?.date ?? null);

    public readonly bmiViewModel = computed(() => buildBmiViewModel(this.userHeightCm(), this.latestWeight()));

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.isLoading.set(false);
        });
        rxResource({
            params: this.requestedPage,
            stream: ({ params }) => this.readPageSummary(params),
        });
        effect(() => {
            const system = this.measurements.system();
            if (system === this.currentMeasurementSystem) {
                return;
            }

            this.currentMeasurementSystem = system;
            this.syncDisplayForms();
        });

        effect(() => {
            if (!this.initialized()) {
                return;
            }

            const range = this.selectedRange();
            const customRange = this.customRangeModel().range;

            if (range !== 'custom') {
                this.loadEntries();
                return;
            }

            if (customRange?.start !== undefined && customRange.start !== null && customRange.end !== null) {
                this.loadEntries();
            }
        });
    }

    public fillEntryDraft(date: string, value: string): void {
        this.formModel.set({ date, weight: value });
        this.form().markAsDirty();
    }

    public clearEntryDraft(): void {
        this.form().reset({ date: this.formModel().date, weight: '' });
    }

    public clearEntryError(): void {
        this.entryErrorKey.set(null);
    }

    public clearGoalActionError(): void {
        this.goalActionErrorKey.set(null);
    }

    public initialize(): void {
        if (this.initialized()) {
            return;
        }

        this.loadPageSummary();
        this.initialized.set(true);
    }

    public submit(): void {
        void this.submitAsync();
    }

    private async submitAsync(): Promise<void> {
        if (this.isSaving()) {
            return;
        }
        if (this.form().invalid()) {
            this.form().markAsTouched();
            return;
        }

        const payload = this.buildPayload();
        if (payload === null) {
            return;
        }

        const original = this.editingEntry();
        const request$ =
            original !== null
                ? this.weightEntriesService.update(original.id, payload, original.revision)
                : this.weightEntriesService.create(payload);

        this.isSaving.set(true);
        this.entryErrorKey.set(null);
        try {
            await firstValueFrom(
                request$.pipe(
                    finalize(() => {
                        this.isSaving.set(false);
                    }),
                    takeUntilDestroyed(this.destroyRef),
                ),
            );
            this.entrySaveVersion.update(version => version + 1);
            this.invalidation.reportBodyMetricMutation();
            this.loadPageSummary();
            if (original !== null) {
                this.resetEditingState();
                return;
            }

            this.form.weight().value.set(this.formatDisplayWeight(payload.weightKg));
        } catch (error: unknown) {
            this.handleEntrySaveError(error);
        }
    }

    public startAdd(date = this.today()): void {
        this.resetEditingState();
        this.form().reset({ date, weight: this.formatDisplayWeight(this.latestWeight()) });
    }

    public startEdit(entry: WeightEntry): void {
        this.isEditing.set(true);
        this.editingEntry.set(entry);
        this.form().reset({
            date: measurementDateInputValue(entry.date),
            weight: this.formatDisplayWeight(entry.weightKg),
        });
    }

    public cancelEdit(): void {
        this.startAdd();
    }

    public deleteEntry(entry: WeightEntry): void {
        if (this.isSaving()) {
            return;
        }
        this.isSaving.set(true);
        this.deleteErrorKey.set(null);
        this.weightEntriesService
            .remove(entry.id, entry.revision)
            .pipe(
                finalize(() => {
                    this.isSaving.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.invalidation.reportBodyMetricMutation();
                    this.loadPageSummary();
                    if (this.editingEntry()?.id === entry.id) {
                        this.resetEditingState();
                    }
                },
                error: (error: unknown) => {
                    if (this.reloadChangedEntry(error)) {
                        this.deleteErrorKey.set('WEIGHT_HISTORY.ERROR_ENTRY_CHANGED');
                        return;
                    }
                    this.deleteErrorKey.set('WEIGHT_HISTORY.ERROR_DELETE_ENTRY');
                },
            });
    }

    public resetDesiredWeightDraft(): void {
        this.goalDraftRevision = this.weightGoal().revision;
        this.desiredWeightForm().reset({ weight: this.formatDisplayWeight(this.desiredWeightKg()) });
    }

    public saveDesiredWeight(): void {
        if (this.isDesiredWeightSaving()) {
            return;
        }

        const parsedValue = this.parseDesiredWeight(this.desiredWeightModel().weight);
        if (parsedValue === undefined) {
            return;
        }

        this.isDesiredWeightSaving.set(true);
        this.goalActionErrorKey.set(null);
        this.userService
            .updateWeightGoal(parsedValue, this.goalDraftRevision)
            .pipe(
                finalize(() => {
                    this.isDesiredWeightSaving.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: goal => {
                    this.invalidation.reportGoalMutation();
                    this.weightGoal.set(goal);
                    this.resetDesiredWeightDraft();
                    this.desiredWeightSaveVersion.update(version => version + 1);
                    this.loadPageSummary();
                },
                error: () => {
                    this.goalActionErrorKey.set('WEIGHT_HISTORY.ERROR_SAVE_GOAL');
                },
            });
    }

    public cancelWeightGoal(): void {
        if (this.isDesiredWeightSaving()) {
            return;
        }
        this.isDesiredWeightSaving.set(true);
        this.goalActionErrorKey.set(null);
        this.userService
            .updateWeightGoal(null, this.goalDraftRevision)
            .pipe(
                finalize(() => {
                    this.isDesiredWeightSaving.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: goal => {
                    this.invalidation.reportGoalMutation();
                    this.weightGoal.set(goal);
                    this.resetDesiredWeightDraft();
                    this.desiredWeightSaveVersion.update(version => version + 1);
                    this.loadPageSummary();
                },
                error: () => {
                    this.goalActionErrorKey.set('WEIGHT_HISTORY.ERROR_CANCEL_GOAL');
                },
            });
    }

    private parseDesiredWeight(value: string): number | null | undefined {
        const rawValue = value.trim();
        if (rawValue.length === 0) {
            return null;
        }

        const parsedValue = this.parseDisplayedWeight(rawValue);
        if (parsedValue === null) {
            return undefined;
        }

        const weightKg = this.measurements.canonicalWeight(parsedValue);
        return weightKg > 0 ? weightKg : undefined;
    }

    private parseDisplayedWeight(value: string): number | null {
        const parsed = parseDecimalInput(value);
        const maximum = this.measurements.displayWeight(MAX_WEIGHT_KG, WEIGHT_INPUT_FRACTION_DIGITS);
        return parsed !== null && parsed <= maximum ? parsed : null;
    }

    public showLatestMeasurement(): void {
        const date = this.latestWeightDate();
        const range = date === null ? null : measurementMonthRange(date);
        if (range !== null) {
            this.selectMonth(range.start);
        }
    }

    private selectMonth(month: Date): void {
        this.anchorMonth(month);
        this.selectedRange.set('month');
        this.customRangeModel.set({ range: null });
    }

    public shiftMonth(offset: number): void {
        const month = measurementMonthRange(this.calendarMonth());
        if (month === null || (offset !== -1 && offset !== 1)) {
            return;
        }
        const next = new Date(month.start.getFullYear(), month.start.getMonth() + offset, 1);
        const today = this.todayDate();
        if (next > today) {
            return;
        }
        this.selectMonth(next);
    }

    public retryCalendarLoad(): void {
        this.olderMonth.reload();
    }

    public changeRange(value: string): void {
        if (!isWeightHistoryRange(value) || value === this.selectedRange()) {
            return;
        }

        this.selectedRange.set(value);

        if (value === 'custom') {
            const current = this.customRangeModel().range;
            if (current === null || current.start === null || current.end === null) {
                this.customRangeModel.set({ range: buildDefaultWeightHistoryCustomRange(this.periodEnd()) });
            }
            return;
        }

        const custom = this.customRangeModel().range;
        if (custom !== null && custom.end !== null) {
            this.anchorMonth(custom.end);
        }
        this.customRangeModel.set({ range: null });
    }

    private anchorMonth(date: Date): void {
        const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
        this.viewedMonthEnd.set(formatWeightHistoryDateInput(end) >= this.today() ? null : end);
    }

    public retryPageLoad(): void {
        if (this.isLoading()) {
            return;
        }
        this.loadPageSummary();
    }

    public retrySummaryLoad(): void {
        if (!this.isSummaryLoading()) {
            this.loadEntries(true);
        }
    }

    private loadEntries(force = false): void {
        const { summaryParams, rangeKey } = buildWeightHistoryFiltersForRange(
            this.selectedRange(),
            this.customRangeModel().range,
            this.periodEnd(),
        );

        if (!force && rangeKey === this.lastLoadedRangeKey) {
            return;
        }

        this.lastLoadedRangeKey = rangeKey;
        this.summary.load(summaryParams, false);
    }

    private loadPageSummary(): void {
        const { summaryParams, rangeKey } = buildWeightHistoryFiltersForRange(
            this.selectedRange(),
            this.customRangeModel().range,
            this.periodEnd(),
        );
        this.lastLoadedRangeKey = rangeKey;
        const pageRequestVersion = ++this.pageRequestVersion;
        this.pageLoadError.set(false);
        this.isLoading.set(true);
        this.requestedPage.set({
            ...this.summary.beginPage(summaryParams, false),
            pageVersion: pageRequestVersion,
        });
    }

    private readPageSummary(request: PageRead): ReturnType<WeightEntriesService['getPageSummary']> {
        const { filters, pageVersion: pageRequestVersion } = request;
        return this.weightEntriesService.getPageSummary({ ...filters, entriesLimit: WEIGHT_CALENDAR_FETCH_LIMIT }).pipe(
            tap({
                next: page => {
                    if (pageRequestVersion !== this.pageRequestVersion) {
                        return;
                    }
                    const latestEntry = page.latest;
                    this.entries.set(page.entries);
                    this.loadedPage.set(true);
                    this.latestEntry.set(latestEntry);
                    this.summary.accept(request, page.summary);
                    this.userHeightCm.set(page.heightCm);
                    this.weightGoal.set(page.goal);
                    this.weightGoalHistory.set(page.goalHistory);
                    if (!this.desiredWeightForm().dirty()) {
                        this.goalDraftRevision = page.goal.revision;
                        this.desiredWeightModel.set({ weight: this.formatDisplayWeight(page.goal.desiredWeightKg) });
                    }
                    if (!this.isEditing() && !this.form().dirty()) {
                        this.form.weight().value.set(this.formatDisplayWeight(latestEntry?.weightKg ?? null));
                    }
                },
                error: () => {
                    if (pageRequestVersion === this.pageRequestVersion) {
                        this.pageLoadError.set(true);
                    }
                },
            }),
            finalize(() => {
                if (pageRequestVersion !== this.pageRequestVersion) {
                    return;
                }
                this.isLoading.set(false);
                this.summary.finish(request.summaryVersion);
            }),
        );
    }

    public getEntryHistoryPage(dateTo?: CalendarDate): ReturnType<WeightEntriesService['getHistoryPage']> {
        return this.weightEntriesService.getHistoryPage(dateTo);
    }

    public getGoalHistoryPage(cursor?: string): ReturnType<UserService['getWeightGoalHistoryPage']> {
        return this.userService.getWeightGoalHistoryPage(cursor);
    }

    private buildPayload(): CreateWeightEntryPayload | null {
        const { date: rawDate, weight: rawWeight } = this.formModel();
        const date = toMeasurementDateIso(rawDate);
        const parsedValue = this.parseDisplayedWeight(rawWeight);
        if (date === null || parsedValue === null) {
            return null;
        }
        const original = this.editingEntry();
        const weightKg =
            original !== null && parsedValue === Number(this.formatDisplayWeight(original.weightKg))
                ? original.weightKg
                : this.measurements.canonicalWeight(parsedValue);

        return {
            date,
            weightKg,
        };
    }

    private resetEditingState(): void {
        this.isEditing.set(false);
        this.editingEntry.set(null);
        this.form.date().value.set(this.today());
    }

    private syncDisplayForms(): void {
        const editingEntry = this.editingEntry();
        const entryWeightKg = editingEntry?.weightKg ?? this.latestWeight();
        this.form.weight().value.set(this.formatDisplayWeight(entryWeightKg));
        this.desiredWeightModel.set({ weight: this.formatDisplayWeight(this.desiredWeightKg()) });
    }

    private formatDisplayWeight(weightKg: number | null): string {
        if (weightKg === null) {
            return '';
        }
        return this.measurements.system() === 'metric'
            ? weightKg.toString()
            : this.measurements.displayWeight(weightKg, WEIGHT_INPUT_FRACTION_DIGITS).toString();
    }

    private reloadChangedEntry(error: unknown): boolean {
        if (getStringProperty(getRecordProperty(error, 'error'), 'error') !== 'WeightEntry.Changed') {
            return false;
        }
        this.loadPageSummary();
        return true;
    }

    private handleEntrySaveError(error: unknown): void {
        if (this.reloadChangedEntry(error)) {
            this.entryErrorKey.set('WEIGHT_HISTORY.ERROR_ENTRY_CHANGED');
            return;
        }
        const responseBody = getRecordProperty(error, 'error');
        const errorCode = getStringProperty(responseBody, 'error');
        const errorKey =
            errorCode === 'WeightEntry.AlreadyExists' ? 'WEIGHT_HISTORY.ERROR_DUPLICATE_DATE' : 'WEIGHT_HISTORY.ERROR_SAVE_ENTRY';
        this.entryErrorKey.set(errorKey);
    }
}
