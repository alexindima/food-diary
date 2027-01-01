import { DOCUMENT, formatDate, NgTemplateOutlet } from '@angular/common';
import {
    afterNextRender,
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
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiFocusWhenDirective, FdUiHintDirective, FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDatePickerButtonComponent } from 'fd-ui-kit/date-picker-button/fd-ui-date-picker-button';
import { FdUiLoaderComponent } from 'fd-ui-kit/loader/fd-ui-loader';

import type { AiInputBarResult } from '../../../components/shared/ai-input-bar/ai-input-bar.types';
import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../components/shared/page-skeleton/page-skeleton';
import { WeeklyAnalysisOfferComponent } from '../../../components/shared/weekly-analysis-offer/weekly-analysis-offer';
import { DASHBOARD_LAYOUT_CONFIG } from '../../../config/runtime-ui.tokens';
import { NavigationService } from '../../../services/navigation.service';
import { type UnsavedChangesHandler, UnsavedChangesService } from '../../../services/unsaved-changes.service';
import { PasskeyOfferService } from '../../../shared/auth/passkey-offer.service';
import { devDay, devRecord } from '../../../shared/development/development-input';
import { connectDevelopmentScreen, DevelopmentToolError } from '../../../shared/development/development-tools';
import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { formatDateInputValue, parseDateValue } from '../../../shared/lib/local-date.utils';
import { calculateProfileCompleteness } from '../../../shared/lib/profile-completeness';
import { UserFacade } from '../../../shared/lib/user.facade';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { AiMealCreateFacade } from '../../meals/contracts/ai-meal-create';
import { DashboardPasskeyPromotionComponent } from '../components/dashboard-passkey-promotion/dashboard-passkey-promotion';
import { DashboardSetupCardComponent } from '../components/dashboard-setup-card/dashboard-setup-card';
import { DashboardFacade } from '../lib/dashboard.facade';
import { dashboardMealInstant, parseDashboardDate } from '../lib/dashboard-date.utils';
import { shouldPrioritizeDashboardFasting } from '../lib/dashboard-fasting-priority';
import { DashboardLayoutService } from '../lib/dashboard-layout.service';
import { DashboardLocalDayFacade } from '../lib/dashboard-local-day.facade';
import { trackMeasurementNavigation } from '../lib/dashboard-measurement-origin';
import { buildDaySummaryMeals } from '../lib/dashboard-nutrition.utils';
import { DashboardSetupFacade } from '../lib/dashboard-setup.facade';
import type { HydrationHistoryAction } from '../lib/hydration-history';
import type {
    DashboardBlockId,
    DashboardBlockState,
    DashboardBlockStateOptions,
    DashboardHeaderState,
    DashboardMealsPreviewState,
    DashboardSummaryData,
} from './dashboard-lib/dashboard-view.types';
import {
    buildDashboardBlockState,
    buildDashboardHeaderState,
    buildDashboardMealsPreviewState,
    isDashboardAsideBlock,
} from './dashboard-lib/dashboard-view-state.mapper';
import { DASHBOARD_WELCOME_TOUR } from './dashboard-lib/dashboard-welcome-tour';
import { DashboardAdviceBlockComponent } from './dashboard-sections/dashboard-advice-block/dashboard-advice-block';
import { DashboardCycleBlockComponent } from './dashboard-sections/dashboard-cycle-block/dashboard-cycle-block';
import { DashboardEditHintComponent } from './dashboard-sections/dashboard-edit-hint/dashboard-edit-hint';
import { DashboardFastingBlockComponent } from './dashboard-sections/dashboard-fasting-block/dashboard-fasting-block';
import { DashboardHydrationBlockComponent } from './dashboard-sections/dashboard-hydration-block/dashboard-hydration-block';
import { DashboardMealsBlockComponent } from './dashboard-sections/dashboard-meals-block/dashboard-meals-block';
import { DashboardNutritionBlockComponent } from './dashboard-sections/dashboard-nutrition-block/dashboard-nutrition-block';
import { DashboardQuickAddComponent } from './dashboard-sections/dashboard-quick-add/dashboard-quick-add';
import { DashboardSummaryBlockComponent } from './dashboard-sections/dashboard-summary-block/dashboard-summary-block';
import { DashboardTdeeBlockComponent } from './dashboard-sections/dashboard-tdee-block/dashboard-tdee-block';
import { DashboardTrendBlockComponent } from './dashboard-sections/dashboard-trend-block/dashboard-trend-block';

@Component({
    selector: 'fd-dashboard',
    imports: [
        FdUiPreventUnloadDirective,
        NgTemplateOutlet,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        FdPageContainerDirective,
        TranslatePipe,
        FdUiFocusWhenDirective,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiDatePickerButtonComponent,
        FdUiLoaderComponent,
        DashboardPasskeyPromotionComponent,
        WeeklyAnalysisOfferComponent,
        DashboardQuickAddComponent,
        DashboardSetupCardComponent,
        DashboardEditHintComponent,
        DashboardFastingBlockComponent,
        DashboardSummaryBlockComponent,
        DashboardNutritionBlockComponent,
        DashboardMealsBlockComponent,
        DashboardHydrationBlockComponent,
        DashboardCycleBlockComponent,
        DashboardTrendBlockComponent,
        DashboardTdeeBlockComponent,
        DashboardAdviceBlockComponent,
    ],
    templateUrl: './dashboard.html',
    styleUrl: './dashboard.scss',
    providers: [AiMealCreateFacade, DashboardLayoutService, DashboardLocalDayFacade, DashboardFacade, DashboardSetupFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'dashboard-host',
        '[style.--dashboard-motion-state]': "motionActive() ? 'running' : 'paused'",
        '(window:blur)': 'motionActive.set(false)',
        '(window:focus)': 'syncMotion()',
        '(document:visibilitychange)': 'syncMotion()',
    },
})
export class DashboardComponent {
    private readonly document = inject(DOCUMENT);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly navigationService = inject(NavigationService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translateService = inject(TranslateService);
    private readonly unsavedChangesService = inject(UnsavedChangesService);
    protected readonly isMobile = inject(ViewportService).isMobile;
    private readonly aiMealCreateFacade = inject(AiMealCreateFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly userFacade = inject(UserFacade);
    private readonly passkeyCandidate = inject(PasskeyOfferService).candidate;
    protected readonly facade = inject(DashboardFacade);
    protected readonly layout = inject(DashboardLayoutService);
    private readonly layoutConfig = inject(DASHBOARD_LAYOUT_CONFIG);
    protected readonly setup = inject(DashboardSetupFacade);
    protected readonly motionActive = signal(false);

    public readonly intent = input<string>();
    private readonly quickAdd = viewChild(DashboardQuickAddComponent);
    public readonly date = input<string | null, string | string[] | undefined>(null, {
        transform: value => (Array.isArray(value) ? value[0] : value) ?? null,
    });
    private readonly nextSetupStep = computed(() => {
        const user = this.userFacade.user();
        return calculateProfileCompleteness({
            birthDate: user?.birthDate,
            gender: user?.gender,
            heightCm: user?.heightCm,
            activityLevel: user?.activityLevel,
            weightKg: this.facade.latestWeight(),
        }).nextStep;
    });
    // Predict only the placeholder. Diary and weight data can supply an estimate without a full profile.
    protected readonly expectTdeeSetup = computed(() => {
        const next = this.nextSetupStep();
        return this.userFacade.user() !== null && next !== undefined && next.target !== 'weight';
    });
    protected readonly setupStep = computed(() => this.setup.resumeStep() ?? (this.nextSetupStep()?.target === 'weight' ? 2 : 1));
    protected readonly needsInitialSetup = computed(() => {
        return (
            this.userFacade.user() !== null &&
            this.facade.hasSnapshot() &&
            this.facade.isTodaySelected() &&
            !this.layout.isEditingLayout() &&
            this.userFacade.user()?.dashboardLayout?.setupHintDismissed !== true &&
            (this.nextSetupStep() !== undefined || this.setup.resumeStep() !== null)
        );
    });
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private readonly fastingPriorityOnOpen = signal<boolean | null>(null);

    private readonly dashboardRoot = viewChild.required<ElementRef<HTMLElement>>('dashboardRoot');
    private resizeObserver: ResizeObserver | null = null;

    protected readonly selectedDate = this.facade.selectedDate;
    protected readonly measurementDay = computed(() => formatDateInputValue(this.selectedDate()));
    protected readonly isTodaySelected = this.facade.isTodaySelected;
    protected readonly showQuickAdd = computed(() => this.isTodaySelected() && !this.layout.isEditingLayout());
    protected readonly snapshot = this.facade.snapshot;
    protected readonly isLoading = this.facade.isLoading;
    protected readonly loadError = this.facade.loadError;
    protected readonly canRenderSnapshot = computed(() => this.hasSnapshot() || this.loadError() === null);
    protected readonly isInitialLoading = computed(() => this.isLoading() && !this.hasSnapshot());
    private readonly loadingBlocks = computed(() => this.layout.loadingBlocks(this.userFacade.user()?.dashboardLayout ?? null));
    protected readonly hasSnapshot = this.facade.hasSnapshot;
    protected readonly canOfferWeeklyReview = computed(
        () =>
            this.hasSnapshot() &&
            !this.isLoading() &&
            this.userFacade.user() !== null &&
            this.loadError() === null &&
            !(this.showQuickAdd() && this.canOfferPasskey()) &&
            !this.needsInitialSetup() &&
            !this.layout.isEditingLayout() &&
            this.tourService.activeTour() === null,
    );
    protected readonly canOfferPasskey = computed(
        () =>
            this.passkeyCandidate() !== null &&
            this.userFacade.user() !== null &&
            this.hasSnapshot() &&
            !this.isLoading() &&
            this.loadError() === null &&
            !this.needsInitialSetup() &&
            this.tourService.activeTour() === null,
    );
    protected readonly meals = this.facade.meals;
    protected readonly weeklyConsumed = this.facade.weeklyConsumed;
    protected readonly weeklyCalories = computed(() => {
        const snapshot = this.snapshot();
        const points = this.facade.weeklyCalories();
        if (snapshot === null || points.length === 0 || snapshot.meals.total === 0) {
            return points;
        }
        const snapshotDay = formatDate(snapshot.date, 'yyyy-MM-dd', 'en');
        return points.map(point => (formatDate(point.date, 'yyyy-MM-dd', 'en') === snapshotDay ? { ...point, hasEntries: true } : point));
    });
    protected readonly nutrientGoals = computed(() => {
        const statistics = this.snapshot()?.statistics;
        return {
            proteins: statistics?.proteinGoal ?? null,
            fats: statistics?.fatGoal ?? null,
            carbs: statistics?.carbGoal ?? null,
            fiber: statistics?.fiberGoal ?? null,
        };
    });
    protected readonly nutritionInsight = this.facade.nutritionInsight;
    protected readonly hydration = this.facade.hydration;
    protected readonly lastHydrationUndo = this.facade.lastHydrationUndo;
    protected readonly dailyAdvice = this.facade.dailyAdvice;
    protected readonly isHydrationLoading = this.facade.isHydrationLoading;
    protected readonly isWeightTrendLoading = this.facade.isWeightTrendLoading;
    protected readonly isWaistTrendLoading = this.facade.isWaistTrendLoading;
    protected readonly isAdviceLoading = this.facade.isAdviceLoading;
    protected readonly cycle = this.facade.cycle;
    protected readonly isCycleLoading = this.facade.isCycleLoading;
    protected readonly tdeeInsight = this.facade.displayedTdeeInsight;
    protected readonly weightTrend = this.facade.weightTrend;
    protected readonly latestWeightDate = this.facade.latestWeightDate;
    protected readonly desiredWeightKg = this.facade.desiredWeightKg;
    protected readonly waistTrend = this.facade.waistTrend;
    protected readonly latestWaistDate = this.facade.latestWaistDate;
    protected readonly desiredWaistCm = this.facade.desiredWaistCm;
    protected readonly nutrientBars = this.facade.nutrientBars;
    protected readonly mealRingData = this.facade.mealRingData;
    protected readonly mealPreviewEntries = this.facade.mealPreviewEntries;
    protected readonly placeholderIcon = this.facade.placeholderIcon;
    protected readonly placeholderLabel = this.facade.placeholderLabel;
    protected readonly fastingIsActive = this.facade.fastingIsActive;
    protected readonly fastingCurrentSession = this.facade.currentFastingSession;
    protected readonly fastingFirst = computed(() => this.isTodaySelected() && this.fastingPriorityOnOpen() === true);
    protected readonly isAiMealSaving = this.aiMealCreateFacade.isSaving;
    protected readonly aiMealClearTokens = {
        quickAdd: signal(0),
        slots: signal(0),
    };
    protected readonly shouldRenderFastingWidget = computed(() => {
        if (this.layout.isEditingLayout()) {
            return this.layout.shouldRenderBlock('fasting');
        }

        return this.isTodaySelected() && this.layout.isBlockVisible('fasting') && this.fastingIsActive();
    });
    protected readonly showDashboardAside = computed(
        () =>
            this.layout.isEditingLayout() ||
            (this.isInitialLoading() ? this.loadingBlocks() : this.layout.visibleBlocks()).some(
                block => isDashboardAsideBlock(block) && (block !== 'cycle' || !this.cycleHidden()),
            ),
    );
    protected readonly compactEditor = signal(false);
    protected readonly editSaveActionLabel = computed(() => {
        this.languageChange();
        return this.translateService.instant(this.layout.hasLayoutChanges() ? 'DASHBOARD.SETTINGS.SAVE' : 'DASHBOARD.SETTINGS.DONE');
    });
    protected readonly dashboardHeaderState = computed<DashboardHeaderState>(() => {
        this.languageChange();
        const isToday = this.isTodaySelected();
        const selectedDateLabel = this.formatSelectedDate();

        return buildDashboardHeaderState(isToday, selectedDateLabel);
    });
    protected readonly hydrationPlacement = computed(() => {
        if (!this.isMobile() || !this.isTodaySelected()) {
            return 'aside';
        }
        return this.fastingFirst() && this.shouldRenderFastingWidget() ? 'after-fasting' : 'after-summary';
    });
    protected readonly calendarLocale = computed(() => {
        this.languageChange();
        return resolveTranslateLanguage(this.translateService);
    });
    protected readonly dashboardTitle = computed(() => {
        const headerState = this.dashboardHeaderState();
        const titleKey = this.isMobile() ? headerState.compactTitleKey : headerState.fullTitleKey;

        return this.translateService.instant(titleKey, headerState.titleParams ?? undefined);
    });
    protected readonly dashboardSubtitle = computed(() => {
        const locale = this.calendarLocale();
        const options: Intl.DateTimeFormatOptions = this.isTodaySelected()
            ? { weekday: 'long', day: 'numeric', month: 'long' }
            : { weekday: 'long' };
        const date = new Intl.DateTimeFormat(locale, options).format(this.selectedDate());
        return date.charAt(0).toLocaleUpperCase(locale) + date.slice(1);
    });
    protected readonly mealsPreviewState = computed<DashboardMealsPreviewState>(() =>
        buildDashboardMealsPreviewState(this.isTodaySelected()),
    );
    protected readonly hydrationCardState = computed(() => {
        const hydration = this.hydration();

        return {
            ownerId: this.userFacade.user()?.id ?? null,
            day: calendarDate(formatDateInputValue(this.selectedDate())),
            total: hydration?.totalMl ?? 0,
            goal: hydration?.goalMl ?? null,
            history: this.facade.hydrationHistory(),
        };
    });
    protected readonly cycleHidden = this.facade.cycleHidden;
    protected readonly cycleCardState = computed(() => {
        const cycle = this.cycle();

        return {
            cycle,
            predictions: cycle?.predictions ?? null,
        };
    });
    protected readonly dashboardSummaryData = computed<DashboardSummaryData>(() => {
        this.languageChange();
        const snapshot = this.snapshot();
        return {
            ...this.mealRingData(),
            // The previous snapshot remains visible while a different day is loading.
            dayKey: formatDateInputValue(parseDateValue(snapshot?.date) ?? this.selectedDate()),
            mealCount: snapshot?.meals.total ?? 0,
            meals: buildDaySummaryMeals(snapshot?.meals.items ?? [], resolveTranslateLanguage(this.translateService), key =>
                this.translateService.instant(key),
            ),
        };
    });
    protected readonly dashboardBlockStates = computed<Record<DashboardBlockId, DashboardBlockState & { shouldRender: boolean }>>(() => {
        this.languageChange();
        const initialLoading = this.isInitialLoading();
        const editing = !initialLoading && this.layout.isEditingLayout();

        const stateFor = (
            blockId: DashboardBlockId,
            options: DashboardBlockStateOptions,
        ): DashboardBlockState & { shouldRender: boolean } => ({
            ...this.buildDashboardBlockState(blockId, editing, options),
            initialLoading,
            shouldRender: initialLoading ? this.loadingBlocks().includes(blockId) : this.layout.shouldRenderBlock(blockId),
        });

        return {
            fasting: stateFor('fasting', {
                editingLabelKey: 'FASTING.TITLE',
                editingHintKey: 'DASHBOARD.FASTING_EDIT_HINT',
                defaultLabelKey: 'FASTING.TITLE',
            }),
            summary: stateFor('summary', {
                locked: true,
                editingLabelKey: 'DASHBOARD.DAY_SUMMARY.TITLE',
                editingHintKey: 'DASHBOARD.SETTINGS.LOCKED',
            }),
            meals: stateFor('meals', { editingLabelKey: 'DASHBOARD.MEALS_TITLE' }),
            nutrition: stateFor('nutrition', { editingLabelKey: 'NUTRITION_TREND.TITLE' }),
            hydration: stateFor('hydration', { editingLabelKey: 'HYDRATION_CARD.TITLE' }),
            cycle: stateFor('cycle', { editingLabelKey: 'CYCLE_CARD.TITLE' }),
            weight: stateFor('weight', {
                defaultLabelKey: 'WEIGHT_CARD.TITLE',
                editingLabelKey: 'WEIGHT_CARD.TITLE',
            }),
            waist: stateFor('waist', { defaultLabelKey: 'WAIST_CARD.TITLE', editingLabelKey: 'WAIST_CARD.TITLE' }),
            tdee: stateFor('tdee', { editingLabelKey: 'TDEE_CARD.TITLE' }),
            advice: stateFor('advice', { editingLabelKey: 'DASHBOARD.ADVICE_TITLE' }),
        };
    });

    public constructor() {
        trackMeasurementNavigation(this.dashboardRoot, this.hasSnapshot, () => this.quickAdd()?.saveDraft());
        const setDateAsync = async (dateInput: unknown): Promise<void> => {
            const date = devDay(devRecord(dateInput, ['date'])['date']);
            const rawDate: unknown = this.route.snapshot.queryParams['date'];
            const currentDates = Array.isArray(rawDate) ? rawDate : [rawDate];
            if (currentDates.length === 1 && currentDates[0] === date) {
                return;
            }
            if (!(await this.navigateDashboardDateAsync(date))) {
                throw new DevelopmentToolError('Dashboard date navigation was cancelled.');
            }
        };
        connectDevelopmentScreen({
            kind: 'dashboard',
            isDirty: () => this.layout.hasLayoutChanges(),
            read: () => ({
                date: formatDateInputValue(this.facade.selectedDate()),
                loading: this.facade.isLoading(),
                error: this.facade.loadError(),
                provenance: this.facade.requestProvenance(),
                appliedPeriod:
                    this.facade.snapshot() === null
                        ? null
                        : { dateFrom: this.facade.snapshot()?.date, dateTo: this.facade.snapshot()?.dateTo },
                calories: this.facade.todayCalories(),
            }),
            setFiltersAsync: setDateAsync,
        });
        if (this.userFacade.user() === null) {
            this.userFacade.getInfoSilently().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
        }
        effect(() => {
            if (this.fastingPriorityOnOpen() !== null || !this.isTodaySelected() || !this.hasSnapshot() || this.isLoading()) {
                return;
            }
            this.fastingPriorityOnOpen.set(shouldPrioritizeDashboardFasting(this.fastingCurrentSession(), Date.now()));
        });
        effect(() => {
            const date = parseDashboardDate(this.date()) ?? undefined;
            untracked(() => {
                this.facade.initialize(date);
                this.facade.setSelectedDate(date);
            });
        });
        afterRenderEffect(() => {
            const quickAdd = this.quickAdd();
            if (quickAdd !== undefined && this.intent() === 'log-meal') {
                untracked(() => {
                    quickAdd.focus();
                    void this.router.navigate([], {
                        relativeTo: this.route,
                        queryParams: { intent: null },
                        queryParamsHandling: 'merge',
                        replaceUrl: true,
                    });
                });
            }
        });
        afterNextRender(() => {
            this.syncMotion();
            this.observeDashboardWidth();
        });
        const handler: UnsavedChangesHandler = {
            hasChanges: () => this.layout.hasLayoutChanges(),
            save: this.layout.saveAsync.bind(this.layout),
            discard: () => {
                this.layout.discard();
            },
        };
        this.unsavedChangesService.register(handler);
        this.destroyRef.onDestroy(() => {
            this.unsavedChangesService.clear(handler);
        });
    }

    protected changeDashboardDate(value: Date | null): void {
        if (value === null) {
            return;
        }

        void this.navigateDashboardDateAsync(formatDate(value, 'yyyy-MM-dd', 'en'));
    }

    protected async navigateDashboardDateAsync(date: string | null): Promise<boolean> {
        return this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { date },
            queryParamsHandling: 'merge',
        });
    }

    protected async openWeightHistoryAsync(): Promise<void> {
        await this.navigationService.navigateToWeightHistoryAsync();
    }

    protected async openInitialSetupAsync(): Promise<void> {
        if (this.needsInitialSetup()) {
            await this.setup.openAsync(this.setupStep(), formatDateInputValue(this.selectedDate()), this.snapshot()?.weight.latest ?? null);
        }
    }

    protected async openCycleTrackingAsync(): Promise<void> {
        await this.navigationService.navigateToCycleTrackingAsync();
    }

    protected async openGoalsAsync(): Promise<void> {
        await this.navigationService.navigateToGoalsAsync();
    }

    protected async openProfileAsync(): Promise<void> {
        await this.navigationService.navigateToProfileAsync();
    }

    protected startDashboardWelcomeTour(force = true): void {
        if (this.layout.isEditingLayout()) {
            return;
        }

        this.tourService.start(this.localizedTour.build(DASHBOARD_WELCOME_TOUR), { force });
    }

    protected async addMealAsync(mealType?: string | null): Promise<void> {
        const instant = dashboardMealInstant(this.selectedDate(), this.facade.timeZoneId());
        await this.navigationService.navigateToMealAddAsync(mealType ?? undefined, { manual: true, day: this.selectedDate(), instant });
    }

    protected async manageMealsAsync(): Promise<void> {
        await this.navigationService.navigateToMealListAsync(this.selectedDate());
    }

    protected onMealCreated(): void {
        this.facade.reload(false);
    }

    protected onAiMealCreateRequested(result: AiInputBarResult, source: keyof typeof this.aiMealClearTokens): void {
        this.aiMealCreateFacade
            .createFromAiResult(result)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(meal => {
                if (meal !== null) {
                    this.aiMealClearTokens[source].update(token => token + 1);
                    this.onMealCreated();
                }
            });
    }

    protected async openMealAsync(meal: { id: string }): Promise<void> {
        const target = await this.facade.openMealDetailsAsync(meal.id);
        if (target !== undefined && !this.destroyRef.destroyed) {
            await this.navigateDashboardDateAsync(formatDateInputValue(target));
        }
    }

    protected addHydration(amount: number): void {
        this.facade.addHydration(amount);
    }

    protected onHydrationHistoryAction(action: HydrationHistoryAction): void {
        this.facade.changeHydrationEntry(action);
    }

    protected applyTdeeGoal(target: number): void {
        this.facade.applyTdeeGoal(target);
    }

    protected openFastingPage(): void {
        if (this.layout.isEditingLayout()) {
            this.layout.toggleBlock('fasting');
            return;
        }

        void this.navigationService.navigateToFastingAsync();
    }

    protected syncMotion(): void {
        this.motionActive.set(this.document.visibilityState === 'visible' && this.document.hasFocus());
    }

    private observeDashboardWidth(): void {
        const element = this.dashboardRoot().nativeElement;

        const updateWidth = (width: number): void => {
            if (width > 0) {
                this.compactEditor.set(width <= this.layoutConfig.mobileBreakpointPx);
            }
        };

        updateWidth(element.getBoundingClientRect().width);

        if (typeof ResizeObserver === 'undefined') {
            return;
        }

        this.resizeObserver = new ResizeObserver(entries => {
            for (const entry of entries) {
                updateWidth(entry.contentRect.width);
            }
        });

        this.resizeObserver.observe(element);
        this.destroyRef.onDestroy(() => this.resizeObserver?.disconnect());
    }

    protected onMealFavoriteToggle(id: string): void {
        this.facade.toggleMealFavorite(entityId<'meal'>(id));
    }

    private formatSelectedDate(): string {
        return formatDate(this.selectedDate(), 'd MMMM y', resolveTranslateLanguage(this.translateService));
    }

    private buildDashboardBlockState(
        blockId: DashboardBlockId,
        editing: boolean,
        options: DashboardBlockStateOptions,
    ): DashboardBlockState {
        return buildDashboardBlockState({
            blockId,
            editing,
            compact: editing && this.compactEditor(),
            ariaDescription: editing && options.editingHintKey !== undefined ? this.translateService.instant(options.editingHintKey) : null,
            isVisible: this.layout.isBlockVisible(blockId),
            canToggle: this.layout.canToggleBlock(blockId),
            ariaLabel: this.resolveDashboardBlockAriaLabel(editing, options),
            stateOptions: options,
        });
    }

    private resolveDashboardBlockAriaLabel(editing: boolean, options: DashboardBlockStateOptions): string | null {
        const ariaLabelKey = editing ? options.editingLabelKey : options.defaultLabelKey;
        return ariaLabelKey === undefined ? null : this.translateService.instant(ariaLabelKey);
    }
}
