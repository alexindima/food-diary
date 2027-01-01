import { computed, DestroyRef, effect, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, tap } from 'rxjs';

import { ExportService } from '../../../shared/api/export.service';
import { UserService } from '../../../shared/api/user.service';
import { developmentRequestContext } from '../../../shared/development/development-request-context';
import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { RequestStateController } from '../../../shared/lib/request-state';
import type { ExportFormat } from '../../../shared/models/export.models';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { injectProfileCalendarDay, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { StatisticsService } from '../api/statistics.service';
import type { StatisticsSummary } from '../models/statistics.data';
import type { StatisticsMode } from '../models/statistics-report';
import { type CustomPeriod, shiftCustomPeriod } from './statistics-custom-period';
import {
    buildStatisticsSummaryRequest,
    type DateRange,
    getCurrentDateRange,
    getDateRangeDayCount,
    isStatisticsRange,
    MAX_PERIOD_OFFSET,
    MAX_STATISTICS_PERIOD_DAYS,
    normalizeStartOfDay,
    type NutritionChartTab,
    shiftPeriod,
    type StatisticsRange,
} from './statistics-data-mapper';
import { buildStatisticsExportRequest } from './statistics-export.mapper';
import { buildStatisticsDays, buildStatisticsMeasures, buildStatisticsReport, INITIAL_SELECTION } from './statistics-report.mapper';
import { mapStatistics } from './statistics-statistics.mapper';

type StatisticsRequest = { id: number; range: DateRange; zone: string };
type StatisticsResult = StatisticsRequest & { summary: StatisticsSummary };

function rangeKey(range: DateRange, zone: string): string {
    return [range.start.getTime(), range.end.getTime(), zone].join('_');
}

@Injectable()
export class StatisticsFacade {
    private readonly statisticsService = inject(StatisticsService);
    private readonly exportService = inject(ExportService);
    private readonly translateService = inject(TranslateService);
    private readonly toasts = inject(FdUiToastService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly storage = inject(BrowserStorageService);
    private readonly userProfile = inject(UserService).user;
    private readonly owner = this.storage.getItem('session', 'userId');
    private readonly initialized = signal(false);
    private lastLoadedRangeKey: string | null = null;
    private readonly statisticsRequest = new RequestStateController<StatisticsResult, 'STATISTICS.LOAD_ERROR'>();
    private readonly requestedStatistics = signal<StatisticsRequest | undefined>(undefined);

    private readonly profileZone = computed(() => this.userProfile()?.timeZoneId);
    public readonly today = injectProfileCalendarDay(this.profileZone);
    public readonly timeZoneId = computed(
        () => profileDayFormatter(this.profileZone())?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    public readonly selectedRange = signal<StatisticsRange>('month');
    public readonly periodOffset = signal(0);
    public readonly selectedNutritionTab = signal<NutritionChartTab>('macros');
    public readonly customRangeModel = signal<{ range: CustomPeriod | null }>({ range: null });
    public readonly mode = signal<StatisticsMode>(this.readPreference('mode') === 'line' ? 'line' : 'bars');
    public readonly compare = signal(false);
    public readonly isLoading = this.statisticsRequest.isLoading;
    public readonly requestProvenance = this.statisticsRequest.provenance;
    public readonly appliedRange = computed(() => this.statisticsRequest.data()?.range ?? null);
    private readonly currentKey = computed(() => rangeKey(this.currentRange(), this.timeZoneId()));
    private readonly currentResult = computed(() => {
        const result = this.statisticsRequest.data();
        return result !== null && rangeKey(result.range, result.zone) === this.currentKey() ? result : null;
    });
    public readonly hasStatisticsResponse = computed(() => this.currentResult() !== null);
    public readonly hasLoadError = computed(() => this.statisticsRequest.error() !== null);
    public readonly exportingFormat = signal<ExportFormat | null>(null);
    public readonly chartStatisticsData = computed(() => {
        const response = this.statisticsRequest.data();
        return response !== null ? mapStatistics(response.summary.nutrition) : null;
    });
    public readonly currentRange = computed(() =>
        shiftPeriod(getCurrentDateRange(this.selectedRange(), this.customRangeModel().range, this.today()), this.periodOffset()),
    );
    public readonly canGoBack = computed(() => this.periodOffset() > -MAX_PERIOD_OFFSET);
    public readonly canGoForward = computed(() => normalizeStartOfDay(this.currentRange().end) < normalizeStartOfDay(this.today()));
    public readonly periodValidationError = computed(() => {
        const range = this.currentRange();
        if (getDateRangeDayCount(range) > MAX_STATISTICS_PERIOD_DAYS) {
            return 'STATISTICS.PERIOD_TOO_LONG';
        }
        return normalizeStartOfDay(range.end) > normalizeStartOfDay(this.today()) ? 'STATISTICS.DATES.FUTURE' : null;
    });
    public readonly exportDisabledReason = computed(() => {
        if (this.exportingFormat() !== null) {
            return 'DISABLED_HINTS.OPERATION_BUSY';
        }
        const invalid = this.periodValidationError();
        if (invalid !== null) {
            return invalid;
        }
        if (this.hasStatisticsResponse()) {
            return null;
        }
        return this.hasLoadError() ? 'ERRORS.LOAD_FAILED_TITLE' : 'STATISTICS.LOADING';
    });
    private readonly displayedRange = computed(
        () =>
            this.currentResult()?.range ??
            (this.periodValidationError() !== null ? { start: this.today(), end: this.today() } : this.currentRange()),
    );
    // Comparison is optional. It cannot delay the report or replace it when the earlier request fails.
    private readonly previous = rxResource({
        params: () => this.currentResult() ?? undefined,
        stream: ({ params }) =>
            this.statisticsService
                .getSummary({ ...buildStatisticsSummaryRequest(shiftPeriod(params.range, -1), params.zone), includeBodyMetrics: false })
                .pipe(map(summary => ({ id: params.id, summary }))),
    });
    private readonly previousSummary = computed(() => {
        const previous = this.previous.hasValue() ? this.previous.value() : null;
        return previous !== null && previous.id === this.currentResult()?.id ? previous.summary : null;
    });
    public readonly comparisonFailed = computed(
        () => !this.isLoading() && this.periodValidationError() === null && this.previous.status() === 'error',
    );
    public readonly comparisonLoading = this.previous.isLoading;
    private readonly days = computed(() => {
        const range = this.displayedRange();
        return buildStatisticsDays(range, this.currentResult()?.summary ?? null, this.previousSummary(), this.userProfile() ?? null);
    });
    private readonly selection = linkedSignal({ source: this.currentKey, computation: () => INITIAL_SELECTION });
    public readonly measures = computed(() => buildStatisticsMeasures(this.days(), this.currentResult()?.summary ?? null));
    public readonly report = computed(() => {
        const metric = this.selectedNutritionTab();
        return buildStatisticsReport({
            days: this.days(),
            metric: metric === 'distribution' ? 'macros' : metric,
            mode: this.mode(),
            compare: this.compare(),
            comparisonAvailable: this.previousSummary() !== null,
            selection: this.selection(),
        });
    });

    public constructor() {
        rxResource({
            params: this.requestedStatistics,
            stream: ({ params }) =>
                this.statisticsService
                    .getSummary(
                        buildStatisticsSummaryRequest(params.range, params.zone),
                        developmentRequestContext(this.statisticsRequest.bindRequest(params.id)),
                    )
                    .pipe(
                        tap({
                            next: summary => this.statisticsRequest.succeed(params.id, { ...params, summary }),
                            error: () =>
                                this.statisticsRequest.fail(params.id, 'STATISTICS.LOAD_ERROR', {
                                    preserveData: this.hasStatisticsResponse(),
                                }),
                        }),
                    ),
        });
        effect(() => {
            if (this.initialized()) {
                this.loadAllData();
            }
        });
        effect(() => {
            if (!this.initialized() || !this.canStore()) {
                return;
            }
            const range = this.selectedRange();
            if (range !== 'custom') {
                this.storage.setItem('local', this.key('range'), range);
            }
            this.storage.setItem('local', this.key('mode'), this.mode());
        });
    }
    public preferredRange(): StatisticsRange {
        const range = this.readPreference('range');
        return range !== 'custom' && isStatisticsRange(range) ? range : 'month';
    }
    public initialize(): void {
        this.initialized.set(true);
    }
    public retryComparison(): void {
        if (this.comparisonFailed()) {
            this.previous.reload();
        }
    }
    public changeRange(value: StatisticsRange): void {
        this.periodOffset.set(0);
        this.selectedRange.set(value);
    }
    public applyCustom(range: DateRange): void {
        this.customRangeModel.set({ range });
        this.changeRange('custom');
    }
    public shift(direction: -1 | 1): void {
        if (direction < 0 ? !this.canGoBack() : !this.canGoForward()) {
            return;
        }
        if (this.selectedRange() === 'custom') {
            const current = this.customRangeModel().range ?? this.currentRange();
            this.customRangeModel.set({ range: shiftCustomPeriod(current, direction, this.today()) });
            return;
        }
        this.periodOffset.update(value => value + direction);
    }
    public changeNutritionTab(value: NutritionChartTab): void {
        this.selectedNutritionTab.set(value);
    }
    public selectBucket(index: number): void {
        if (this.report().buckets[index] === undefined) {
            return;
        }
        this.selection.update(value => ({ ...value, index, mean: false }));
    }
    public move(direction: number): void {
        this.selectBucket(this.report().selectedIndex + direction);
    }
    public mean(mean: boolean): void {
        this.selection.update(value => ({ ...value, mean }));
    }
    public drill(): void {
        const report = this.report();
        if (report.grain !== 'day') {
            this.selection.set({ ...INITIAL_SELECTION, drillIndex: report.selectedIndex });
        }
    }
    public back(): void {
        this.selection.set({ ...INITIAL_SELECTION, index: this.selection().drillIndex });
    }
    public reload(): void {
        this.lastLoadedRangeKey = null;
        this.loadAllData();
    }
    public exportDiary(format: ExportFormat): void {
        if (this.exportDisabledReason() !== null) {
            return;
        }

        this.exportingFormat.set(format);
        this.exportService
            .exportDiary(
                buildStatisticsExportRequest({
                    range: this.currentRange(),
                    format,
                    currentLang: resolveTranslateLanguage(this.translateService),
                    fallbackLang: this.translateService.getFallbackLang(),
                    timeZoneId: this.timeZoneId(),
                }),
            )
            .pipe(
                finalize(() => {
                    this.exportingFormat.set(null);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                error: () => {
                    this.toasts.error(this.translateService.instant('STATISTICS.EXPORT_FAILED'));
                },
            });
    }

    private loadAllData(): void {
        if (this.periodValidationError() !== null) {
            this.lastLoadedRangeKey = null;
            this.requestedStatistics.set(undefined);
            return;
        }
        const range = this.currentRange();
        const zone = this.timeZoneId();
        const key = rangeKey(range, zone);
        if (key === this.lastLoadedRangeKey) {
            return;
        }
        this.lastLoadedRangeKey = key;
        this.requestedStatistics.set({ range, zone, id: this.statisticsRequest.begin() });
    }
    private canStore(): boolean {
        return (
            Boolean(this.owner) &&
            this.storage.getItem('session', 'userId') === this.owner &&
            this.storage.getItem('session', 'impersonationContext') === null
        );
    }
    private key(name: string): string {
        return `fd_statistics_${name}:${this.owner}`;
    }
    private readPreference(name: string): string | null {
        return this.canStore() ? this.storage.getItem('local', this.key(name)) : null;
    }
}
