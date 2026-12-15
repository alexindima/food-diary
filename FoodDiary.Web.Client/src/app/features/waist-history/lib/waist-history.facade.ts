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
import { RECENT_MEASUREMENT_FETCH_LIMIT } from '../../../shared/measurements/measurement-history.constants';
import { type MeasurementSystem, MeasurementSystemService } from '../../../shared/measurements/measurement-system.service';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { DesiredWaistResponse, WaistGoalHistoryItem } from '../../../shared/models/user.data';
import type {
    CreateWaistEntryPayload,
    WaistEntry,
    WaistEntrySummaryFilters,
    WaistEntrySummaryPoint,
} from '../../../shared/models/waist-entry.data';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { createHistorySummary, type HistorySummaryRequest } from '../../../shared/state/history-summary';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { WaistEntriesService } from '../api/waist-entries.service';
import { MAX_DESIRED_WAIST_CM, MAX_WAIST_CM, MIN_WAIST_CM, WAIST_INPUT_FRACTION_DIGITS } from './waist-history.constants';
import type { WaistHistoryCustomRange, WaistHistoryDateRange, WaistHistoryRange } from './waist-history.types';
import { buildWaistHistoryChartPoints } from './waist-history-chart.mapper';
import {
    buildDefaultWaistHistoryCustomRange,
    buildWaistHistoryFiltersForRange,
    calculateWaistHistoryRangeDates,
    formatWaistHistoryDateInput,
    isWaistHistoryRange,
} from './waist-history-range.utils';
import { buildWhtViewModel } from './waist-history-wht.mapper';

type WaistEntryFormModel = {
    date: string;
    circumference: string;
};

type DesiredWaistFormModel = {
    circumference: string;
};

type WaistCustomRangeFormModel = {
    range: WaistHistoryCustomRange | null;
};

type PageRead = HistorySummaryRequest<WaistEntrySummaryFilters> & { pageVersion: number };

@Injectable()
export class WaistHistoryFacade {
    private readonly waistEntriesService = inject(WaistEntriesService);
    private readonly userService = inject(UserService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly translate = inject(TranslateService);
    private readonly measurements = inject(MeasurementSystemService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly localDay = inject(CurrentLocalDayService);

    private readonly defaultRange: WaistHistoryRange = 'month';
    private readonly editingEntry = signal<WaistEntry | null>(null);
    private readonly userHeightCm = signal<number | null>(null);
    private readonly initialized = signal(false);
    private lastLoadedRangeKey: string | null = null;
    private pageRequestVersion = 0;
    private readonly requestedPage = signal<PageRead | undefined>(undefined);
    private readonly summary = createHistorySummary<WaistEntrySummaryFilters, WaistEntrySummaryPoint>(
        filters => this.waistEntriesService.getSummary(filters),
        () => {
            this.pageLoadError.set(true);
        },
    );
    private currentMeasurementSystem: MeasurementSystem = this.measurements.system();

    public readonly selectedRange = signal<WaistHistoryRange>(this.defaultRange);
    public readonly currentRange = computed<WaistHistoryDateRange>(() =>
        calculateWaistHistoryRangeDates(this.selectedRange(), this.customRangeModel().range, this.localDay.today()),
    );
    public readonly entries = signal<WaistEntry[]>([]);
    public readonly isLoading = signal(false);
    public readonly isSaving = signal(false);
    private readonly entryErrorKey = signal<string | null>(null);
    public readonly entryError = translatedMessage(this.translate, this.entryErrorKey);
    private readonly deleteErrorKey = signal<string | null>(null);
    public readonly deleteError = translatedMessage(this.translate, this.deleteErrorKey);
    private readonly goalActionErrorKey = signal<string | null>(null);
    public readonly goalActionError = translatedMessage(this.translate, this.goalActionErrorKey);
    public readonly entrySaveVersion = signal(0);
    public readonly isEditing = signal(false);
    public readonly summaryPoints = this.summary.points;
    public readonly rollingMonthSummaryPoints = this.summary.monthPoints;
    public readonly isSummaryLoading = this.summary.loading;
    public readonly pageLoadError = signal(false);
    public readonly summaryLoadError = this.summary.failed;
    public readonly customRangeModel = signal<WaistCustomRangeFormModel>({ range: null });
    public readonly customRangeForm = form(this.customRangeModel);
    public readonly waistGoal = signal<DesiredWaistResponse>({ desiredWaistCm: null, startWaistCm: null, startedAtUtc: null });
    public readonly desiredWaistCm = computed(() => this.waistGoal().desiredWaistCm);
    public readonly waistGoalHistory = signal<WaistGoalHistoryItem[]>([]);
    public readonly hasCompletedWaistGoals = computed(() => this.waistGoalHistory().some(goal => goal.status !== 'Active'));
    public readonly lastCompletedWaistGoal = computed(() => this.waistGoalHistory().find(goal => goal.status !== 'Active') ?? null);
    public readonly isDesiredWaistSaving = signal(false);
    public readonly desiredWaistSaveVersion = signal(0);
    public readonly latestEntry = signal<WaistEntry | null>(null);
    private goalDraftRevision?: string;
    public readonly desiredWaistModel = signal<DesiredWaistFormModel>({ circumference: '' });
    public readonly desiredWaistForm = form(this.desiredWaistModel, path => {
        disabled(path.circumference, { when: () => this.isDesiredWaistSaving() });
        validate(path.circumference, ({ value }) =>
            this.parseDesiredWaist(value()) === undefined ? { kind: 'goalRange', message: 'Goal is out of range' } : undefined,
        );
    });

    public readonly formModel = signal<WaistEntryFormModel>({
        date: formatWaistHistoryDateInput(new Date()),
        circumference: '',
    });
    private readonly submitWaistEntryFormAsync = async (): Promise<void> => {
        await this.submitAsync();
    };
    public readonly form = form(
        this.formModel,
        path => {
            disabled(path.date, { when: () => this.isSaving() });
            disabled(path.circumference, { when: () => this.isSaving() });
            required(path.date);
            required(path.circumference);
            validate(path.circumference, ({ value }) => {
                const parsed = this.parseDisplayedWaist(value(), MAX_WAIST_CM);
                const circumferenceCm = parsed === null ? null : this.measurements.canonicalLength(parsed);
                return circumferenceCm === null || circumferenceCm < MIN_WAIST_CM
                    ? { kind: 'waistRange', message: 'Waist circumference is out of range' }
                    : undefined;
            });
        },
        {
            submission: {
                action: this.submitWaistEntryFormAsync,
            },
        },
    );

    public readonly entriesDescending = computed(() => [...this.entries()].sort((a, b) => compareDatesDesc(a.date, b.date)));

    public readonly chartPoints = computed(() =>
        buildWaistHistoryChartPoints(this.summaryPoints(), resolveTranslateLanguage(this.translate)),
    );

    public readonly latestWaist = computed<number | null>(() => this.latestEntry()?.circumferenceCm ?? null);
    public readonly latestWaistDate = computed<string | null>(() => this.latestEntry()?.date ?? null);

    public readonly whtViewModel = computed(() => buildWhtViewModel(this.userHeightCm(), this.latestWaist()));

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

        let lastSummaryDay = this.localDay.today();
        effect(() => {
            if (!this.initialized()) {
                return;
            }

            const today = this.localDay.today();
            if (today !== lastSummaryDay) {
                lastSummaryDay = today;
                this.loadRollingMonthSummaryIfNeeded();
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
        this.formModel.set({ date, circumference: value });
        this.form().markAsDirty();
    }

    public clearEntryDraft(): void {
        this.form().reset({ date: this.formModel().date, circumference: '' });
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
                ? this.waistEntriesService.update(original.id, payload, original.revision)
                : this.waistEntriesService.create(payload);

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
            this.loadRollingMonthSummaryIfNeeded();
            if (original !== null) {
                this.resetEditingState();
                return;
            }

            this.form.circumference().value.set(this.formatDisplayWaist(payload.circumferenceCm));
        } catch (error: unknown) {
            this.handleEntrySaveError(error);
        }
    }

    public startEdit(entry: WaistEntry): void {
        this.isEditing.set(true);
        this.editingEntry.set(entry);
        this.formModel.set({
            date: measurementDateInputValue(entry.date),
            circumference: this.formatDisplayWaist(entry.circumferenceCm),
        });
    }

    public cancelEdit(): void {
        this.resetEditingState();
        const latest = this.entriesDescending()[0];
        this.formModel.set({
            date: formatWaistHistoryDateInput(new Date()),
            circumference: this.formatDisplayWaist(latest?.circumferenceCm ?? null),
        });
    }

    public deleteEntry(entry: WaistEntry): void {
        if (this.isSaving()) {
            return;
        }
        this.isSaving.set(true);
        this.deleteErrorKey.set(null);
        this.waistEntriesService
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
                    this.loadRollingMonthSummaryIfNeeded();
                    if (this.editingEntry()?.id === entry.id) {
                        this.resetEditingState();
                    }
                },
                error: (error: unknown) => {
                    if (this.reloadChangedEntry(error)) {
                        this.deleteErrorKey.set('WAIST_HISTORY.ERROR_ENTRY_CHANGED');
                        return;
                    }
                    this.deleteErrorKey.set('WAIST_HISTORY.ERROR_DELETE_ENTRY');
                },
            });
    }

    public saveDesiredWaist(): void {
        if (this.isDesiredWaistSaving()) {
            return;
        }
        const parsedValue = this.parseDesiredWaist(this.desiredWaistModel().circumference);
        if (parsedValue === undefined) {
            return;
        }

        this.isDesiredWaistSaving.set(true);
        this.goalActionErrorKey.set(null);
        this.userService
            .updateWaistGoal(parsedValue, this.goalDraftRevision)
            .pipe(
                finalize(() => {
                    this.isDesiredWaistSaving.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: goal => {
                    this.invalidation.reportGoalMutation();
                    this.waistGoal.set(goal);
                    this.goalDraftRevision = goal.revision;
                    this.desiredWaistForm().reset({ circumference: this.formatDisplayWaist(goal.desiredWaistCm) });
                    this.desiredWaistSaveVersion.update(version => version + 1);
                    this.loadPageSummary();
                },
                error: () => {
                    this.goalActionErrorKey.set('WAIST_HISTORY.ERROR_SAVE_GOAL');
                },
            });
    }

    public cancelWaistGoal(): void {
        if (this.isDesiredWaistSaving()) {
            return;
        }
        this.isDesiredWaistSaving.set(true);
        this.goalActionErrorKey.set(null);
        this.userService
            .updateWaistGoal(null, this.goalDraftRevision)
            .pipe(
                finalize(() => {
                    this.isDesiredWaistSaving.set(false);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: goal => {
                    this.invalidation.reportGoalMutation();
                    this.waistGoal.set(goal);
                    this.goalDraftRevision = goal.revision;
                    this.desiredWaistForm().reset({ circumference: '' });
                    this.desiredWaistSaveVersion.update(version => version + 1);
                    this.loadPageSummary();
                },
                error: () => {
                    this.goalActionErrorKey.set('WAIST_HISTORY.ERROR_CANCEL_GOAL');
                },
            });
    }

    public showLatestMeasurement(): void {
        const date = this.latestWaistDate();
        const range = date === null ? null : measurementMonthRange(date);
        if (range !== null) {
            this.customRangeModel.set({ range });
            this.changeRange('custom');
        }
    }

    public changeRange(value: string): void {
        if (!isWaistHistoryRange(value) || value === this.selectedRange()) {
            return;
        }

        this.selectedRange.set(value);

        if (value === 'custom') {
            const current = this.customRangeModel().range;
            if (current?.start === undefined || current.start === null || current.end === null) {
                this.customRangeModel.set({ range: buildDefaultWaistHistoryCustomRange() });
            }
            return;
        }

        this.customRangeModel.set({ range: null });
    }

    private parseDesiredWaist(value: string): number | null | undefined {
        const rawValue = value.trim();
        if (rawValue.length === 0) {
            return null;
        }

        const parsedValue = this.parseDisplayedWaist(rawValue, MAX_DESIRED_WAIST_CM);
        if (parsedValue === null) {
            return undefined;
        }

        const circumferenceCm = this.measurements.canonicalLength(parsedValue);
        return circumferenceCm > 0 ? circumferenceCm : undefined;
    }

    private parseDisplayedWaist(value: string, maximumCm: number): number | null {
        const parsed = parseDecimalInput(value);
        const maximum = this.measurements.displayLength(maximumCm, WAIST_INPUT_FRACTION_DIGITS);
        return parsed !== null && parsed <= maximum ? parsed : null;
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
        const { summaryParams, rangeKey } = buildWaistHistoryFiltersForRange(
            this.selectedRange(),
            this.customRangeModel().range,
            this.localDay.today(),
        );

        if (!force && rangeKey === this.lastLoadedRangeKey) {
            return;
        }

        this.lastLoadedRangeKey = rangeKey;
        this.summary.load(summaryParams, this.selectedRange() === 'month');
    }

    private loadPageSummary(): void {
        const { summaryParams, rangeKey } = buildWaistHistoryFiltersForRange(
            this.selectedRange(),
            this.customRangeModel().range,
            this.localDay.today(),
        );
        this.lastLoadedRangeKey = rangeKey;
        const pageRequestVersion = ++this.pageRequestVersion;
        this.pageLoadError.set(false);
        this.isLoading.set(true);
        this.requestedPage.set({
            ...this.summary.beginPage(summaryParams, this.selectedRange() === 'month'),
            pageVersion: pageRequestVersion,
        });
    }

    private readPageSummary(request: PageRead): ReturnType<WaistEntriesService['getPageSummary']> {
        const { filters, pageVersion: pageRequestVersion } = request;
        return this.waistEntriesService.getPageSummary({ ...filters, entriesLimit: RECENT_MEASUREMENT_FETCH_LIMIT }).pipe(
            tap({
                next: page => {
                    if (pageRequestVersion !== this.pageRequestVersion) {
                        return;
                    }
                    const latestEntry = page.latest;
                    this.entries.set(page.entries);
                    this.latestEntry.set(latestEntry);
                    this.summary.accept(request, page.summary);
                    this.userHeightCm.set(page.heightCm);
                    this.waistGoal.set(page.goal);
                    this.waistGoalHistory.set(page.goalHistory);
                    if (!this.desiredWaistForm().dirty()) {
                        this.goalDraftRevision = page.goal.revision;
                        this.desiredWaistModel.set({ circumference: this.formatDisplayWaist(page.goal.desiredWaistCm) });
                    }
                    if (!this.isEditing()) {
                        this.form.circumference().value.set(this.formatDisplayWaist(latestEntry?.circumferenceCm ?? null));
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

    public getEntryHistoryPage(dateTo?: CalendarDate): ReturnType<WaistEntriesService['getHistoryPage']> {
        return this.waistEntriesService.getHistoryPage(dateTo);
    }

    public getGoalHistoryPage(cursor?: string): ReturnType<UserService['getWaistGoalHistoryPage']> {
        return this.userService.getWaistGoalHistoryPage(cursor);
    }

    private loadRollingMonthSummaryIfNeeded(): void {
        if (this.selectedRange() === 'month') {
            return;
        }

        const { summaryParams } = buildWaistHistoryFiltersForRange('month', null, this.localDay.today());
        this.summary.loadMonth(summaryParams);
    }

    private buildPayload(): CreateWaistEntryPayload | null {
        const { date: rawDate, circumference: rawCircumference } = this.formModel();
        const date = toMeasurementDateIso(rawDate);
        const parsedValue = this.parseDisplayedWaist(rawCircumference, MAX_WAIST_CM);
        if (date === null || parsedValue === null) {
            return null;
        }
        const original = this.editingEntry();
        const circumferenceCm =
            original !== null && parsedValue === Number(this.formatDisplayWaist(original.circumferenceCm))
                ? original.circumferenceCm
                : this.measurements.canonicalLength(parsedValue);

        return {
            date,
            circumferenceCm,
        };
    }

    private resetEditingState(): void {
        this.isEditing.set(false);
        this.editingEntry.set(null);
        this.form.date().value.set(formatWaistHistoryDateInput(new Date()));
    }

    private syncDisplayForms(): void {
        const editingEntry = this.editingEntry();
        const circumferenceCm = editingEntry?.circumferenceCm ?? this.latestWaist();
        this.form.circumference().value.set(this.formatDisplayWaist(circumferenceCm));
        this.desiredWaistModel.set({ circumference: this.formatDisplayWaist(this.desiredWaistCm()) });
    }

    private formatDisplayWaist(circumferenceCm: number | null): string {
        if (circumferenceCm === null) {
            return '';
        }
        return this.measurements.system() === 'metric'
            ? circumferenceCm.toString()
            : this.measurements.displayLength(circumferenceCm, WAIST_INPUT_FRACTION_DIGITS).toString();
    }

    private reloadChangedEntry(error: unknown): boolean {
        if (getStringProperty(getRecordProperty(error, 'error'), 'error') !== 'WaistEntry.Changed') {
            return false;
        }
        this.loadPageSummary();
        return true;
    }

    private handleEntrySaveError(error: unknown): void {
        if (this.reloadChangedEntry(error)) {
            this.entryErrorKey.set('WAIST_HISTORY.ERROR_ENTRY_CHANGED');
            return;
        }
        const responseBody = getRecordProperty(error, 'error');
        const errorCode = getStringProperty(responseBody, 'error');
        const errorKey = errorCode === 'WaistEntry.AlreadyExists' ? 'WAIST_HISTORY.ERROR_DUPLICATE_DATE' : 'WAIST_HISTORY.ERROR_SAVE_ENTRY';
        this.entryErrorKey.set(errorKey);
    }
}
