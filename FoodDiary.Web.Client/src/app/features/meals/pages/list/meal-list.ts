import { Location } from '@angular/common';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { convertToParamMap } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import type { FdUiDateRangeValue } from 'fd-ui-kit';
import { FdUiHintDirective, FdUiSegmentedToggleComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import {
    catchError,
    debounceTime,
    defaultIfEmpty,
    EMPTY,
    filter,
    finalize,
    firstValueFrom,
    from,
    Subject,
    switchMap,
    takeUntil,
    tap,
} from 'rxjs';

import { ActiveFiltersComponent } from '../../../../components/shared/active-filters/active-filters';
import { AiInputActionBarComponent } from '../../../../components/shared/ai-input-bar/ai-input-action-bar';
import type { AiInputBarResult, AiMealClock } from '../../../../components/shared/ai-input-bar/ai-input-bar.types';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { MEAL_DIARY_QUERY_FIELDS, NavigationService, readDiaryHistory } from '../../../../services/navigation.service';
import { devQuery } from '../../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../shared/development/development-tools';
import {
    formatDateInputValue,
    getDateTimestamp,
    normalizeStartOfLocalDay,
    parseLocalDateInputValue,
} from '../../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { isRecord } from '../../../../shared/lib/unknown-value.utils';
import type { FavoriteMeal, Meal } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { injectProfileCalendarDay, profileDayFormatter } from '../../../../shared/platform/profile-calendar-day';
import { profileInputFields, profileMealInstant } from '../../../../shared/platform/profile-instant';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { scrollElementIntoView } from '../../../../shared/ui/scroll/scroll-element-into-view';
import { DiaryPlanComponent } from '../../../meal-plans/contracts/diary-plan';
import { MEAL_DEVELOPMENT_TOOLS } from '../../contracts/meal-development-tools';
import { AiMealCreateFacade } from '../../lib/ai/ai-meal-create.facade';
import { calendarDay, diaryWeekStart, isDiaryHistory, shiftDay } from '../../lib/list/diary-calendar';
import { injectDiaryRepeatSuggestion } from '../../lib/list/diary-repeat-suggestion';
import { DiaryTasksFacade } from '../../lib/list/diary-tasks.facade';
import { MealListFacade } from '../../lib/list/meal-list.facade';
import { emptyMealFilters, mealFilterChips, removeMealFilter } from '../../lib/list/meal-list-filter-chips';
import {
    type MealListQuery,
    mealListQueryKey,
    type MealListStructuredFilters,
    readMealListQuery,
    writeMealListQuery,
} from '../../lib/list/meal-list-query';
import { MealListRouteStateFacade } from '../../lib/list/meal-list-route-state.facade';
import { mealTypeForClock } from '../../lib/meal-date-input.utils';
import type { MealRepeatDayDialogData, MealRepeatDayResult } from '../../lib/repeat-day/meal-repeat-day.types';
import { DiarySearchComponent } from './diary-search';
import { DiarySummaryComponent } from './diary-summary';
import { DiaryTasksComponent } from './diary-tasks/diary-tasks';
import { DiaryWeekComponent } from './diary-week';
import { MealListFiltersDialogComponent, type MealListFiltersDialogResult } from './meal-list-filters-dialog/meal-list-filters-dialog';
import type { MealDateGroupView } from './meal-list-lib/meal-list.types';
import { MealListContentComponent, type MealListEmptyState } from './meal-list-sections/meal-list-content/meal-list-content';
import { MEAL_LIST_TOUR } from './meal-list-tour';

const DAYS_BEFORE_TODAY = 6;
@Component({
    selector: 'fd-meal-list',
    imports: [
        TranslatePipe,
        FdUiSegmentedToggleComponent,
        DiaryWeekComponent,
        DiarySummaryComponent,
        DiaryTasksComponent,
        DiarySearchComponent,
        DiaryPlanComponent,
        FdUiHintDirective,
        FdUiButtonComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        AiInputActionBarComponent,
        ActiveFiltersComponent,
        MealListContentComponent,
    ],
    templateUrl: './meal-list.html',
    styleUrl: './meal-list.scss',
    providers: [AiMealCreateFacade, MealListFacade, MealListRouteStateFacade, DiaryTasksFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealListComponent {
    private readonly mealListFacade = inject(MealListFacade);
    private readonly diaryTasks = inject(DiaryTasksFacade);
    private readonly routeState = inject(MealListRouteStateFacade);
    private readonly location = inject(Location);
    private readonly navigationService = inject(NavigationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly viewportService = inject(ViewportService);
    private readonly translateService = inject(TranslateService);
    private readonly aiMealCreateFacade = inject(AiMealCreateFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly searchRequests = new Subject<string>();
    private readonly calendar = computed(() => profileDayFormatter(this.mealListFacade.profileZone()));
    protected readonly zone = computed(
        () => this.calendar()?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    protected readonly today = injectProfileCalendarDay(this.zone);
    protected readonly currentYear = computed(() => this.today().getFullYear());
    public readonly view = input<string | string[]>();
    public readonly taskId = input<string | string[]>();
    public readonly search = input<string | string[]>();
    protected readonly tabs = [
        { value: 'day', labelKey: 'MEAL_LIST.DAY' },
        { value: 'history', labelKey: 'MEAL_LIST.HISTORY' },
    ];
    private lastDay: Date | null = null;
    private historyQuery: MealListQuery | null = null;
    private historyScroll = 0;
    private readonly pendingScroll = signal(0);
    private requestedPage = this.routeState.initial.page;

    public readonly page = input<string | string[]>();
    public readonly dateFrom = input<string | string[]>();
    public readonly dateTo = input<string | string[]>();
    public readonly mealTypes = input<string | string[]>();
    public readonly caloriesFrom = input<string | string[]>();
    public readonly caloriesTo = input<string | string[]>();
    public readonly hasImage = input<string | string[]>();
    public readonly hasAiSession = input<string | string[]>();
    private activeQueryKey = mealListQueryKey(this.routeState.initial);
    private readonly routeWrites = new Subject<{ query: MealListQuery; replaceUrl: boolean }>();
    private readonly routeWriteFailed = signal(false);
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private readonly todayStart = computed(() => normalizeStartOfLocalDay(this.today()).getTime());

    protected readonly searchModel = signal<MealListStructuredFilters>(this.routeState.initial);
    protected readonly isHistory = computed(() => isDiaryHistory(this.searchModel()));
    protected readonly selectedDay = computed(() =>
        this.isHistory() ? this.today() : (this.searchModel().dateRange?.start ?? this.today()),
    );
    protected readonly selectedDate = computed(() => formatDateInputValue(this.selectedDay()));
    protected readonly isToday = computed(() => this.selectedDate() === formatDateInputValue(this.today()));
    protected readonly captureMealClock = (): AiMealClock => {
        const zone = this.zone();
        return { zone, original: profileMealInstant(this.selectedDay(), zone) };
    };
    protected readonly datesWithMeals = this.mealListFacade.datesWithMeals;
    protected readonly summary = computed(() => this.mealListFacade.daySummaries().find(x => x.date === this.selectedDate()));
    protected readonly remainingCalories = computed(() => {
        const item = this.summary();
        return item !== undefined &&
            item.calorieGoal !== null &&
            item.calorieGoal !== undefined &&
            item.calorieGoal > 0 &&
            item.unknownNutrients?.includes('caloriesPerBase') !== true
            ? item.calorieGoal - item.totalCalories
            : null;
    });
    protected readonly descending = signal(false);
    protected readonly entries = computed(() =>
        [...this.mealData.items()].sort((a, b) => this.compareMealDates(a, b, this.descending() ? 'desc' : 'asc')),
    );
    protected readonly dayLoading = computed(() => this.mealData.isLoading() || this.requestedOverview() === undefined);

    protected readonly mealData = this.mealListFacade.mealData;
    protected readonly repeatSuggestion = injectDiaryRepeatSuggestion(() =>
        !this.isHistory() && this.isToday() && !this.dayLoading() && this.summary()?.mealCount === 0
            ? { day: this.selectedDay(), zone: this.zone(), recorded: this.datesWithMeals() }
            : undefined,
    );
    protected readonly errorKey = computed(
        () => this.mealListFacade.errorKey() ?? (this.routeWriteFailed() && !this.mealData.isLoading() ? 'ERRORS.LOAD_FAILED_TITLE' : null),
    );
    protected readonly favoriteTotalCount = this.mealListFacade.favoriteTotalCount;
    protected readonly favoriteLoadingIds = this.mealListFacade.favoriteLoadingIds;
    protected readonly isAiMealSaving = this.aiMealCreateFacade.isSaving;
    protected readonly aiMealClearToken = this.aiMealCreateFacade.clearToken;
    protected readonly plannedGroups = computed(() => {
        this.languageChange();
        return this.groupByDate(this.plannedMeals(), 'asc');
    });
    protected readonly groupedMeals = computed(() => {
        this.languageChange();
        return this.groupByDate(this.currentMeals(), 'desc');
    });
    protected readonly isPlannedOpen = signal(true);
    protected readonly isMobileView = this.viewportService.isMobile;
    protected readonly hasDateFilter = computed(() => {
        const dateRange = this.searchModel().dateRange;
        return (dateRange?.start !== null && dateRange?.start !== undefined) || (dateRange?.end !== null && dateRange?.end !== undefined);
    });
    protected readonly hasStructuredFilters = computed(
        () =>
            this.searchModel().mealTypes.length > 0 ||
            this.searchModel().caloriesFrom !== null ||
            this.searchModel().caloriesTo !== null ||
            this.searchModel().hasImage !== null ||
            this.searchModel().hasAiSession !== null,
    );
    protected readonly activeFilterChips = computed(() => {
        this.languageChange();
        const model = this.searchModel();
        return mealFilterChips(
            { ...model, dateRange: null, mealTypes: model.mealTypes.length === 1 ? [] : model.mealTypes },
            key => this.translateService.instant(key),
            resolveAppLocale(this.translateService.getCurrentLang()),
        );
    });
    protected readonly hasActiveFilters = computed(
        () => this.hasDateFilter() || this.hasStructuredFilters() || Boolean(this.searchModel().search),
    );
    protected readonly onlyDateFilter = computed(
        () => this.hasDateFilter() && !this.hasStructuredFilters() && !Boolean(this.searchModel().search),
    );
    protected readonly emptyState = computed<MealListEmptyState | null>(() => {
        if (this.mealData.items().length > 0) {
            return null;
        }

        return this.isHistory() && this.hasActiveFilters() ? 'no-results' : 'empty';
    });
    protected readonly currentPageIndex = this.mealListFacade.currentPageIndex;
    private readonly requestedOverview = signal<MealOverviewRequest | undefined>(undefined);
    private readonly overview = rxResource({
        params: this.requestedOverview,
        stream: ({ params: { page, filters, initial } }) => {
            const overview = initial
                ? this.mealListFacade.loadInitialOverview(filters, page)
                : this.mealListFacade.loadMeals(page, filters);
            return overview.pipe(
                tap(() => {
                    this.syncResolvedPage(page);
                }),
                defaultIfEmpty(void 0),
            );
        },
    });
    private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');
    private readonly routeQuery = computed(() =>
        readMealListQuery(
            convertToParamMap({
                page: this.page() ?? null,
                view: this.view(),
                search: this.search(),
                dateFrom: this.dateFrom() ?? null,
                dateTo: this.dateTo() ?? null,
                mealTypes: this.mealTypes() ?? [],
                caloriesFrom: this.caloriesFrom() ?? null,
                caloriesTo: this.caloriesTo() ?? null,
                hasImage: this.hasImage() ?? null,
                hasAiSession: this.hasAiSession() ?? null,
            }),
        ),
    );

    public constructor() {
        this.diaryTasks.bind(computed(() => (this.isHistory() ? undefined : this.selectedDate())));
        this.routeWrites
            .pipe(
                switchMap(({ query, replaceUrl }) =>
                    from(this.routeState.writeAsync(query, replaceUrl)).pipe(
                        catchError(() => {
                            this.routeWriteFailed.set(true);
                            return EMPTY;
                        }),
                    ),
                ),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe();
        connectDevelopmentScreen({
            kind: 'meal-diary',
            read: () => ({
                filterFields: MEAL_DIARY_QUERY_FIELDS,
                filters: writeMealListQuery({ ...this.searchModel(), page: this.currentPageIndex() + 1 }),
                page: this.currentPageIndex() + 1,
                totalItems: this.mealData.totalItems,
                items: this.mealData.items().map(meal => ({ id: meal.id, date: meal.date })),
                loading: this.mealData.isLoading(),
                error: this.errorKey(),
            }),
            setFiltersAsync: async filters => {
                await this.routeState.writeAsync(readMealListQuery(convertToParamMap(devQuery(filters, MEAL_DIARY_QUERY_FIELDS))));
            },
            openEntityAsync: async id => {
                if (!this.mealData.items().some(meal => meal.id === id)) {
                    throw new DevelopmentToolError('ID is not in the current diary list.');
                }
                this.rememberEditorOrigin();
                await this.navigationService.navigateToMealEditAsync(id);
            },
        });
        const developmentTools = inject(MEAL_DEVELOPMENT_TOOLS, { optional: true });
        if (developmentTools !== null) {
            this.destroyRef.onDestroy(
                developmentTools.attach({
                    read: () => {
                        const range = this.searchModel().dateRange;
                        return {
                            kind: 'meal-diary',
                            dateFrom: range?.start === null || range?.start === undefined ? null : formatDateInputValue(range.start),
                            dateTo: range?.end === null || range?.end === undefined ? null : formatDateInputValue(range.end),
                            loading: this.mealData.isLoading(),
                            visibleMealCount: this.mealData.items().length,
                            errorKey: this.errorKey(),
                        };
                    },
                }),
            );
        }
        this.mealListFacade.restorePage(this.routeState.initial.page);
        this.routeState.bind(this.routeQuery);
        this.routeState.changes
            .pipe(
                filter(query => mealListQueryKey(query) !== this.activeQueryKey),
                tap(query => {
                    this.activeQueryKey = mealListQueryKey(query);
                    this.searchModel.set(query);
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(query => {
                this.requestOverview(query.page);
            });
        // An immediate overview result can normalize the URL before navigation finishes.
        this.requestOverview(this.currentPageIndex() + 1, true);
        this.observeDiaryChanges();
        this.restoreDiaryHistory();
    }

    private restoreDiaryHistory(): void {
        const origin = readDiaryHistory(this.location.getState());
        if (origin !== undefined) {
            this.historyQuery = readMealListQuery(convertToParamMap(origin.diaryQuery));
            this.historyScroll = origin.diaryScroll;
            if (this.isHistory()) {
                this.pendingScroll.set(origin.diaryScroll);
            }
        }
        afterRenderEffect(() => {
            const top = this.pendingScroll();
            if (top > 0 && this.isHistory() && this.mealData.state().status === 'success') {
                this.container().nativeElement.closest('.fd-root__viewport')?.scrollTo({ top, behavior: 'instant' });
                this.pendingScroll.set(0);
            }
        });
    }

    private currentScroll(): number {
        return this.container().nativeElement.closest('.fd-root__viewport')?.scrollTop ?? 0;
    }

    protected rememberEditorOrigin(): void {
        const state = this.location.getState();
        const fromHistory = this.isHistory();
        const query = fromHistory ? { ...this.searchModel(), history: true, page: this.requestedPage } : this.historyQuery;
        if (query === null && readDiaryHistory(state) === undefined) {
            return;
        }
        this.location.replaceState(this.location.path(true), '', {
            ...(isRecord(state) ? state : {}),
            diaryQuery: query === null ? undefined : writeMealListQuery(query),
            diaryScroll: fromHistory ? this.currentScroll() : this.historyScroll,
            diaryReturnToDay: !fromHistory,
        });
    }

    private observeDiaryChanges(): void {
        const searchDelay = 250;
        this.searchRequests.pipe(debounceTime(searchDelay), takeUntilDestroyed(this.destroyRef)).subscribe(value => {
            if (!this.isHistory() || value === this.searchModel().search) {
                return;
            }
            this.searchModel.update(m => ({ ...m, search: value, history: true }));
            this.requestOverview(1, false, true);
        });
        let day = this.selectedDate(),
            zone = this.zone();
        effect(() => {
            const version = this.mealListFacade.version(),
                current = this.selectedDate(),
                newZone = this.zone();
            untracked(() => {
                const refresh =
                    version !== this.mealListFacade.lastRequestedVersion ||
                    (newZone !== zone && this.requestedOverview()?.filters.timeZoneId !== newZone) ||
                    (day !== current && this.requestedOverview()?.filters.diaryDate !== current && !this.isHistory());
                day = current;
                zone = newZone;
                if (refresh) {
                    this.requestOverview(this.requestedPage, true);
                }
            });
        });
    }

    protected async openFavoritesAsync(): Promise<void> {
        const { MealFavoritesPickerComponent } = await import('../../dialogs/meal-favorites-picker/meal-favorites-picker');
        if (this.destroyRef.destroyed) {
            return;
        }
        const picker = this.fdDialogService.open(MealFavoritesPickerComponent, {
            preset: 'list',
            size: 'md',
            data: {
                initialMealType: mealTypeForClock(profileInputFields(new Date(), this.zone()).time),
                remove: (favorite: FavoriteMeal) => this.mealListFacade.removeFavoriteRequest(favorite),
                restore: (favorite: FavoriteMeal) => this.mealListFacade.restoreFavoriteRequest(favorite),
                repeat: (favorite: FavoriteMeal, mealType: string, refresh: () => void) =>
                    this.mealListFacade.repeatMeal(
                        favorite,
                        { date: utcInstant(profileMealInstant(this.selectedDay(), this.zone()).toISOString()), mealType },
                        this.structuredFilters,
                        refresh,
                    ),
            },
        });
        const unregisterClose = this.destroyRef.onDestroy(() => {
            picker.close();
        });
        picker
            .afterClosed()
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (!this.destroyRef.destroyed) {
                        unregisterClose();
                    }
                }),
            )
            .subscribe(added => {
                if (added === true) {
                    this.scrollToTop();
                }
            });
    }

    protected togglePlanned(): void {
        this.isPlannedOpen.update(v => !v);
    }

    protected onMealFavoriteToggle(meal: Meal): void {
        this.mealListFacade.toggleMealFavorite(meal);
    }

    protected onMealCreated(): void {
        this.scrollToTop();
        this.reloadCurrentPage();
    }

    protected onAiMealCreateRequested(result: AiInputBarResult): void {
        const origin = this.requestedOverview();
        this.aiMealCreateFacade
            .createFromAiResult(result)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(meal => {
                // The facade refreshes the active view even when the user has moved on.
                if (meal !== null && this.requestedOverview() === origin) {
                    this.afterSaved(new Date(meal.date));
                }
            });
    }

    protected onPageChange(pageIndex: number): void {
        this.scrollToTop();
        this.requestOverview(pageIndex + 1);
    }

    protected retryLoad(): void {
        if (this.mealData.isLoading()) {
            return;
        }
        this.requestOverview(this.requestedPage, true);
    }

    protected async openMealDetailsAsync(meal: Meal): Promise<void> {
        this.rememberEditorOrigin();
        const page = this.currentPageIndex() + 1;
        const changed = await firstValueFrom(
            from(this.mealListFacade.handleMealDetailsAsync(meal, this.structuredFilters, this.repeatDay())).pipe(
                takeUntil(this.routeWrites),
                takeUntilDestroyed(this.destroyRef),
            ),
            { defaultValue: false },
        );
        if (changed) {
            this.diaryTasks.refresh();
            const when = this.mealListFacade.repeatedAt();
            if (when !== null) {
                this.mealListFacade.repeatedAt.set(null);
                this.afterSaved(new Date(when));
                return;
            }
            this.syncResolvedPage(page);
            this.scrollToTop();
        }
    }

    protected async goToMealAddAsync(type?: string, day = this.selectedDay()): Promise<void> {
        this.rememberEditorOrigin();
        const instant = this.calendar() === null ? undefined : profileMealInstant(day, this.zone());
        await this.navigationService.navigateToMealAddAsync(type, { day, instant });
    }
    private repeatDay(): Date {
        return this.isHistory() ? (this.lastDay ?? this.today()) : this.selectedDay();
    }
    private repeatSourceDate(fromHistory: Date | undefined, target: Date): string {
        if (fromHistory !== undefined) {
            return formatDateInputValue(fromHistory);
        }
        return this.repeatSuggestion()?.sourceDate ?? formatDateInputValue(shiftDay(target, -1));
    }
    protected async openRepeatDayAsync(fromHistory: Date | undefined): Promise<void> {
        const target = this.repeatDay();
        const sourceDate = this.repeatSourceDate(fromHistory, target);
        const targetDate = formatDateInputValue(target);
        const profileZone = this.mealListFacade.profileZone();
        const visibleGroup =
            fromHistory === undefined
                ? undefined
                : [...this.plannedGroups(), ...this.groupedMeals()].find(group => formatDateInputValue(group.date) === sourceDate);
        const data: MealRepeatDayDialogData = {
            sourceDate,
            filteredSource: visibleGroup?.summary !== undefined && visibleGroup.items.length < visibleGroup.summary.mealCount,
            targetDate: sourceDate === targetDate ? '' : targetDate,
            timeZoneId: profileZone !== undefined && profileZone !== null && this.calendar() !== null ? profileZone : this.zone(),
            today: formatDateInputValue(this.today()),
        };
        const { MealRepeatDayDialogComponent } = await import('../../dialogs/meal-repeat-day-dialog/meal-repeat-day-dialog');
        if (this.destroyRef.destroyed) {
            return;
        }
        const dialog = this.fdDialogService.open<
            InstanceType<typeof MealRepeatDayDialogComponent>,
            MealRepeatDayDialogData,
            MealRepeatDayResult
        >(MealRepeatDayDialogComponent, { preset: 'form', size: 'md', data });
        const release = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                release();
                const date = parseLocalDateInputValue(result?.targetDate);
                if (date !== null) {
                    this.selectDay(date, true);
                    this.scrollToTop();
                }
            });
    }
    protected async repeatAsync(meal: Meal): Promise<void> {
        const success = await this.mealListFacade.openRepeatAsync(meal, this.repeatDay(), this.structuredFilters);
        const when = this.mealListFacade.repeatedAt();
        if (success && when !== null && !this.destroyRef.destroyed) {
            this.mealListFacade.repeatedAt.set(null);
            this.afterSaved(new Date(when));
        }
    }
    private afterSaved(instant: Date): void {
        this.selectDay(calendarDay(instant, this.calendar()), true);
        this.scrollToTop();
    }
    protected switchView(view: string): void {
        if (view === 'history') {
            this.lastDay = this.selectedDay();
            const today = this.today();
            this.searchModel.set(
                this.historyQuery ?? {
                    ...emptyMealFilters(),
                    history: true,
                    dateRange: { start: shiftDay(today, -DAYS_BEFORE_TODAY), end: today },
                },
            );
            this.pendingScroll.set(this.historyScroll);
            this.requestOverview(this.historyQuery?.page ?? 1);
        } else {
            this.selectDay(this.lastDay ?? this.today());
        }
    }
    protected selectDay(day: Date, initial = false): void {
        if (this.isHistory()) {
            this.historyQuery = { ...this.searchModel(), history: true, page: this.requestedPage };
            this.historyScroll = this.currentScroll();
        }
        this.lastDay = day;
        this.searchModel.set({ ...emptyMealFilters(), dateRange: { start: day, end: day } });
        this.requestOverview(1, initial);
    }
    protected queueSearch(value: string): void {
        this.searchRequests.next(value);
    }
    protected setPeriod(days: number): void {
        const end = this.today();
        this.searchModel.update(m => ({ ...m, history: true, dateRange: days > 0 ? { start: shiftDay(end, 1 - days), end } : null }));
        this.requestOverview(1);
    }
    protected changeType(value: string): void {
        this.searchModel.update(m => ({ ...m, history: true, mealTypes: value.length > 0 ? [value] : [] }));
        this.requestOverview(1);
    }

    protected removeFilter(id: string): void {
        this.searchModel.update(model => removeMealFilter(model, id));
        this.requestOverview(1);
    }

    protected resetFilters(): void {
        this.searchRequests.next('');
        this.searchModel.set({ ...emptyMealFilters(), history: true });
        this.requestOverview(1);
    }

    protected openFilters(): void {
        const currentDateRange = this.searchModel().dateRange;
        const currentFilters = this.structuredFilters;

        this.fdDialogService
            .open<MealListFiltersDialogComponent, MealListStructuredFilters, MealListFiltersDialogResult | null>(
                MealListFiltersDialogComponent,
                {
                    preset: 'form',
                    data: currentFilters,
                },
            )
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                this.applyFilterDialogResult(currentDateRange, currentFilters, result);
            });
    }

    protected startMealListTour(force = true): void {
        this.tourService.start(this.localizedTour.build(MEAL_LIST_TOUR), { force });
    }

    private applyFilterDialogResult(
        currentDateRange: FdUiDateRangeValue | null,
        currentFilters: MealListStructuredFilters,
        result: MealListFiltersDialogResult | null | undefined,
    ): void {
        if (result === null || result === undefined) {
            return;
        }

        const nextDateRange = result.dateRange ?? null;
        if (this.hasSameDateRange(currentDateRange, nextDateRange) && this.hasSameStructuredFilters(currentFilters, result)) {
            return;
        }

        this.searchModel.update(value => ({
            ...value,
            history: true,
            dateRange: nextDateRange,
            mealTypes: result.mealTypes,
            caloriesFrom: result.caloriesFrom,
            caloriesTo: result.caloriesTo,
            hasImage: result.hasImage,
            hasAiSession: result.hasAiSession,
        }));
        this.requestOverview(1);
    }

    private hasSameDateRange(left: FdUiDateRangeValue | null, right: FdUiDateRangeValue | null): boolean {
        return (
            this.getDateRangeTimestamp(left, 'start') === this.getDateRangeTimestamp(right, 'start') &&
            this.getDateRangeTimestamp(left, 'end') === this.getDateRangeTimestamp(right, 'end')
        );
    }

    private getDateRangeTimestamp(value: FdUiDateRangeValue | null, key: keyof FdUiDateRangeValue): number | null {
        return getDateTimestamp(value?.[key]);
    }

    protected scrollToTop(): void {
        scrollElementIntoView(this.container().nativeElement);
    }

    protected reloadCurrentPage(): void {
        this.requestOverview(this.currentPageIndex() + 1);
    }

    private requestOverview(page: number, initial = false, replace = false): void {
        this.requestedPage = page;
        const filters = this.structuredFilters;
        this.mealListFacade.noteOverviewRequested(page, filters);
        this.syncRoute(page, initial || replace);
        this.overview.set(undefined);
        this.requestedOverview.set({ page, filters, initial });
    }

    private get structuredFilters(): MealListStructuredFilters {
        const model = this.searchModel();
        return {
            history: model.history,
            search: model.search,
            timeZoneId: this.zone(),
            ...(!this.isHistory()
                ? { diaryDate: this.selectedDate(), stripStart: formatDateInputValue(diaryWeekStart(this.selectedDay())) }
                : {}),
            dateRange: model.dateRange,
            mealTypes: model.mealTypes,
            caloriesFrom: model.caloriesFrom,
            caloriesTo: model.caloriesTo,
            hasImage: model.hasImage,
            hasAiSession: model.hasAiSession,
        };
    }

    private syncRoute(page: number, replaceUrl = false): void {
        const query = { ...this.structuredFilters, page };
        this.activeQueryKey = mealListQueryKey(query);
        this.routeWriteFailed.set(false);
        this.routeWrites.next({ query, replaceUrl });
    }

    private syncResolvedPage(requestedPage: number): void {
        const resolvedPage = this.currentPageIndex() + 1;
        if (resolvedPage !== requestedPage && this.errorKey() === null) {
            this.requestedPage = resolvedPage;
            this.syncRoute(resolvedPage, true);
        }
    }

    private hasSameStructuredFilters(left: MealListStructuredFilters, right: MealListFiltersDialogResult): boolean {
        return (
            this.hasSameStringValues(left.mealTypes, right.mealTypes) &&
            left.caloriesFrom === right.caloriesFrom &&
            left.caloriesTo === right.caloriesTo &&
            left.hasImage === right.hasImage &&
            left.hasAiSession === right.hasAiSession
        );
    }

    private hasSameStringValues(left: string[], right: string[]): boolean {
        if (left.length !== right.length) {
            return false;
        }

        const leftValues = new Set(left);
        return right.every(value => leftValues.has(value));
    }

    private plannedMeals(): Meal[] {
        const today = this.todayStart();
        return this.mealData.items().filter(item => calendarDay(new Date(item.date), this.calendar()).getTime() > today);
    }

    private currentMeals(): Meal[] {
        const today = this.todayStart();
        return this.mealData.items().filter(item => calendarDay(new Date(item.date), this.calendar()).getTime() <= today);
    }

    private groupByDate(items: Meal[], sortDirection: 'asc' | 'desc'): MealDateGroupView[] {
        const buckets = new Map<string, MealDateGroupView>();

        for (const item of items) {
            const date = calendarDay(new Date(item.date), this.calendar());
            const key = formatDateInputValue(date);
            if (!buckets.has(key)) {
                const groupDate = normalizeStartOfLocalDay(date);
                const summary = this.mealListFacade.daySummaries().find(day => day.date === key);
                const format = new Intl.NumberFormat(resolveAppLocale(this.translateService.getCurrentLang()), {
                    maximumFractionDigits: 0,
                });
                const goal = summary?.calorieGoal;
                const totalCalories =
                    summary === undefined
                        ? undefined
                        : [summary.totalCalories, ...(goal === null || goal === undefined ? [] : [goal])]
                              .map(
                                  (n, i) =>
                                      (i === 0 && summary.unknownNutrients?.includes('caloriesPerBase') === true ? '≥' : '') +
                                      format.format(n),
                              )
                              .join(' / ');
                buckets.set(key, { date: groupDate, dateLabel: this.formatGroupDate(groupDate), totalCalories, summary, items: [] });
            }
            buckets.get(key)?.items.push(item);
        }

        const groups = Array.from(buckets.values());
        for (const group of groups) {
            group.items.sort((a, b) => this.compareMealDates(a, b, sortDirection));
        }

        return groups.sort((a, b) => {
            const diff = a.date.getTime() - b.date.getTime();
            return sortDirection === 'asc' ? diff : -diff;
        });
    }

    private compareMealDates(left: Meal, right: Meal, sortDirection: 'asc' | 'desc'): number {
        const diff = new Date(left.date).getTime() - new Date(right.date).getTime();
        return sortDirection === 'asc' ? diff : -diff;
    }

    private formatGroupDate(date: Date): string {
        const formatted = new Intl.DateTimeFormat(resolveAppLocale(this.translateService.getCurrentLang()), {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        })
            .formatToParts(date)
            .map(part => (part.type === 'literal' ? part.value.replace('г.', '') : part.value))
            .join('')
            .trim();
        const isToday = date.getTime() === this.todayStart();
        return isToday ? `${this.translateService.instant('MEAL_LIST.TODAY')} · ${formatted}` : formatted;
    }
}

type MealOverviewRequest = {
    page: number;
    filters: MealListStructuredFilters;
    initial: boolean;
};
