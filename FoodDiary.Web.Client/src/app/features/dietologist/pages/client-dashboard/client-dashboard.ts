import { NgTemplateOutlet } from '@angular/common';
import { HttpStatusCode } from '@angular/common/http';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    signal,
    type TemplateRef,
    untracked,
    viewChild,
} from '@angular/core';
import { rxResource, takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, maxLength, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiCheckboxComponent,
    FdUiHintDirective,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiConfirmDialogComponent, type FdUiConfirmDialogData } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective, focusFirstInvalidField } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';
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
    map,
    type Observable,
    of,
    Subject,
    switchMap,
    takeUntil,
    tap,
} from 'rxjs';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { MEAL_TYPE_OPTIONS, type MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { withoutSetItem } from '../../../../shared/lib/without-set-item';
import { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import type {
    ClientSummary,
    ClientTask,
    DietologistClientGoals,
    DietologistRecommendation,
    RecommendationComment,
    RecommendationTemplate,
} from '../../../../shared/models/dietologist.data';
import type { UtcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId, type MealId, type RecommendationCommentId, type RecommendationId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { RecommendationDraftsFacade, RecommendationsFacade } from '../../../recommendations/contracts/recommendation-thread';
import { getClientTitle } from '../../lib/client-title';
import { createClientValueFormatting } from '../../lib/client-value-formatting';
import { CLIENT_SECTION_PAGE_SIZE, DietologistFacade } from '../../lib/dietologist.facade';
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
import { ClientAccessSummaryComponent } from './components/client-access-summary';
import { ClientAdviceListComponent } from './components/client-advice-list';
import { ClientDashboardMealsCardComponent } from './components/client-dashboard-meals-card';
import { ClientLatestReplyComponent } from './components/client-latest-reply';
import { ClientOverviewComponent } from './components/client-overview';
import { ClientTaskListComponent } from './components/client-task-list';
import { ClientTasksPreviewComponent } from './components/client-tasks-preview';

const TASK_PREVIEW_LIMIT = 3;
const TEMPLATE_NAME_MAX_LENGTH = 120;
const CLIENT_DASHBOARD_TREND_DAYS = 14;
const DEFAULT_PERIOD_DAYS = 7;
const MAX_LINKED_MEAL_PAGES = 5;
const PERIOD_PRESET_DAYS = {
    week: 7,
    twoWeeks: 14,
    month: 30,
} as const;

type ClientTab = 'overview' | 'diary' | 'tasks' | 'recommendations';
type DashboardRequest = { clientId: ClientSummary['userId']; period: DashboardPeriod<CalendarDay>; comparePrevious: boolean };

@Component({
    selector: 'fd-client-dashboard',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        PageHeaderComponent,
        PageBodyComponent,
        ClientTaskListComponent,
        ClientAdviceListComponent,
        ClientOverviewComponent,
        ClientLatestReplyComponent,
        ClientTasksPreviewComponent,
        ClientAccessSummaryComponent,
        FdPageContainerDirective,
        NgTemplateOutlet,
        SkeletonComponent,
        PageSkeletonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiIconComponent,
        FdUiSegmentedToggleComponent,
        ClientDashboardTemplatesComponent,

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
        ClientDashboardMealsCardComponent,
    ],
    templateUrl: './client-dashboard.html',
    styleUrl: './client-dashboard.scss',
    providers: [RecommendationDraftsFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientDashboardComponent {
    private readonly discussions = inject(RecommendationsFacade);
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
    public readonly taskId = input<string | null, string | string[] | undefined>(null, {
        transform: value => (Array.isArray(value) ? value[0] : value) ?? null,
    });

    protected readonly locale = injectCurrentLanguage();
    private readonly templateNameInput = viewChild<FdUiInputComponent>('templateNameInput');
    private readonly clientChanged = new Subject<void>();
    private readonly dashboardPeriodChanged = new Subject<void>();
    private explicitPeriod = false;
    private clientRevision = 0;
    private loadedMealPage = 1;

    protected readonly periodPresetDays = PERIOD_PRESET_DAYS;
    protected readonly client = signal<ClientSummary | null>(null);
    protected readonly goals = signal<DietologistClientGoals | null>(null);
    protected readonly recommendations = signal<DietologistRecommendation[]>([]);
    protected readonly recommendationTemplates = signal<RecommendationTemplate[]>([]);
    protected readonly tasks = signal<ClientTask[]>([]);
    protected readonly loading = signal(true);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), this.client() !== null));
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
    protected readonly comparePrevious = signal(false);
    private readonly dashboardRequest = computed((): DashboardRequest | undefined => {
        const client = this.client();
        return client !== null && this.shouldLoadDietologistDashboardSnapshot(client)
            ? { clientId: client.userId, period: this.selectedPeriod(), comparePrevious: this.comparePrevious() }
            : undefined;
    });
    private readonly dashboardResource = rxResource<DietologistDashboardSnapshot | null, DashboardRequest | undefined>({
        defaultValue: null,
        params: this.dashboardRequest,
        stream: ({ params }) =>
            this.loadDietologistDashboardSnapshot(params).pipe(
                map(snapshot => {
                    if (params.comparePrevious && (snapshot.comparison ?? null) === null) {
                        throw new Error('Missing period comparison');
                    }
                    return snapshot;
                }),
            ),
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
                const dateFrom = context.valueOf(path.dateFrom);
                const dateTo = context.value();
                return dateFrom.length > 0 && dateTo.length > 0 && parsePeriod({ dateFrom, dateTo }) === null
                    ? { kind: 'dateRange' }
                    : undefined;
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
            .some(error => error.kind === 'dateRange'),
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

    private readonly editor = viewChild.required<TemplateRef<unknown>>('editor');
    private activeDialog: FdUiDialogRef | null = null;
    protected readonly initials = computed(() =>
        this.clientTitle()
            .trim()
            .split(/\s+/u)
            .slice(0, 2)
            .map(v => v[0])
            .join('')
            .toUpperCase(),
    );
    private ageLabel(person: ClientSummary): string | null {
        const birthday = parseLocalDateInputValue(person.birthDate ?? ''),
            today = parseLocalDateInputValue(person.calendarToday ?? '');
        if (birthday === null || today === null || birthday > today) {
            return null;
        }
        const years = today.getFullYear() - birthday.getFullYear();
        const anniversary = new Date(today.getFullYear(), birthday.getMonth(), birthday.getDate());
        return new Intl.NumberFormat(this.locale(), { style: 'unit', unit: 'year', unitDisplay: 'long' }).format(
            years - Number(today < anniversary),
        );
    }

    private zoneLabel(zone?: string | null): string | null {
        if (zone === null || zone === undefined) {
            return null;
        }
        try {
            return (
                new Intl.DateTimeFormat(this.locale(), { timeZone: zone, timeZoneName: 'shortOffset' })
                    .formatToParts()
                    .find(part => part.type === 'timeZoneName')?.value ?? null
            );
        } catch {
            return null;
        }
    }
    protected readonly bio = computed(() => {
        const person = this.client();
        if (person?.permissions.shareProfile !== true) {
            return '';
        }
        return [
            this.ageLabel(person),
            this.profileDetails().find(p => p.labelKey.endsWith('.HEIGHT') && p.value !== '-')?.value,
            this.zoneLabel(person.timeZoneId),
        ]
            .filter(Boolean)
            .join(' · ');
    });
    protected readonly linkedMealTitle = computed(
        () =>
            buildMealViews(this.diary(), this.valueFormatting(), key => this.translateService.instant(key), this.locale()).find(
                item => item.id === this.linkedMeal(),
            )?.title ?? this.translateService.instant('CLIENT_CARD.MEAL'),
    );
    protected readonly selectedDayLabel = computed(() => {
        const date = parseLocalDateInputValue(this.selectedDay());
        return date === null ? '' : new Intl.DateTimeFormat(this.locale(), { day: 'numeric', month: 'short' }).format(date);
    });
    protected readonly panel = signal<'task' | 'write' | 'period' | 'more'>('more');
    private readonly diaryShared = computed(() => this.client()?.permissions.shareMeals === true);
    protected readonly tab = linkedSignal<boolean, ClientTab>({
        source: this.diaryShared,
        computation: (shared, previous) => {
            const selected = previous?.value ?? 'overview';
            return !shared && selected === 'diary' ? 'overview' : selected;
        },
    });
    protected readonly selectedDay = signal('');
    protected readonly selectedMealId = signal<string | null>(null);
    protected readonly linkedMeal = signal<MealId | null>(null);
    protected readonly returnSection = signal<'tasks' | 'recommendations' | null>(null);
    protected readonly selectedTaskId = signal<string | null>(null);
    private loadedDiaryDay: string | null = null;
    protected readonly diary = signal<DietologistDashboardSnapshot | null>(null);
    protected readonly diaryLoading = signal(false);
    protected readonly diaryFailed = signal(false);
    protected readonly taskPage = signal(0);
    protected readonly advicePage = signal(0);
    protected readonly tasksBusy = signal(false);
    protected readonly adviceBusy = signal(false);
    protected readonly goalsBusy = signal(false);
    protected readonly moreTasks = signal(false);
    protected readonly moreAdvice = signal(false);
    protected readonly taskCount = signal({ open: 0, done: 0 });
    protected readonly tabs = computed(() => {
        this.locale();
        const entries: ClientTab[] = this.diaryShared()
            ? ['overview', 'diary', 'tasks', 'recommendations']
            : ['overview', 'tasks', 'recommendations'];
        const icons = { overview: 'dashboard', diary: 'menu_book', tasks: 'assignment', recommendations: 'chat_bubble_outline' };
        return entries.map(value => ({
            value,
            icon: icons[value],
            label: this.translateService.instant(`CLIENT_CARD.${value.toUpperCase()}`),
        }));
    });
    protected readonly hasNutrition = computed(() => {
        const permissions = this.client()?.permissions;
        return (
            permissions !== undefined &&
            (permissions.shareStatistics ||
                permissions.shareMeals ||
                permissions.shareWeight ||
                permissions.shareWaist ||
                permissions.shareGoals)
        );
    });
    private readonly overview = signal<Pick<ClientSummary, 'taskPreview' | 'latestReply'> | null>(null);
    protected readonly visibleTasks = computed(
        () =>
            this.overview()?.taskPreview ??
            this.tasks()
                .filter(item => item.status !== 'Cancelled')
                .slice(0, TASK_PREVIEW_LIMIT),
    );
    protected readonly latestReply = computed(() =>
        this.overview()?.latestReply !== undefined
            ? (this.overview()?.latestReply ?? null)
            : (this.recommendations()
                  .filter(
                      (item): item is DietologistRecommendation & { lastClientReplyAtUtc: UtcInstant } =>
                          Boolean(item.lastClientReplyAtUtc) && Boolean(item.lastClientReplyText),
                  )
                  .sort((a, b) => {
                      const priority = Number(b.hasUnreadReplies === true) - Number(a.hasUnreadReplies === true);
                      return priority !== 0 ? priority : b.lastClientReplyAtUtc.localeCompare(a.lastClientReplyAtUtc);
                  })[0] ?? null),
    );
    protected readonly selectedTopic = computed(() => this.recommendations().find(t => t.id === this.openDiscussionId()) ?? null);
    protected readonly selectedTask = computed(() => this.tasks().find(t => t.id === this.selectedTaskId()) ?? null);
    private readonly linkedPage = signal<{ topic: string; page: number; items: ClientTask[]; more: boolean } | null>(null);
    private readonly relatedRequest = new Subject<void>();
    private readonly tasksRequest = new Subject<void>();
    protected readonly relatedBusy = signal(false);
    protected readonly moreRelated = computed(() => this.linkedPage()?.more === true);
    protected readonly relatedTasks = computed(() => {
        const id = this.openDiscussionId();
        const local = this.tasks().filter(task => task.recommendationId === id);
        const page = this.linkedPage();
        return page?.topic === id ? this.mergeInitialItems(local, page.items) : local;
    });
    private readonly relatedTopic = computed(() =>
        this.tab() === 'recommendations' && (this.moreTasks() || this.taskPage() > 1) ? (this.selectedTopic()?.id ?? null) : null,
    );
    private readonly overviewRequest = new Subject<void>();
    protected readonly returnLabel = computed(() => {
        this.locale();
        const section = this.returnSection();
        return section === null
            ? null
            : this.translateService.instant(section === 'tasks' ? 'CLIENT_CARD.BACK_TASK' : 'CLIENT_CARD.BACK_REPLY');
    });
    private readonly dayChanged = new Subject<void>();
    private readonly detailRetry = new Subject<void>();
    private templatesRequested = false;
    private dayRevision = 0;

    private readonly topicRequest = new Subject<void>();
    private readonly draftMeals = new Map<string, RecommendationFormModel>();
    protected readonly confirmBusy = computed(() => this.savingTask() || this.savingRecommendation() || this.savingTemplate());

    private prepareAdvice(mealId?: string): boolean {
        if (mealId !== undefined && !this.canLink(mealId)) {
            return false;
        }
        const previous = this.linkedMeal() ?? '';
        const next = mealId ?? '';
        if (previous !== next) {
            this.draftMeals.set(previous, this.recommendationModel());
            this.recommendationForm().reset(this.draftMeals.get(next) ?? { text: '', templateName: '' });
            this.templateAttempted.set(false);
        }
        this.linkedMeal.set(mealId !== undefined ? entityId<'meal'>(mealId) : null);
        this.requestTemplates();
        return true;
    }

    private canLink(mealId: string): boolean {
        return this.client()?.permissions.shareMeals === true && this.diary()?.meals.items.some(meal => meal.id === mealId) === true;
    }
    protected openPanel(panel: 'task' | 'write' | 'period' | 'more', mealId?: string, recommendationId?: RecommendationId): void {
        if (this.activeDialog !== null || this.client() === null) {
            return;
        }
        this.panel.set(panel);
        if (panel === 'period') {
            this.dateFilterForm().reset({ dateFrom: this.selectedDateFrom(), dateTo: this.selectedDateTo() });
        }
        if (panel === 'write' && !this.prepareAdvice(mealId)) {
            return;
        }
        if (panel === 'task' && recommendationId !== undefined) {
            this.taskLink().reset(recommendationId);
        }
        const ref = this.dialogService.open(this.editor(), {
            size: panel === 'more' ? 'sm' : 'md',
            autoFocus: 'dialog',
            closePredicate: () => !this.confirmBusy(),
        });
        this.activeDialog = ref;
        ref.afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.activeDialog === ref) {
                    this.activeDialog = null;
                }
            });
    }
    protected closeEditor(): void {
        this.activeDialog?.close();
        this.activeDialog = null;
    }
    protected selectTab(tab: ClientTab): void {
        if (tab === 'diary') {
            this.openDay(this.selectedDay().length > 0 ? this.selectedDay() : this.selectedDateTo());
            return;
        }
        this.tab.set(tab);
        this.returnSection.set(null);
    }
    protected openDay(day: string, mealId: string | null = null, from: 'tasks' | 'recommendations' | null = null, followLink = true): void {
        const date = parseLocalDateInputValue(day);
        if (date === null || !this.diaryShared()) {
            return;
        }
        this.returnSection.set(from);
        if (day < this.selectedDateFrom() || day > this.selectedDateTo()) {
            const period = { dateFrom: addDays(date, 1 - DEFAULT_PERIOD_DAYS), dateTo: date };
            this.dashboard.set(null);
            this.selectedPeriod.set(toCalendarPeriod(period));
            this.dateFilterModel.set({ dateFrom: formatDateInputValue(period.dateFrom), dateTo: day });
            this.dashboardPeriodChanged.next();
        }
        this.tab.set('diary');
        this.selectedDay.set(day);
        this.selectedMealId.set(mealId);
        this.dayChanged.next();
        this.dayRevision++;
        if (this.loadedDiaryDay !== day) {
            this.diary.set(null);
            this.loadedMealPage = 1;
        }
        this.loadingMoreMeals.set(false);
        this.moreMealsError.set(false);
        this.diaryFailed.set(false);
        this.loadDayPage(1, followLink ? mealId : null);
    }
    protected loadMoreMeals(): void {
        const snapshot = this.diary();
        if (snapshot === null || this.diaryLoading() || this.loadingMoreMeals() || snapshot.meals.total <= snapshot.meals.items.length) {
            return;
        }
        this.loadDayPage(this.loadedMealPage + 1);
    }
    private loadDayPage(page: number, targetId: string | null = null): void {
        const client = this.client(),
            date = parseLocalDateInputValue(this.selectedDay());
        if (date === null || client?.permissions.shareMeals !== true) {
            return;
        }
        const generation = this.dayRevision;
        let received = false;
        const busy = page === 1 ? this.diaryLoading : this.loadingMoreMeals;
        busy.set(true);
        this.moreMealsError.set(false);
        this.readDayPage(client.userId, date, page)
            .pipe(
                takeUntil(this.dayChanged),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    if (generation === this.dayRevision) {
                        busy.set(false);
                        if (received && targetId !== null) {
                            this.findLinkedMeal(page, targetId);
                        }
                    }
                }),
            )
            .subscribe({
                next: result => {
                    received = this.acceptDayPage(result, page, targetId);
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        (page === 1 ? this.diaryFailed : this.moreMealsError).set(true);
                    }
                },
            });
    }
    private readDayPage(clientId: ClientSummary['userId'], date: Date, page: number): Observable<DietologistDashboardSnapshot> {
        return this.dietologistFacade.getClientDashboard(clientId, {
            dateFrom: date,
            dateTo: date,
            page,
            pageSize: 10,
            locale: resolveTranslateLanguage(this.translateService),
            trendDays: 1,
        });
    }

    private acceptDayPage(result: DietologistDashboardSnapshot, page: number, targetId: string | null): boolean {
        const previous = this.diary();
        if (previous !== null && page > 1) {
            const merged = appendClientMealPage(previous, result);
            if (merged === null) {
                this.dashboardResource.reload();
                this.loadedDiaryDay = null;
                this.openDay(this.selectedDay(), this.selectedMealId(), this.returnSection(), false);
                this.toastService.info(this.translateService.instant('CLIENT_CARD.CHANGED'));
                return false;
            }
            this.diary.set(merged);
            if (targetId === null) {
                this.dashboardResource.reload();
            }
        } else {
            this.loadedDiaryDay = this.selectedDay();
            this.diary.set(result);
        }
        this.loadedMealPage = page;
        return true;
    }

    private findLinkedMeal(page: number, targetId: string): void {
        const meals = this.diary()?.meals;
        if (
            meals !== undefined &&
            this.returnSection() !== null &&
            this.selectedMealId() === targetId &&
            page < MAX_LINKED_MEAL_PAGES &&
            meals.items.length < meals.total &&
            !meals.items.some(meal => meal.id === targetId)
        ) {
            this.loadDayPage(page + 1, targetId);
        }
    }
    protected returnFromDay(): void {
        this.tab.set(this.returnSection() ?? 'overview');
        this.returnSection.set(null);
    }
    protected showTopicMeal(topic: DietologistRecommendation): void {
        if (
            topic.linkedMealId === null ||
            topic.linkedMealId === undefined ||
            topic.linkedMealDate === null ||
            topic.linkedMealDate === undefined ||
            this.client()?.permissions.shareMeals !== true
        ) {
            return;
        }
        this.recommendations.update(current => this.mergeInitialItems([topic], current));
        this.openDiscussionId.set(topic.id);
        this.openDay(topic.linkedMealDate, topic.linkedMealId, 'recommendations');
    }
    protected openLinkedMeal(task: ClientTask): void {
        const client = this.client();
        const day = task.linkedMealDate ?? task.mealDate ?? '';
        if (client?.permissions.shareMeals !== true || task.clientUserId !== client.userId) {
            return;
        }
        if (task.linkedMealId === null || task.linkedMealId === undefined || task.canViewMeals !== true || task.status !== 'Completed') {
            return;
        }
        this.selectedTaskId.set(task.id);
        this.tasks.update(current => this.mergeInitialItems([task], current));
        this.openDay(day, task.linkedMealId, 'tasks');
    }
    protected loadRelated(): void {
        const client = this.client();
        const topic = this.relatedTopic();
        if (topic === null || client === null || this.relatedBusy()) {
            return;
        }
        const previous = this.linkedPage();
        const page = (previous?.page ?? 0) + 1;
        this.relatedBusy.set(true);
        this.dietologistFacade
            .getTasksForClient(client.userId, page, topic)
            .pipe(
                takeUntil(this.relatedRequest),
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.relatedBusy.set(false);
                }),
            )
            .subscribe({
                next: result => {
                    const matching = result.filter(task => task.recommendationId === topic);
                    this.linkedPage.set({
                        topic,
                        page,
                        items: this.mergeInitialItems(matching, previous?.items ?? []),
                        more: result.length === CLIENT_SECTION_PAGE_SIZE,
                    });
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    protected showTask(task: ClientTask): void {
        this.tasks.update(current =>
            current.some(item => item.id === task.id) ? current.map(item => (item.id === task.id ? task : item)) : [task, ...current],
        );
        this.tab.set('tasks');
        this.selectedTaskId.set(task.id);
    }

    private watchNotificationTask(): void {
        effect(() => {
            const client = this.client();
            const taskId = this.taskId();
            if (
                client !== null &&
                taskId !== null &&
                taskId.length > 0 &&
                this.routeClientId() === client.userId &&
                this.recommendationId() === null
            ) {
                untracked(() => {
                    this.openNotificationTask(client, taskId);
                });
            }
        });
    }

    private openNotificationTask(client: ClientSummary, id: string): void {
        this.selectTab('tasks');
        this.selectedTaskId.set(id);
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { taskId: null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
        this.dietologistFacade
            .getTasksForClient(client.userId, 1, undefined, entityId<'client-task'>(id))
            .pipe(
                takeUntil(this.tasksRequest),
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: items => {
                    if (this.selectedTaskId() !== id || this.client() !== client || this.tab() !== 'tasks') {
                        return;
                    }
                    const task = items.find(item => item.id === id && item.clientUserId === client.userId);
                    if (task === undefined) {
                        this.selectedTaskId.set(null);
                        this.toastService.info(this.translateService.instant('CLIENT_CARD.TASK_MISSING'));
                        return;
                    }
                    this.showTask(task);
                },
                error: (error: unknown) => {
                    if (this.selectedTaskId() === id && !this.accessLost(error)) {
                        this.selectedTaskId.set(null);
                        this.sectionFailure();
                    }
                },
            });
    }
    protected showDiscussion(id: string): void {
        this.tab.set('recommendations');
        this.openDiscussionId.set(id);
        this.loadMissingTopic(id);
    }

    private loadMissingTopic(id: string): void {
        this.topicRequest.next();
        const client = this.client();
        if (client === null || this.selectedTopic() !== null) {
            return;
        }
        this.dietologistFacade
            .getRecommendationsForClient(client.userId, 1, id)
            .pipe(
                takeUntil(this.topicRequest),
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: items => {
                    const selected = items.find(item => item.id === id);
                    if (selected !== undefined) {
                        this.recommendations.update(current => this.mergeInitialItems([selected], current));
                    } else {
                        this.toastService.info(this.translateService.instant('CLIENT_CARD.MISSING'));
                    }
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    protected markOpened(event: { recommendationId: RecommendationId; lastCommentId: RecommendationCommentId | null }): void {
        const topic = this.selectedTopic();
        const client = this.client();
        if (
            client === null ||
            topic === null ||
            (topic.hasUnreadReplies !== true && topic.lastCommentId === event.lastCommentId) ||
            topic.id !== event.recommendationId ||
            event.lastCommentId === null ||
            this.tab() !== 'recommendations'
        ) {
            return;
        }
        this.discussions
            .markAsRead(topic.id, event.lastCommentId)
            .pipe(
                catchError(() => of(undefined)),
                switchMap(() => this.dietologistFacade.getRecommendationsForClient(client.userId, 1, topic.id)),
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: items => {
                    const confirmed = items.find(item => item.id === topic.id);
                    if (confirmed === undefined) {
                        this.sectionFailure();
                        return;
                    }
                    this.recommendations.update(current => current.map(item => (item === topic ? confirmed : item)));
                    this.refreshOverview();
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    protected replied(comment: RecommendationComment): void {
        this.recommendations.update(items => {
            const topic = items.find(item => item.id === comment.recommendationId);
            if (topic?.dietologistUserId !== comment.authorUserId || topic.lastCommentId === comment.id) {
                return items;
            }
            return [
                {
                    ...topic,
                    lastCommentId: comment.id,
                    lastCommentAtUtc: comment.createdAtUtc,
                    lastCommentText: comment.text,
                    lastCommentAuthorUserId: comment.authorUserId,
                    commentCount: (topic.commentCount ?? 0) + 1,
                },
                ...items.filter(item => item.id !== topic.id),
            ];
        });
    }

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
        inject(RecommendationDraftsFacade)
            .detachedReplies.pipe(takeUntilDestroyed())
            .subscribe(comment => {
                this.replied(comment);
            });
        effect(() => {
            const id = this.relatedTopic();
            untracked(() => {
                this.relatedRequest.next();
                this.linkedPage.set(null);
                if (id !== null) {
                    this.loadRelated();
                }
            });
        });
        effect(() => {
            const client = this.client(),
                id = this.recommendationId();
            if (client !== null && id !== null && id.length > 0) {
                untracked(() => {
                    this.showDiscussion(id);
                });
            }
        });
        this.watchNotificationTask();
        effect(() => {
            const error = this.dashboardResource.error();
            if (error !== undefined) {
                untracked(() => {
                    if (!this.accessLost(error)) {
                        const comparing = this.comparePrevious();
                        this.comparePrevious.set(false);
                        this.toastService.error(
                            this.translateService.instant(
                                comparing ? 'CLIENT_PERIODS.LOAD_ERROR' : 'DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR',
                            ),
                        );
                    }
                });
            }
        });
        this.destroyRef.onDestroy(() => {
            this.closeEditor();
        });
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
                this.explicitPeriod = true;
                this.applyPeriod(period);
            },
        });
    }

    private loadRouteClient(clientId: string | null): Observable<ClientSummary | null> {
        const request: Observable<ClientSummary | null> =
            clientId !== null && clientId.length > 0 ? this.dietologistFacade.getClientProfile(entityId<'user'>(clientId)) : of(null);
        return request.pipe(
            catchError((error: unknown) => {
                if (this.denied(error)) {
                    return of(null);
                }
                throw error;
            }),
            tap({
                next: found => {
                    this.loading.set(false);
                    if (found === null) {
                        return;
                    }
                    this.client.set(found);
                    this.setOverview(found);
                    if (!this.explicitPeriod) {
                        this.showRecentDays(DEFAULT_PERIOD_DAYS);
                    }
                    this.loadClientDetails(found);
                    const section = this.route.snapshot.queryParamMap.get('section');
                    if (section === 'diary' && found.permissions.shareMeals) {
                        this.selectTab('diary');
                    } else if (section === 'tasks') {
                        this.selectTab('tasks');
                    }
                },
                error: () => {
                    this.loading.set(false);
                },
            }),
        );
    }
    private denied(error: unknown): boolean {
        return (
            typeof error === 'object' &&
            error !== null &&
            'status' in error &&
            (error.status === HttpStatusCode.Forbidden || error.status === HttpStatusCode.NotFound)
        );
    }
    private accessLost(error: unknown): boolean {
        if (!this.denied(error)) {
            return false;
        }
        this.resetClientState();
        this.loading.set(false);
        this.toastService.error(this.translateService.instant('CLIENT_CARD.REFRESH_ACCESS'));
        return true;
    }
    protected retry(): void {
        const current = this.client();
        if (current === null) {
            this.loading.set(true);
            this.clientResource.reload();
            return;
        }
        this.supportingSectionFailed.set(false);
        this.detailRetry.next();
        this.refreshOverview();
        if (this.client() !== current) {
            return;
        }
        this.linkedPage.set(null);
        this.taskPage.set(0);
        this.moreTasks.set(false);
        this.dashboardResource.reload();
        const missingTopic = this.selectedTopic() === null ? this.openDiscussionId() : null;
        this.loadClientDetails(current);
        if (missingTopic !== null) {
            this.loadMissingTopic(missingTopic);
        }
    }
    private resetClientState(): void {
        this.comparePrevious.set(false);
        this.explicitPeriod = false;
        this.clientRevision++;
        this.clientChanged.next();
        this.client.set(null);
        this.overview.set(null);
        this.linkedPage.set(null);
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
        this.closeEditor();
        this.templatesRequested = false;
        this.resetClientNavigation();
    }

    private resetClientNavigation(): void {
        this.dayRevision++;
        this.tab.set('overview');
        this.diary.set(null);
        this.diaryLoading.set(false);
        this.diaryFailed.set(false);
        this.selectedDay.set('');
        this.selectedTaskId.set(null);
        this.selectedMealId.set(null);
        this.linkedMeal.set(null);
        this.draftMeals.clear();
        this.returnSection.set(null);
        this.moreTasks.set(false);
        this.moreAdvice.set(false);
        this.taskPage.set(0);
        this.advicePage.set(0);
        this.changingTaskIds.set(new Set());
        this.loadedMealPage = 1;
        this.supportingSectionFailed.set(false);
        this.openDiscussionId.set(this.recommendationId());
        this.recommendationForm().reset({ text: '', templateName: '' });
        this.resetTaskForm();
    }

    private resetTaskForm(): void {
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
        const editor = this.activeDialog;
        await firstValueFrom(
            this.settledDashboard.pipe(
                takeUntil(this.dashboardPeriodChanged),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
            ),
            { defaultValue: false },
        );
        if (editor !== null && this.activeDialog === editor) {
            this.closeEditor();
        }
    }

    protected showPreviousPeriod(): void {
        this.shiftSelectedPeriod(-getSelectedPeriodLength(this.selectedPeriod()));
    }

    protected showNextPeriod(): void {
        this.shiftSelectedPeriod(getSelectedPeriodLength(this.selectedPeriod()));
    }

    protected showRecentDays(days: number): void {
        this.applyPeriod(recentPeriod(days, parseLocalDateInputValue(this.client()?.calendarToday ?? '') ?? new Date()));
        this.closeEditor();
    }

    protected showToday(): void {
        this.showRecentDays(1);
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

    private setOverview(profile: ClientSummary): void {
        this.taskCount.set({ open: profile.openTaskCount ?? 0, done: profile.completedTaskCount ?? 0 });
        this.overview.set({ taskPreview: profile.taskPreview, latestReply: profile.latestReply });
    }

    private refreshOverview(): void {
        this.overviewRequest.next();
        const client = this.client();
        if (client === null) {
            return;
        }
        this.dietologistFacade
            .getClientProfile(client.userId)
            .pipe(takeUntil(this.overviewRequest), takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: profile => {
                    const permissions = new Map(Object.entries(profile.permissions));
                    if (
                        profile.invitationId !== client.invitationId ||
                        Object.entries(client.permissions).some(([key, value]) => permissions.get(key) !== value)
                    ) {
                        this.resetClientState();
                        this.clientResource.reload();
                        return;
                    }
                    this.setOverview(profile);
                },
                error: (failure: unknown) => {
                    if (!this.accessLost(failure)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    private taskChanged(task: ClientTask): void {
        const created = task.status === 'Open';
        this.taskCount.update(value => ({ ...value, open: Math.max(0, value.open + (created ? 1 : -1)) }));
        const overview = this.overview();
        if (overview?.taskPreview !== undefined) {
            const remaining = overview.taskPreview.filter(item => item.id !== task.id);
            this.overview.set({ ...overview, taskPreview: created ? [task, ...remaining].slice(0, TASK_PREVIEW_LIMIT) : remaining });
            this.refreshOverview();
        }
    }

    protected cancelTask(task: ClientTask): void {
        if (
            this.changingTaskIds().has(task.id) ||
            task.clientUserId !== this.client()?.userId ||
            task.status !== 'Open' ||
            task.canChangeStatus === false
        ) {
            return;
        }
        this.changingTaskIds.update(ids => new Set(ids).add(task.id));
        this.openDisconnectConfirmation(task)
            .pipe(
                filter(confirmed => confirmed === true),
                switchMap(() => this.dietologistFacade.cancelTask(task.id, task.statusChangedAtUtc)),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.changingTaskIds.update(ids => withoutSetItem(ids, task.id));
                }),
            )
            .subscribe({
                next: updated => {
                    this.tasks.update(tasks => tasks.map(item => (item.id === updated.id ? updated : item)));
                    this.taskChanged(updated);
                    this.toastService.success(this.translateService.instant('CLIENT_CARD.CANCELLED'));
                },
                error: (error: unknown) => {
                    this.handleTaskConflict(error);
                },
            });
    }
    private handleTaskConflict(error: unknown): void {
        if (this.accessLost(error)) {
            return;
        }
        if (typeof error === 'object' && error !== null && 'status' in error && error.status === HttpStatusCode.Conflict) {
            this.tasksRequest.next();
            this.taskPage.set(0);
            this.moreTasks.set(false);
            this.tasks.set([]);
            this.selectedTaskId.set(null);
            this.loadTasks(1);
            this.refreshOverview();
            this.toastService.info(this.translateService.instant('CLIENT_CARD.TASK_CHANGED'));
            return;
        }
        this.toastService.error(this.translateService.instant('CLIENT_TASKS.CHANGE_ERROR'));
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
        const mealId = this.linkedMeal();
        const revision = this.clientRevision;
        try {
            const recommendation = await firstValueFrom(
                this.dietologistFacade
                    .createRecommendation(client.userId, mealId !== null ? { text, mealId } : { text })
                    .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (!this.isCurrentClientResult(recommendation, revision)) {
                return;
            }
            this.recommendationSent(recommendation);
        } catch {
            if (!this.isCurrentClient(revision)) {
                return;
            }
            this.savingRecommendation.set(false);
            this.toastService.error(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SEND_ERROR'));
        }
    }

    private recommendationSent(recommendation: DietologistRecommendation): void {
        this.recommendations.update(items => [recommendation, ...items.filter(item => item.id !== recommendation.id)]);
        this.recommendationForm().reset({ ...this.recommendationModel(), text: '' });
        this.savingRecommendation.set(false);
        this.closeEditor();
        this.showDiscussion(recommendation.id);
        this.toastService.success(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.RECOMMENDATIONS.SENT'));
    }

    private taskCreated(task: ClientTask): void {
        this.tasks.update(tasks => [task, ...tasks.filter(item => item.id !== task.id)]);
        this.resetTaskForm();
        this.savingTask.set(false);
        this.closeEditor();
        this.tab.set('tasks');
        this.selectedTaskId.set(task.id);
        this.taskChanged(task);
        this.toastService.success(this.translateService.instant('CLIENT_TASKS.CREATED'));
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
            this.taskCreated(task);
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

        this.closeEditor();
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

    private openDisconnectConfirmation(task?: ClientTask): Observable<boolean | undefined> {
        const dialogRef = this.dialogService.open<FdUiConfirmDialogComponent, FdUiConfirmDialogData, boolean>(FdUiConfirmDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translateService.instant(
                    task !== undefined ? 'CLIENT_CARD.CANCEL_TITLE' : 'DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_TITLE',
                ),
                message: this.translateService.instant(
                    task !== undefined ? 'CLIENT_CARD.CANCEL_MESSAGE' : 'DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_MESSAGE',
                    { title: task?.title },
                ),
                confirmLabel: this.translateService.instant(
                    task !== undefined ? 'CLIENT_CARD.CANCEL_TASK' : 'DIETOLOGIST.CLIENT_DASHBOARD.DISCONNECT_CONFIRM',
                ),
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

    private loadClientDetails(client: ClientSummary): void {
        this.loadTasks(1);
        this.loadAdvice(1);
        if (!client.permissions.shareGoals) {
            return;
        }
        this.goalsBusy.set(true);
        this.dietologistFacade
            .getClientGoals(client.userId)
            .pipe(
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.goalsBusy.set(false);
                }),
            )
            .subscribe({
                next: goals => {
                    this.goals.set(goals);
                },
                error: (error: unknown) => {
                    this.goals.set(null);
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    private sectionFailure(): void {
        if (!this.supportingSectionFailed()) {
            this.toastService.error(this.translateService.instant('DIETOLOGIST.CLIENT_DASHBOARD.PARTIAL_LOAD_ERROR'));
        }
        this.supportingSectionFailed.set(true);
    }
    protected loadAdvice(page: number): void {
        const client = this.client();
        if (client === null || this.adviceBusy()) {
            return;
        }
        const beforeRequest = this.recommendations();
        this.adviceBusy.set(true);
        this.dietologistFacade
            .getRecommendationsForClient(client.userId, page)
            .pipe(
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.adviceBusy.set(false);
                }),
            )
            .subscribe({
                next: items => {
                    this.advicePage.set(page);
                    this.moreAdvice.set(items.length === CLIENT_SECTION_PAGE_SIZE);
                    this.recommendations.update(current => this.mergeSectionPage(items, current, beforeRequest, page));
                    const id = this.openDiscussionId();
                    if (page === 1 && id !== null && beforeRequest.some(item => item.id === id) && this.selectedTopic() === null) {
                        this.loadMissingTopic(id);
                    }
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    protected loadTasks(page: number): void {
        const client = this.client();
        if (client === null || this.tasksBusy()) {
            return;
        }
        const beforeRequest = this.tasks();
        this.tasksBusy.set(true);
        this.dietologistFacade
            .getTasksForClient(client.userId, page)
            .pipe(
                takeUntil(this.tasksRequest),
                takeUntil(this.detailRetry),
                takeUntil(this.clientChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.tasksBusy.set(false);
                }),
            )
            .subscribe({
                next: items => {
                    this.taskPage.set(page);
                    this.moreTasks.set(items.length === CLIENT_SECTION_PAGE_SIZE);
                    this.tasks.update(current => this.mergeSectionPage(items, current, beforeRequest, page));
                },
                error: (error: unknown) => {
                    if (!this.accessLost(error)) {
                        this.sectionFailure();
                    }
                },
            });
    }
    private requestTemplates(): void {
        if (this.templatesRequested) {
            return;
        }
        this.templatesRequested = true;
        this.dietologistFacade
            .searchRecommendationTemplates()
            .pipe(takeUntil(this.clientChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: items => {
                    this.recommendationTemplates.update(current =>
                        this.mergeInitialItems(items, current).sort((a, b) => a.name.localeCompare(b.name)),
                    );
                },
                error: () => {
                    this.templatesRequested = false;
                    this.sectionFailure();
                },
            });
    }
    private selectPeriod(period: DashboardPeriod<Date>): void {
        this.dashboard.set(null);
        this.selectedPeriod.set(toCalendarPeriod(period));
        this.selectedDay.set(formatDateInputValue(period.dateTo));
        this.dashboardPeriodChanged.next();
        this.loadingMoreMeals.set(false);
        this.moreMealsError.set(false);
        this.loadedMealPage = 1;
        if (this.tab() === 'diary') {
            this.openDay(this.selectedDay());
        }
    }

    private mergeSectionPage<T extends { id: string }>(loaded: T[], current: T[], beforeRequest: T[], page: number): T[] {
        const original = new Map(beforeRequest.map(item => [item.id, item]));
        const changed = current.filter(item => original.get(item.id) !== item);
        if (page === 1) {
            return this.mergeInitialItems(loaded, changed);
        }
        const fresh = new Map(loaded.map(item => [item.id, item]));
        return this.mergeInitialItems(
            loaded,
            current.map(item => (original.get(item.id) === item ? (fresh.get(item.id) ?? item) : item)),
        );
    }

    private mergeInitialItems<T extends { id: string }>(loaded: T[], current: T[]): T[] {
        const currentIds = new Set(current.map(item => item.id));
        return [...current, ...loaded.filter(item => !currentIds.has(item.id))];
    }

    private loadDietologistDashboardSnapshot(
        { clientId, period, comparePrevious }: DashboardRequest,
        page = 1,
    ): Observable<DietologistDashboardSnapshot> {
        return this.dietologistFacade.getClientDashboard(clientId, {
            ...(comparePrevious ? { comparePrevious } : {}),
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
}
