import { computed, DestroyRef, effect, inject, Injectable, type ResourceLoaderParams, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, required, validate } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { finalize, firstValueFrom, tap } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { compareDatesDesc } from '../../../shared/lib/local-date.utils';
import { measurementDateInputValue, toMeasurementDateIso } from '../../../shared/lib/measurement-date.utils';
import { parseDecimalInput } from '../../../shared/lib/number.utils';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import { RECENT_MEASUREMENT_FETCH_LIMIT } from '../../../shared/measurements/measurement-history.constants';
import { type MeasurementSystem, MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { DesiredWeightResponse, WeightGoalHistoryItem } from '../../../shared/models/user.data';
import type {
    CreateWeightEntryPayload,
    WeightEntry,
    WeightEntrySummaryFilters,
    WeightEntrySummaryPoint,
} from '../../../shared/models/weight-entry.data';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { acceptCurrentResourceResult } from '../../../shared/state/resource-result';
import { WeightEntriesService } from '../api/weight-entries.service';
import { MAX_WEIGHT_KG, MIN_WEIGHT_KG, WEIGHT_INPUT_FRACTION_DIGITS } from './weight-history.constants';
import type { WeightHistoryCustomRange, WeightHistoryDateRange, WeightHistoryRange } from './weight-history.types';
import { buildBmiViewModel } from './weight-history-bmi.mapper';
import { buildWeightHistoryChartPoints } from './weight-history-chart.mapper';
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

type SummaryRead = {
    filters: WeightEntrySummaryFilters;
    summaryVersion: number;
    rollingMonthVersion: number | null;
};

type PageRead = SummaryRead & { pageVersion: number };
type RollingMonthRead = { filters: WeightEntrySummaryFilters; version: number };

@Injectable()
export class WeightHistoryFacade {
    private readonly weightEntriesService = inject(WeightEntriesService);
    private readonly userService = inject(UserService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly translate = inject(TranslateService);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly userHeightCm = signal<number | null>(null);
    private readonly defaultRange: WeightHistoryRange = 'month';
    private readonly editingEntry = signal<WeightEntry | null>(null);
    private readonly editingEntryId = signal<string | null>(null);
    private readonly initialized = signal(false);
    private lastLoadedRangeKey: string | null = null;
    private pageRequestVersion = 0;
    private summaryRequestVersion = 0;
    private rollingMonthRequestVersion = 0;
    private appliedRollingMonthVersion = 0;
    private readonly requestedPage = signal<PageRead | undefined>(undefined);
    private readonly requestedSummary = signal<SummaryRead | undefined>(undefined);
    private readonly selectedSummary = rxResource({
        params: this.requestedSummary,
        stream: resource => this.readSummary(resource),
    });
    private readonly requestedRollingMonth = signal<RollingMonthRead | undefined>(undefined);
    private readonly rollingMonthSummary = rxResource({
        params: this.requestedRollingMonth,
        stream: ({ params, abortSignal }) =>
            this.weightEntriesService.getSummary(params.filters).pipe(
                tap({
                    next: acceptCurrentResourceResult({ params, abortSignal }, this.requestedRollingMonth, points => {
                        this.applyRollingMonth(params.version, points);
                    }),
                    error: acceptCurrentResourceResult({ params, abortSignal }, this.requestedRollingMonth, () => {
                        this.pageLoadError.set(true);
                    }),
                }),
            ),
    });
    private currentMeasurementSystem: MeasurementSystem = this.measurements.system();

    public readonly selectedRange = signal<WeightHistoryRange>(this.defaultRange);
    public readonly currentRange = computed<WeightHistoryDateRange>(() =>
        calculateWeightHistoryRangeDates(this.selectedRange(), this.customRangeModel().range),
    );
    public readonly entries = signal<WeightEntry[]>([]);
    public readonly latestEntry = signal<WeightEntry | null>(null);
    public readonly isLoading = signal(false);
    public readonly isSaving = signal(false);
    public readonly entryError = signal<string | null>(null);
    public readonly deleteError = signal<string | null>(null);
    public readonly goalActionError = signal<string | null>(null);
    public readonly entrySaveVersion = signal(0);
    public readonly isEditing = signal(false);
    public readonly weightGoal = signal<DesiredWeightResponse>({ desiredWeightKg: null, startWeightKg: null, startedAtUtc: null });
    public readonly desiredWeightKg = computed(() => this.weightGoal().desiredWeightKg);
    public readonly weightGoalHistory = signal<WeightGoalHistoryItem[]>([]);
    public readonly hasCompletedWeightGoals = computed(() => this.weightGoalHistory().some(goal => goal.status !== 'Active'));
    public readonly lastCompletedWeightGoal = computed(() => this.weightGoalHistory().find(goal => goal.status !== 'Active') ?? null);
    public readonly isDesiredWeightSaving = signal(false);
    public readonly desiredWeightSaveVersion = signal(0);
    public readonly summaryPoints = signal<WeightEntrySummaryPoint[]>([]);
    public readonly rollingMonthSummaryPoints = signal<WeightEntrySummaryPoint[]>([]);
    public readonly isSummaryLoading = signal(false);
    public readonly pageLoadError = signal(false);
    public readonly summaryLoadError = signal(false);
    public readonly customRangeModel = signal<WeightCustomRangeFormModel>({ range: null });
    public readonly customRangeForm = form(this.customRangeModel);

    public readonly formModel = signal<WeightEntryFormModel>({
        date: formatWeightHistoryDateInput(new Date()),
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

    public readonly desiredWeightModel = signal<DesiredWeightFormModel>({ weight: '' });
    public readonly desiredWeightForm = form(this.desiredWeightModel, path => {
        disabled(path.weight, { when: () => this.isDesiredWeightSaving() });
        validate(path.weight, ({ value }) =>
            this.parseDesiredWeight(value()) === undefined ? { kind: 'goalRange', message: 'Goal is out of range' } : undefined,
        );
    });

    public readonly entriesDescending = computed(() => [...this.entries()].sort((a, b) => compareDatesDesc(a.date, b.date)));

    public readonly chartPoints = computed(() =>
        buildWeightHistoryChartPoints(this.summaryPoints(), resolveTranslateLanguage(this.translate)),
    );

    public readonly latestWeight = computed<number | null>(() => this.latestEntry()?.weightKg ?? null);
    public readonly latestWeightDate = computed<string | null>(() => this.latestEntry()?.date ?? null);

    public readonly bmiViewModel = computed(() => buildBmiViewModel(this.userHeightCm(), this.latestWeight()));

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.isLoading.set(false);
            this.isSummaryLoading.set(false);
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

        const editingId = this.editingEntryId();
        const request$ =
            editingId !== null
                ? this.weightEntriesService.update(entityId<'weight-entry'>(editingId), payload)
                : this.weightEntriesService.create(payload);

        this.isSaving.set(true);
        this.entryError.set(null);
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
            this.loadRollingMonthSummaryIfNeeded();
            if (editingId !== null) {
                this.resetEditingState();
                return;
            }

            this.form.weight().value.set(this.formatDisplayWeight(payload.weightKg));
        } catch (error: unknown) {
            this.handleEntrySaveError(error);
        }
    }

    public startEdit(entry: WeightEntry): void {
        this.isEditing.set(true);
        this.editingEntryId.set(entry.id);
        this.editingEntry.set(entry);
        this.formModel.set({
            date: measurementDateInputValue(entry.date),
            weight: this.formatDisplayWeight(entry.weightKg),
        });
    }

    public cancelEdit(): void {
        this.resetEditingState();
        this.formModel.set({
            date: formatWeightHistoryDateInput(new Date()),
            weight: this.formatDisplayWeight(this.latestWeight()),
        });
    }

    public deleteEntry(entry: WeightEntry): void {
        if (this.isSaving()) {
            return;
        }
        this.isSaving.set(true);
        this.deleteError.set(null);
        this.weightEntriesService
            .remove(entry.id)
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
                    this.loadRollingMonthSummaryIfNeeded();
                    if (this.editingEntryId() === entry.id) {
                        this.resetEditingState();
                    }
                },
                error: () => {
                    this.deleteError.set(this.translate.instant('WEIGHT_HISTORY.ERROR_DELETE_ENTRY'));
                },
            });
    }

    public resetDesiredWeightDraft(): void {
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
        this.goalActionError.set(null);
        this.userService
            .updateWeightGoal(parsedValue)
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
                    this.goalActionError.set(this.translate.instant('WEIGHT_HISTORY.ERROR_SAVE_GOAL'));
                },
            });
    }

    public cancelWeightGoal(): void {
        if (this.isDesiredWeightSaving()) {
            return;
        }
        this.isDesiredWeightSaving.set(true);
        this.goalActionError.set(null);
        this.userService
            .updateWeightGoal(null)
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
                    this.goalActionError.set(this.translate.instant('WEIGHT_HISTORY.ERROR_CANCEL_GOAL'));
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

    public changeRange(value: string): void {
        if (!isWeightHistoryRange(value) || value === this.selectedRange()) {
            return;
        }

        this.selectedRange.set(value);

        if (value === 'custom') {
            const current = this.customRangeModel().range;
            if (current?.start === undefined || current.start === null || current.end === null) {
                this.customRangeModel.set({ range: buildDefaultWeightHistoryCustomRange() });
            }
            return;
        }

        this.customRangeModel.set({ range: null });
    }

    public retryPageLoad(): void {
        if (this.isLoading()) {
            return;
        }
        this.loadPageSummary();
        this.loadRollingMonthSummaryIfNeeded();
    }

    public retrySummaryLoad(): void {
        if (!this.isSummaryLoading()) {
            this.loadEntries(true);
        }
    }

    private loadEntries(force = false): void {
        const { summaryParams, rangeKey } = buildWeightHistoryFiltersForRange(this.selectedRange(), this.customRangeModel().range);

        if (!force && rangeKey === this.lastLoadedRangeKey) {
            return;
        }

        this.lastLoadedRangeKey = rangeKey;
        this.loadSummary(summaryParams, this.selectedRange() === 'month');
    }

    private loadPageSummary(): void {
        const { summaryParams, rangeKey } = buildWeightHistoryFiltersForRange(this.selectedRange(), this.customRangeModel().range);
        this.lastLoadedRangeKey = rangeKey;
        const pageRequestVersion = ++this.pageRequestVersion;
        const summaryRequestVersion = ++this.summaryRequestVersion;
        const rollingMonthVersion = this.selectedRange() === 'month' ? this.beginRollingMonthRead() : null;
        this.requestedSummary.set(undefined);
        this.selectedSummary.set(undefined);
        this.pageLoadError.set(false);
        this.summaryLoadError.set(false);
        this.isLoading.set(true);
        this.isSummaryLoading.set(true);
        this.requestedPage.set({
            filters: summaryParams,
            pageVersion: pageRequestVersion,
            summaryVersion: summaryRequestVersion,
            rollingMonthVersion,
        });
    }

    private readPageSummary({
        filters,
        pageVersion: pageRequestVersion,
        summaryVersion: summaryRequestVersion,
        rollingMonthVersion,
    }: PageRead): ReturnType<WeightEntriesService['getPageSummary']> {
        return this.weightEntriesService.getPageSummary({ ...filters, entriesLimit: RECENT_MEASUREMENT_FETCH_LIMIT }).pipe(
            tap({
                next: page => {
                    if (pageRequestVersion !== this.pageRequestVersion) {
                        return;
                    }
                    const latestEntry = page.entries.at(0) ?? null;
                    this.entries.set(page.entries);
                    this.latestEntry.set(latestEntry);
                    if (summaryRequestVersion === this.summaryRequestVersion) {
                        this.summaryPoints.set(page.summary);
                    }
                    this.applyRollingMonth(rollingMonthVersion, page.summary);
                    this.userHeightCm.set(page.heightCm);
                    this.weightGoal.set(page.goal);
                    this.weightGoalHistory.set(page.goalHistory);
                    if (!this.desiredWeightForm().dirty()) {
                        this.desiredWeightModel.set({ weight: this.formatDisplayWeight(page.goal.desiredWeightKg) });
                    }
                    if (!this.isEditing()) {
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
                if (summaryRequestVersion === this.summaryRequestVersion) {
                    this.isSummaryLoading.set(false);
                }
            }),
        );
    }

    public getEntryHistoryPage(dateTo?: CalendarDate): ReturnType<WeightEntriesService['getHistoryPage']> {
        return this.weightEntriesService.getHistoryPage(dateTo);
    }

    public getGoalHistoryPage(cursor?: string): ReturnType<UserService['getWeightGoalHistoryPage']> {
        return this.userService.getWeightGoalHistoryPage(cursor);
    }

    private loadSummary(filters: WeightEntrySummaryFilters, updateRollingMonth = false): void {
        const summaryRequestVersion = ++this.summaryRequestVersion;
        const rollingMonthVersion = updateRollingMonth ? this.beginRollingMonthRead() : null;
        this.summaryLoadError.set(false);
        this.isSummaryLoading.set(true);
        this.requestedSummary.set({ filters, summaryVersion: summaryRequestVersion, rollingMonthVersion });
    }

    private readSummary(resource: ResourceLoaderParams<SummaryRead | undefined>): ReturnType<WeightEntriesService['getSummary']> {
        const { filters, summaryVersion, rollingMonthVersion } = resource.params;
        return this.weightEntriesService.getSummary(filters).pipe(
            tap({
                next: acceptCurrentResourceResult(resource, this.requestedSummary, points => {
                    this.summaryPoints.set(points);
                    this.applyRollingMonth(rollingMonthVersion, points);
                }),
                error: acceptCurrentResourceResult(resource, this.requestedSummary, () => {
                    this.summaryPoints.set([]);
                    this.summaryLoadError.set(true);
                }),
            }),
            finalize(() => {
                if (summaryVersion === this.summaryRequestVersion) {
                    this.isSummaryLoading.set(false);
                }
            }),
        );
    }

    private loadRollingMonthSummaryIfNeeded(): void {
        if (this.selectedRange() === 'month') {
            return;
        }

        const { summaryParams } = buildWeightHistoryFiltersForRange('month', null);
        this.requestedRollingMonth.set({ filters: summaryParams, version: ++this.rollingMonthRequestVersion });
    }

    private beginRollingMonthRead(): number {
        this.requestedRollingMonth.set(undefined);
        this.rollingMonthSummary.set(undefined);
        return ++this.rollingMonthRequestVersion;
    }

    private applyRollingMonth(version: number | null, points: WeightEntrySummaryPoint[]): void {
        if (version !== null && version > this.appliedRollingMonthVersion) {
            this.appliedRollingMonthVersion = version;
            this.rollingMonthSummaryPoints.set(points);
        }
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
        this.editingEntryId.set(null);
        this.editingEntry.set(null);
        this.form.date().value.set(formatWeightHistoryDateInput(new Date()));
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

    private handleEntrySaveError(error: unknown): void {
        const responseBody = getRecordProperty(error, 'error');
        const errorCode = getStringProperty(responseBody, 'error');
        const errorKey =
            errorCode === 'WeightEntry.AlreadyExists' ? 'WEIGHT_HISTORY.ERROR_DUPLICATE_DATE' : 'WEIGHT_HISTORY.ERROR_SAVE_ENTRY';
        this.entryError.set(this.translate.instant(errorKey));
    }
}
