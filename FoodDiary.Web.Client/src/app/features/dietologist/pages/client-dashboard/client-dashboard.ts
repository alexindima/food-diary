import { HttpStatusCode } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, maxLength, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCheckboxComponent, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiConfirmDialogComponent, type FdUiConfirmDialogData } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import {
    catchError,
    defaultIfEmpty,
    distinctUntilChanged,
    filter,
    finalize,
    firstValueFrom,
    forkJoin,
    map,
    type Observable,
    of,
    Subject,
    switchMap,
    takeUntil,
    tap,
} from 'rxjs';

import { ClientTaskListComponent } from '../../../../components/shared/client-task-list/client-task-list';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MEAL_TYPE_OPTIONS, type MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { withoutSetItem } from '../../../../shared/lib/without-set-item';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type {
    ClientSummary,
    ClientTask,
    DietologistClientGoals,
    DietologistRecommendation,
    RecommendationTemplate,
} from '../../../../shared/models/dietologist.data';
import type { RecommendationId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { RecommendationThreadComponent } from '../../../recommendations/contracts/recommendation-thread';
import { getClientTitle } from '../../lib/client-title';
import { createClientValueFormatting } from '../../lib/client-value-formatting';
import { DietologistFacade } from '../../lib/dietologist.facade';
import type { DietologistDashboardSnapshot } from '../../lib/dietologist-dashboard.data';
import {
    buildBodyTiles,
    buildClientDashboardSections,
    buildClientProfileChips,
    buildClientProfileDetails,
    buildFastingView,
    buildGoalTiles,
    buildHydrationView,
    buildMealViews,
    buildNutritionTiles,
    buildRecommendationViews,
    buildWaistView,
    buildWeightView,
    type ClientBodyMeasurementView,
    type ClientDashboardSection,
    type ClientFastingView,
    type ClientHydrationView,
    type ClientMealView,
    type ClientMetricTile,
    type ClientProfileDetail,
    type ClientRecommendationView,
} from './client-dashboard-lib/client-dashboard.mapper';
import { connectClientDashboardScreen } from './client-dashboard-lib/client-dashboard-development';
import {
    clientTaskRequest,
    RECOMMENDATION_MAX_LENGTH,
    type RecommendationFormModel,
    recommendationLinkOptions,
    TASK_DETAILS_MAX_LENGTH,
    TASK_TITLE_MAX_LENGTH,
    type TaskFormModel,
} from './client-dashboard-lib/client-dashboard-forms';
import {
    addDays,
    type CalendarDay,
    type DashboardPeriod,
    type DateFilterFormModel,
    getSelectedPeriodLength,
    getSelectedPeriodValue,
    parsePeriod,
    recentPeriod,
    toCalendarPeriod,
    toLocalDate,
} from './client-dashboard-lib/client-dashboard-period';
import { appendClientMealPage } from './client-dashboard-lib/client-meal-pages';
import { ClientDashboardTemplatesComponent } from './client-dashboard-templates';
import { CLIENT_DASHBOARD_TOUR } from './client-dashboard-tour';
import { ClientDashboardFastingCardComponent } from './components/client-dashboard-fasting-card';
import { ClientDashboardHeaderComponent } from './components/client-dashboard-header';
import { ClientDashboardHydrationCardComponent } from './components/client-dashboard-hydration-card';
import { ClientDashboardMealsCardComponent } from './components/client-dashboard-meals-card';
import { ClientDashboardMetricListComponent } from './components/client-dashboard-metric-list';
import { ClientDashboardNoticesComponent } from './components/client-dashboard-notices';
import { ClientDashboardSummaryCardComponent } from './components/client-dashboard-summary-card';
import { type ClientTaskMealData, ClientTaskMealDialogComponent } from './components/client-task-meal-dialog';

const TEMPLATE_NAME_MAX_LENGTH = 120;
const CLIENT_DASHBOARD_TREND_DAYS = 14;
const DEFAULT_PERIOD_DAYS = 7;
const PERIOD_PRESET_DAYS = {
    week: 7,
    twoWeeks: 14,
    month: 30,
} as const;

type ClientDashboardDetails = {
    goals: DietologistClientGoals | null;
    recommendations: DietologistRecommendation[];
    tasks: ClientTask[];
    templates: RecommendationTemplate[];
};

type DashboardRequest = { clientId: ClientSummary['userId']; period: DashboardPeriod<CalendarDay> };

@Component({
    selector: 'fd-client-dashboard',
    imports: [
        ClientTaskListComponent,
        ClientDashboardTemplatesComponent,
        UserDateTimePipe,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiDateInputComponent,
        FdUiInputComponent,
        FdUiCheckboxComponent,
        FdUiSelectComponent,
        FdUiTextareaComponent,
        ClientDashboardHeaderComponent,
        ClientDashboardNoticesComponent,
        ClientDashboardMetricListComponent,
        ClientDashboardMealsCardComponent,
        ClientDashboardSummaryCardComponent,
        ClientDashboardHydrationCardComponent,
        ClientDashboardFastingCardComponent,
        RecommendationThreadComponent,
    ],
    templateUrl: './client-dashboard.html',
    styleUrl: './client-dashboard.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardComponent {
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly dietologistFacade = inject(DietologistFacade);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly measurements = inject(MeasurementSystemService);

    public readonly recommendationId = input<string | null, string | string[] | undefined>(null, {
        transform: value => (Array.isArray(value) ? value[0] : value) ?? null,
    });

    protected readonly locale = injectCurrentLanguage();
    private readonly templateNameInput = viewChild<FdUiInputComponent>('templateNameInput');
    private readonly clientChanged = new Subject<void>();
    private readonly dashboardPeriodChanged = new Subject<void>();
    private clientRevision = 0;
    private loadedMealPage = 1;

    protected readonly periodPresetDays = PERIOD_PRESET_DAYS;
    protected readonly client = signal<ClientSummary | null>(null);
    protected readonly goals = signal<DietologistClientGoals | null>(null);
    protected readonly recommendations = signal<DietologistRecommendation[]>([]);
    protected readonly recommendationTemplates = signal<RecommendationTemplate[]>([]);
    protected readonly tasks = signal<ClientTask[]>([]);
    protected readonly loading = signal(true);
    protected readonly loadingMoreMeals = signal(false);
    protected readonly moreMealsError = signal(false);
    protected readonly savingRecommendation = signal(false);
    protected readonly disconnecting = signal(false);
    protected readonly savingTemplate = signal(false);
    protected readonly archivingTemplateIds = signal<ReadonlySet<RecommendationTemplate['id']>>(new Set());
    protected readonly savingTask = signal(false);
    protected readonly changingTaskIds = signal<ReadonlySet<string>>(new Set<string>());
    protected readonly openDiscussionId = linkedSignal(this.recommendationId);
    protected readonly error = computed(() =>
        this.clientResource.error() === undefined ? null : 'DIETOLOGIST.CLIENT_DASHBOARD.LOAD_ERROR',
    );
    private readonly supportingSectionFailed = signal(false);
    private readonly selectedPeriod = signal(toCalendarPeriod(recentPeriod(DEFAULT_PERIOD_DAYS)));
    private readonly dashboardRequest = computed((): DashboardRequest | undefined => {
        const client = this.client();
        return client !== null && this.shouldLoadDietologistDashboardSnapshot(client)
            ? { clientId: client.userId, period: this.selectedPeriod() }
            : undefined;
    });
    private readonly dashboardResource = rxResource<DietologistDashboardSnapshot | null, DashboardRequest | undefined>({
        defaultValue: null,
        params: this.dashboardRequest,
        stream: ({ params }) => this.loadDietologistDashboardSnapshot(params),
    });
    protected readonly dashboard = linkedSignal({
        source: this.dashboardResource.snapshot,
        computation: (snapshot, previous): DietologistDashboardSnapshot | null => {
            if (snapshot.status === 'loading' || snapshot.status === 'reloading') {
                return previous?.value ?? null;
            }
            return snapshot.status === 'resolved' || snapshot.status === 'local' ? snapshot.value : null;
        },
    });
    protected readonly detailsLoading = this.dashboardResource.isLoading;
    private readonly settledDashboard = toObservable(this.detailsLoading).pipe(filter(() => !this.detailsLoading()));
    protected readonly sectionLoadError = computed(() =>
        this.supportingSectionFailed() || this.dashboardResource.error() !== undefined
            ? 'DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR'
            : null,
    );
    protected readonly selectedDateFrom = computed(() => formatDateInputValue(toLocalDate(this.selectedPeriod().dateFrom)));
    protected readonly selectedDateTo = computed(() => formatDateInputValue(toLocalDate(this.selectedPeriod().dateTo)));
    protected readonly dateFilterModel = signal<DateFilterFormModel>({
        dateFrom: this.selectedDateFrom(),
        dateTo: this.selectedDateTo(),
    });
    private readonly submitDateFilterFormAsync = async (): Promise<void> => {
        await this.applyDateFilterAsync();
    };
    protected readonly dateFilterForm = form(
        this.dateFilterModel,
        path => {
            required(path.dateFrom);
            required(path.dateTo);
            validate(path.dateTo, context => {
                const start = parseLocalDateInputValue(context.valueOf(path.dateFrom));
                const end = parseLocalDateInputValue(context.value());
                return start !== null && end !== null && start > end ? { kind: 'dateOrder' } : undefined;
            });
        },
        {
            submission: {
                action: this.submitDateFilterFormAsync,
            },
        },
    );
    protected readonly dateFilterRangeInvalid = computed(() =>
        this.dateFilterForm
            .dateTo()
            .errors()
            .some(error => error.kind === 'dateOrder'),
    );

    protected toggleDiscussion(recommendationId: string): void {
        this.openDiscussionId.update(current => (current === recommendationId ? null : recommendationId));
    }

    protected readonly recommendationModel = signal<RecommendationFormModel>({ text: '', templateName: '' });
    private readonly submitRecommendationFormAsync = async (): Promise<void> => {
        await this.submitRecommendationAsync();
    };
    protected readonly recommendationForm = form(
        this.recommendationModel,
        path => {
            required(path.text);
            maxLength(path.text, RECOMMENDATION_MAX_LENGTH);
            disabled(path.text, { when: () => this.savingRecommendation() || this.savingTemplate() });
            disabled(path.templateName, { when: () => this.savingTemplate() });
        },
        {
            submission: {
                action: this.submitRecommendationFormAsync,
            },
        },
    );
    protected readonly taskModel = signal<TaskFormModel>({ title: '', details: '', dueDate: '' });
    private readonly taskMeal = signal<{ type: MealTypeOption | null; photo: boolean }>({ type: null, photo: false });
    protected readonly mealRequirement = form(this.taskMeal, path => {
        disabled(path.type, { when: () => this.savingTask() });
        disabled(path.photo, { when: () => this.savingTask() });
    });
    protected readonly forDiary = computed(() => this.taskMeal().type !== null);
    protected readonly mealOptions = computed(() => {
        this.translateService.currentLang();
        return [
            { value: null, label: this.translateService.instant('CLIENT_TASKS.FORM.MANUAL') },
            ...MEAL_TYPE_OPTIONS.map(value => ({ value, label: this.translateService.instant(`MEAL_TYPES.${value}`) })),
        ];
    });
    protected readonly linkOptions = computed(() =>
        recommendationLinkOptions(this.recommendations(), this.locale(), this.translateService.instant('RECOMMENDATIONS.PLAN.NO_LINK')),
    );
    private readonly taskRecommendation = signal<RecommendationId | null>(null);
    protected readonly taskLink = form(this.taskRecommendation, path => {
        disabled(path, { when: () => this.savingTask() });
    });
    protected readonly templateNameTooLong = computed(
        () => this.recommendationModel().templateName.trim().length > TEMPLATE_NAME_MAX_LENGTH,
    );
    protected readonly templateAttempted = signal(false);
    protected readonly templateNameError = computed(() => {
        this.translateService.currentLang();
        if (this.templateNameTooLong()) {
            return this.translateService.instant('RECOMMENDATION_TEMPLATES.NAME_TOO_LONG');
        }
        if (this.templateAttempted() && this.recommendationModel().templateName.trim().length === 0) {
            return this.translateService.instant('FORM_ERRORS.REQUIRED');
        }
        return null;
    });
    protected readonly templateInvalid = computed(
        () =>
            this.savingRecommendation() ||
            this.savingTemplate() ||
            this.recommendationModel().templateName.trim().length === 0 ||
            this.recommendationModel().text.trim().length === 0 ||
            this.templateNameTooLong() ||
            this.recommendationForm().invalid(),
    );
    private readonly submitTaskFormAsync = async (): Promise<void> => {
        await this.submitTaskAsync();
    };
    protected readonly taskForm = form(
        this.taskModel,
        path => {
            required(path.title);
            validate(path.title, context => {
                const title = context.value();
                return title.length > 0 && title.trim().length === 0 ? { kind: 'required' } : undefined;
            });
            maxLength(path.title, TASK_TITLE_MAX_LENGTH);
            maxLength(path.details, TASK_DETAILS_MAX_LENGTH);
            required(path.dueDate, { when: () => this.forDiary() });
            disabled(path.title, { when: () => this.savingTask() });
            disabled(path.details, { when: () => this.savingTask() });
            disabled(path.dueDate, { when: () => this.savingTask() });
        },
        {
            submission: {
                action: this.submitTaskFormAsync,
            },
        },
    );
    protected readonly clientTitle = computed(() => {
        const client = this.client();
        if (client === null) {
            return this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.TITLE');
        }

        return getClientTitle(client) ?? this.translateService.instant('ATTENTION.UNNAMED_CLIENT');
    });
    private readonly valueFormatting = computed(() =>
        createClientValueFormatting(this.translateService.currentLang() ?? 'en', key => this.translateService.instant(key)),
    );
    protected readonly canRecommend = computed(() => {
        const client = this.client();
        return client !== null && Object.values(client.permissions).some(Boolean);
    });
    protected readonly recommendationDisabled = computed(
        () => !this.canRecommend() || this.savingRecommendation() || this.savingTemplate(),
    );
    protected readonly recommendationDisabledReason = computed(() => {
        this.translateService.currentLang();
        if (!this.canRecommend()) {
            return this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.PERMISSIONS_REQUIRED');
        }

        return null;
    });
    protected readonly profileChips = computed(() => {
        const client = this.client();
        return buildClientProfileChips(client, this.measurements.system(), this.valueFormatting()).map(value =>
            this.localizeProfileValue(value, client),
        );
    });
    protected readonly profileDetails = computed<ClientProfileDetail[]>(() => {
        const client = this.client();
        return buildClientProfileDetails(client, this.measurements.system(), this.valueFormatting()).map(detail => ({
            ...detail,
            value: this.localizeProfileValue(detail.value, client),
        }));
    });
    protected readonly visibleSections = computed<ClientDashboardSection[]>(() => {
        return buildClientDashboardSections(this.client());
    });
    protected readonly hasAnyPermission = computed(() => {
        return this.visibleSections().length > 0;
    });
    protected readonly hasPeriodFilterPermission = computed(() => {
        const client = this.client();
        return client !== null && this.shouldLoadDietologistDashboardSnapshot(client);
    });
    protected readonly nutritionTiles = computed<ClientMetricTile[]>(() =>
        this.client()?.permissions.shareStatistics === true ? buildNutritionTiles(this.dashboard(), this.valueFormatting()) : [],
    );
    protected readonly bodyTiles = computed<ClientMetricTile[]>(() =>
        buildBodyTiles(this.dashboard(), this.client()?.permissions, this.measurements.system(), this.valueFormatting()),
    );
    protected readonly goalTiles = computed<ClientMetricTile[]>(() =>
        buildGoalTiles(this.goals(), this.measurements.system(), this.valueFormatting()),
    );
    protected readonly mealItems = computed<ClientMealView[]>(() =>
        this.client()?.permissions.shareMeals === true
            ? buildMealViews(this.dashboard(), this.valueFormatting(), key => this.translateService.instant(key), this.locale())
            : [],
    );
    protected readonly weightSummary = computed<ClientBodyMeasurementView | null>(() =>
        this.client()?.permissions.shareWeight === true
            ? buildWeightView(this.dashboard(), this.measurements.system(), this.valueFormatting())
            : null,
    );
    protected readonly waistSummary = computed<ClientBodyMeasurementView | null>(() =>
        this.client()?.permissions.shareWaist === true
            ? buildWaistView(this.dashboard(), this.measurements.system(), this.valueFormatting())
            : null,
    );
    protected readonly hydrationSummary = computed<ClientHydrationView | null>(() =>
        this.client()?.permissions.shareHydration === true ? buildHydrationView(this.dashboard(), this.valueFormatting()) : null,
    );
    protected readonly fastingSummary = computed<ClientFastingView | null>(() =>
        this.client()?.permissions.shareFasting === true
            ? buildFastingView(this.dashboard(), this.valueFormatting(), key => this.translateService.instant(key))
            : null,
    );
    protected readonly recommendationItems = computed<ClientRecommendationView[]>(() => buildRecommendationViews(this.recommendations()));

    private readonly routeClientId = toSignal(
        this.route.paramMap.pipe(
            map(params => params.get('clientId')),
            distinctUntilChanged(),
            tap(() => {
                this.resetClientState();
            }),
        ),
        { requireSync: true },
    );
    private readonly clientResource = rxResource({
        params: () => ({ id: this.routeClientId() }),
        stream: ({ params }) => this.loadRouteClient(params.id).pipe(takeUntil(this.clientChanged), defaultIfEmpty(null)),
    });
    protected readonly sectionsLoading = computed(
        () => this.detailsLoading() || (this.client() !== null && this.clientResource.isLoading()),
    );

    public constructor() {
        connectClientDashboardScreen({
            client: this.client,
            dashboard: this.dashboard,
            loadedMealPage: () => this.loadedMealPage,
            loading: this.loading,
            loadingMoreMeals: this.loadingMoreMeals,
            moreMealsError: this.moreMealsError,
            sectionsLoading: this.sectionsLoading,
            detailsLoading: this.detailsLoading,
            error: () => this.error() ?? this.sectionLoadError(),
            selectedDateFrom: this.selectedDateFrom,
            selectedDateTo: this.selectedDateTo,
            recommendationForm: this.recommendationForm,
            taskForm: this.taskForm,
            isSaving: () => this.savingRecommendation() || this.savingTemplate() || this.savingTask(),
            canRecommend: this.canRecommend,
            recommendationDisabledReason: this.recommendationDisabledReason,
            applyPeriod: period => {
                this.applyPeriod(period);
            },
        });
    }

    private loadRouteClient(clientId: string | null): Observable<ClientDashboardDetails | null> {
        return this.dietologistFacade.getMyClients().pipe(
            switchMap(clients => {
                const found = clients.find(client => client.userId === clientId) ?? null;
                this.client.set(found);
                this.loading.set(false);
                if (found === null) {
                    return of(null);
                }
                return this.loadClientDetails(found);
            }),
            tap({
                error: () => {
                    this.loading.set(false);
                },
            }),
        );
    }

    private resetClientState(): void {
        this.clientRevision++;
        this.clientChanged.next();
        this.client.set(null);
        this.dashboard.set(null);
        this.goals.set(null);
        this.recommendations.set([]);
        this.tasks.set([]);
        this.recommendationTemplates.set([]);
        this.loading.set(true);
        this.loadingMoreMeals.set(false);
        this.moreMealsError.set(false);
        this.savingRecommendation.set(false);
        this.savingTask.set(false);
        this.savingTemplate.set(false);
        this.changingTaskIds.set(new Set());
        this.loadedMealPage = 1;
        this.supportingSectionFailed.set(false);
        this.openDiscussionId.set(this.recommendationId());
        this.recommendationForm().reset({ text: '', templateName: '' });
        this.taskForm().reset({ title: '', details: '', dueDate: '' });
        this.mealRequirement().reset({ type: null, photo: false });
        this.taskLink().reset(null);
    }

    private isCurrentClient(revision: number): boolean {
        return !this.destroyRef.destroyed && revision === this.clientRevision;
    }

    private isCurrentClientResult<T>(value: T, revision: number): value is NonNullable<T> {
        return value !== null && value !== undefined && this.isCurrentClient(revision);
    }

    protected goBack(): void {
        void this.router.navigate(['/dietologist']);
    }

    protected startClientDashboardTour(force = true): void {
        this.tourService.start(this.localizedTour.build(CLIENT_DASHBOARD_TOUR), { force });
    }

    protected applyDateFilter(): void {
        void this.applyDateFilterAsync();
    }

    private async applyDateFilterAsync(): Promise<void> {
        const client = this.client();
        const draft = this.dateFilterModel();
        const nextPeriod = parsePeriod(draft);
        const skipUnchangedPeriod = this.detailsLoading() || this.dashboard() !== null;
        if (
            client === null ||
            nextPeriod === null ||
            this.dateFilterForm().invalid() ||
            (skipUnchangedPeriod && draft.dateFrom === this.selectedDateFrom() && draft.dateTo === this.selectedDateTo())
        ) {
            this.dateFilterForm().markAsTouched();
            return;
        }

        this.selectPeriod(nextPeriod);
        await firstValueFrom(
            this.settledDashboard.pipe(
                takeUntil(this.dashboardPeriodChanged),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
            ),
            { defaultValue: false },
        );
    }

    protected showPreviousPeriod(): void {
        this.shiftSelectedPeriod(-getSelectedPeriodLength(this.selectedPeriod()));
    }

    protected showNextPeriod(): void {
        this.shiftSelectedPeriod(getSelectedPeriodLength(this.selectedPeriod()));
    }

    protected showRecentDays(days: number): void {
        this.applyPeriod(recentPeriod(days));
    }

    protected showToday(): void {
        this.showRecentDays(1);
    }

    protected openLinkedMeal(task: ClientTask): void {
        const client = this.client();
        const day = parseLocalDateInputValue(task.linkedMealDate ?? task.mealDate);
        if (
            day === null ||
            task.linkedMealId === null ||
            task.linkedMealId === undefined ||
            task.canViewMeals !== true ||
            client?.permissions.shareMeals !== true ||
            task.clientUserId !== client.userId ||
            task.status !== 'Completed'
        ) {
            return;
        }
        const ref = this.dialogService.open<ClientTaskMealDialogComponent, ClientTaskMealData, void>(ClientTaskMealDialogComponent, {
            size: 'sm',
            ariaLabel: this.translateService.instant('CLIENT_TASKS.OPEN_MEAL'),
            data: { clientId: client.userId, mealId: task.linkedMealId, day },
        });
        this.clientChanged.pipe(takeUntil(ref.afterClosed()), takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            ref.close();
        });
    }

    protected loadMoreMeals(): void {
        void this.loadMoreMealsAsync();
    }

    private async loadMoreMealsAsync(): Promise<void> {
        const client = this.client();
        const snapshot = this.dashboard();
        const request = this.dashboardRequest();
        if (client === null || snapshot === null || request === undefined || !this.canLoadMoreMeals(client, snapshot)) {
            return;
        }

        const nextPage = this.loadedMealPage + 1;
        this.loadingMoreMeals.set(true);
        this.moreMealsError.set(false);
        try {
            const result = await firstValueFrom(
                this.loadDietologistDashboardSnapshot(request, nextPage).pipe(
                    catchError(() => of(null)),
                    takeUntil(this.dashboardPeriodChanged),
                    takeUntil(this.clientChanged),
                    takeUntilDestroyed(this.destroyRef),
                ),
                { defaultValue: null },
            );
            if (this.destroyRef.destroyed || request !== this.dashboardRequest()) {
                return;
            }
            if (result === null) {
                this.moreMealsError.set(true);
                return;
            }

            this.dashboard.set(appendClientMealPage(snapshot, result));
            this.loadedMealPage = nextPage;
        } finally {
            if (!this.destroyRef.destroyed && request === this.dashboardRequest()) {
                this.loadingMoreMeals.set(false);
            }
        }
    }

    private canLoadMoreMeals(client: ClientSummary, snapshot: DietologistDashboardSnapshot): boolean {
        return (
            client.permissions.shareMeals &&
            snapshot.meals.items.length < snapshot.meals.total &&
            !this.detailsLoading() &&
            !this.loadingMoreMeals()
        );
    }

    protected submitRecommendation(): void {
        void this.submitRecommendationAsync();
    }

    protected useRecommendationTemplate(template: RecommendationTemplate): void {
        if (this.savingRecommendation() || this.savingTemplate()) {
            return;
        }
        this.recommendationModel.update(model => ({ ...model, text: template.text }));
    }

    private focusTemplateError(): void {
        if (this.recommendationModel().templateName.trim().length === 0 || this.templateNameTooLong()) {
            this.templateNameInput()?.focus();
        } else {
            focusFirstInvalidField(this.recommendationForm);
        }
    }

    protected createRecommendationTemplate(): void {
        if (this.savingTemplate() || this.savingRecommendation() || !this.canRecommend()) {
            return;
        }
        this.templateAttempted.set(true);
        this.recommendationForm().markAsTouched();
        const model = this.recommendationModel();
        const name = model.templateName.trim();
        const text = model.text.trim();
        if (this.templateInvalid()) {
            this.focusTemplateError();
            return;
        }

        this.savingTemplate.set(true);
        this.dietologistFacade
            .createRecommendationTemplate({ name, text })
            .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: template => {
                    this.recommendationTemplates.update(templates =>
                        [template, ...templates.filter(item => item.id !== template.id)].sort((left, right) =>
                            left.name.localeCompare(right.name),
                        ),
                    );
                    this.recommendationForm().reset({ ...this.recommendationModel(), templateName: '' });
                    this.templateAttempted.set(false);
                    this.savingTemplate.set(false);
                    this.toastService.success(this.translateService.instant('RECOMMENDATION_TEMPLATES.CREATED'));
                },
                error: () => {
                    this.savingTemplate.set(false);
                    this.toastService.error(this.translateService.instant('RECOMMENDATION_TEMPLATES.SAVE_ERROR'));
                },
            });
    }

    protected archiveRecommendationTemplate(template: RecommendationTemplate): void {
        const id = template.id;
        if (this.archivingTemplateIds().has(id)) {
            return;
        }

        this.archivingTemplateIds.update(ids => new Set(ids).add(id));
        this.dietologistFacade
            .archiveRecommendationTemplate(id)
            .pipe(
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.archivingTemplateIds.update(ids => {
                        const remaining = new Set(ids);
                        remaining.delete(id);
                        return remaining;
                    });
                }),
            )
            .subscribe({
                next: () => {
                    this.recommendationTemplates.update(templates => templates.filter(item => item.id !== id));
                },
                error: () => {
                    this.toastService.error(this.translateService.instant('RECOMMENDATION_TEMPLATES.ARCHIVE_ERROR'));
                },
            });
    }

    protected cancelTask(task: ClientTask): void {
        if (this.changingTaskIds().has(task.id)) {
            return;
        }

        this.changingTaskIds.update(ids => new Set(ids).add(task.id));
        this.dietologistFacade
            .cancelTask(task.id)
            .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: updated => {
                    this.tasks.update(tasks => tasks.map(item => (item.id === updated.id ? updated : item)));
                    this.changingTaskIds.update(ids => withoutSetItem(ids, task.id));
                },
                error: () => {
                    this.toastService.error(this.translateService.instant('CLIENT_TASKS.CHANGE_ERROR'));
                    this.changingTaskIds.update(ids => withoutSetItem(ids, task.id));
                },
            });
    }

    private async submitRecommendationAsync(): Promise<void> {
        const client = this.client();
        if (client === null || this.recommendationDisabled() || this.recommendationForm().invalid()) {
            this.recommendationForm().markAsTouched();
            return;
        }

        const text = this.recommendationModel().text.trim();
        if (text.length === 0) {
            this.recommendationModel.update(model => ({ ...model, text: '' }));
            this.recommendationForm().markAsTouched();
            return;
        }

        this.savingRecommendation.set(true);
        const revision = this.clientRevision;
        try {
            const recommendation = await firstValueFrom(
                this.dietologistFacade
                    .createRecommendation(client.userId, { text })
                    .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (!this.isCurrentClientResult(recommendation, revision)) {
                return;
            }
            this.recommendations.update(items => [recommendation, ...items.filter(item => item.id !== recommendation.id)]);
            this.recommendationForm().reset({ ...this.recommendationModel(), text: '' });
            this.savingRecommendation.set(false);
            this.toastService.success(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SENT'));
        } catch {
            if (!this.isCurrentClient(revision)) {
                return;
            }
            this.savingRecommendation.set(false);
            this.toastService.error(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SEND_ERROR'));
        }
    }

    private async submitTaskAsync(): Promise<void> {
        const client = this.client();
        if (client === null || this.taskForm().invalid() || this.savingTask()) {
            this.taskForm().markAsTouched();
            return;
        }

        const recommendationId = this.taskRecommendation();
        if (recommendationId !== null && !this.linkOptions().some(option => option.value === recommendationId)) {
            this.taskLink().reset(null);
            this.toastService.error(this.translateService.instant('CLIENT_TASKS.CREATE_ERROR'));
            return;
        }
        this.savingTask.set(true);
        const revision = this.clientRevision;
        try {
            const task = await firstValueFrom(
                this.dietologistFacade
                    .createTask(client.userId, clientTaskRequest(this.taskModel(), recommendationId, this.taskMeal()))
                    .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (!this.isCurrentClientResult(task, revision)) {
                return;
            }
            this.tasks.update(tasks => [task, ...tasks.filter(item => item.id !== task.id)]);
            this.taskForm().reset({ title: '', details: '', dueDate: '' });
            this.mealRequirement().reset({ type: null, photo: false });
            this.taskLink().reset(null);
            this.toastService.success(this.translateService.instant('CLIENT_TASKS.CREATED'));
        } catch {
            if (this.isCurrentClient(revision)) {
                this.toastService.error(this.translateService.instant('CLIENT_TASKS.CREATE_ERROR'));
            }
        } finally {
            if (this.isCurrentClient(revision)) {
                this.savingTask.set(false);
            }
        }
    }

    protected disconnectClient(): void {
        const client = this.client();
        if (client === null || this.disconnecting()) {
            return;
        }

        this.disconnecting.set(true);
        this.openDisconnectConfirmation()
            .pipe(
                filter(confirmed => confirmed === true),
                switchMap(() => this.dietologistFacade.disconnectClient(client.userId, client.invitationId)),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.disconnecting.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.toastService.info(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECTED'));
                    void this.router.navigate(['/dietologist']);
                },
                error: (error: unknown) => {
                    this.toastService.error(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_ERROR'));
                    if (typeof error === 'object' && error !== null && 'status' in error && error.status === HttpStatusCode.Conflict) {
                        void this.router.navigate(['/dietologist']);
                    }
                },
            });
    }

    private openDisconnectConfirmation(): Observable<boolean | undefined> {
        const dialogRef = this.dialogService.open<FdUiConfirmDialogComponent, FdUiConfirmDialogData, boolean>(FdUiConfirmDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_TITLE'),
                message: this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_MESSAGE'),
                confirmLabel: this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_CONFIRM'),
                cancelLabel: this.translateService.instant('COMMON.CANCEL'),
                danger: true,
            },
        });
        const closeDialog = (): void => {
            dialogRef.close();
        };
        const unregisterCleanup = this.destroyRef.onDestroy(closeDialog);
        const clientChange = this.clientChanged.subscribe(closeDialog);
        return dialogRef.afterClosed().pipe(
            finalize(() => {
                clientChange.unsubscribe();
                unregisterCleanup();
            }),
        );
    }

    private localizeProfileValue(value: string, client: ClientSummary | null): string {
        if (value === client?.activityLevel) {
            return this.translateService.instant(`USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.${value.toUpperCase()}`);
        }

        if (value === client?.gender) {
            const genderKey = value.toUpperCase() === 'MALE' ? 'M' : value.toUpperCase() === 'FEMALE' ? 'F' : value.toUpperCase();
            return this.translateService.instant(`USER_MANAGE.GENDER_OPTIONS.${genderKey}`);
        }

        return value;
    }

    private loadClientDetails(client: ClientSummary): Observable<ClientDashboardDetails> {
        return forkJoin({
            goals: client.permissions.shareGoals
                ? this.dietologistFacade.getClientGoals(client.userId).pipe(this.handleSectionLoadError<DietologistClientGoals, null>(null))
                : of(null),
            recommendations: this.dietologistFacade
                .getRecommendationsForClient(client.userId)
                .pipe(this.handleSectionLoadError<DietologistRecommendation[], DietologistRecommendation[]>([])),
            tasks: this.dietologistFacade
                .getTasksForClient(client.userId)
                .pipe(this.handleSectionLoadError<ClientTask[], ClientTask[]>([])),
            templates: this.dietologistFacade
                .searchRecommendationTemplates()
                .pipe(this.handleSectionLoadError<RecommendationTemplate[], RecommendationTemplate[]>([])),
        }).pipe(
            tap(result => {
                this.goals.set(result.goals);
                this.recommendations.update(items => this.mergeInitialItems(result.recommendations, items));
                this.tasks.update(items => this.mergeInitialItems(result.tasks, items));
                this.recommendationTemplates.update(items =>
                    this.mergeInitialItems(result.templates, items).sort((left, right) => left.name.localeCompare(right.name)),
                );
            }),
        );
    }

    private selectPeriod(period: DashboardPeriod<Date>): void {
        this.selectedPeriod.set(toCalendarPeriod(period));
        this.dashboardPeriodChanged.next();
        this.loadingMoreMeals.set(false);
        this.moreMealsError.set(false);
        this.loadedMealPage = 1;
    }

    private mergeInitialItems<T extends { id: string }>(loaded: T[], current: T[]): T[] {
        const currentIds = new Set(current.map(item => item.id));
        return [...current, ...loaded.filter(item => !currentIds.has(item.id))];
    }

    private loadDietologistDashboardSnapshot({ clientId, period }: DashboardRequest, page = 1): Observable<DietologistDashboardSnapshot> {
        return this.dietologistFacade.getClientDashboard(clientId, {
            dateFrom: toLocalDate(period.dateFrom),
            dateTo: toLocalDate(period.dateTo),
            page,
            locale: resolveTranslateLanguage(this.translateService),
            trendDays: CLIENT_DASHBOARD_TREND_DAYS,
        });
    }

    private shouldLoadDietologistDashboardSnapshot(client: ClientSummary): boolean {
        return (
            client.permissions.shareStatistics ||
            client.permissions.shareMeals ||
            client.permissions.shareWeight ||
            client.permissions.shareWaist ||
            client.permissions.shareHydration ||
            client.permissions.shareFasting
        );
    }

    private shiftSelectedPeriod(days: number): void {
        const { dateFrom, dateTo } = getSelectedPeriodValue(this.selectedPeriod());
        this.applyPeriod({ dateFrom: addDays(dateFrom, days), dateTo: addDays(dateTo, days) });
    }

    private applyPeriod(period: DashboardPeriod<Date>): void {
        this.dateFilterModel.set({ dateFrom: formatDateInputValue(period.dateFrom), dateTo: formatDateInputValue(period.dateTo) });
        this.selectPeriod(period);
    }

    private handleSectionLoadError<T, TFallback>(fallback: TFallback): (source: Observable<T>) => Observable<T | TFallback> {
        return source =>
            source.pipe(
                catchError(() => {
                    this.supportingSectionFailed.set(true);
                    return of(fallback);
                }),
            );
    }
}
