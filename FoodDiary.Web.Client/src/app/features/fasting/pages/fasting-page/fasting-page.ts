import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiInlineAlertComponent, type FdUiInlineAlertSeverity } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { FastingPanoramaComponent } from '../../../../components/shared/fasting-panorama/fasting-panorama';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { connectDevelopmentScreen } from '../../../../shared/development/development-tools';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import {
    FASTING_PROTOCOLS,
    type FastingCheckIn,
    type FastingMessage,
    type FastingMode,
    type FastingSession,
    type FastingSessionStatus,
} from '../../../../shared/models/fasting.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import {
    FastingCheckInDialogComponent,
    type FastingCheckInDialogResult,
} from '../../components/fasting-check-in-dialog/fasting-check-in-dialog';
import {
    FastingEndConfirmDialogComponent,
    type FastingEndConfirmDialogData,
    type FastingEndConfirmDialogResult,
} from '../../components/fasting-end-confirm-dialog/fasting-end-confirm-dialog';
import {
    FastingHistoryDialogComponent,
    type FastingHistoryDialogData,
} from '../../components/fasting-history-dialog/fasting-history-dialog';
import { FastingModeCardsComponent } from '../../components/fasting-protocol-dialog/fasting-mode-cards';
import {
    FastingProtocolDialogComponent,
    type FastingProtocolDialogData,
} from '../../components/fasting-protocol-dialog/fasting-protocol-dialog';
import { FastingRedesignPreviewComponent } from '../../components/fasting-redesign-preview/fasting-redesign-preview';
import {
    FastingSafetyDialogComponent,
    type FastingSafetyDialogData,
    type FastingSafetyDialogResult,
} from '../../components/fasting-safety-dialog/fasting-safety-dialog';
import {
    FastingSessionDetailsDialogComponent,
    type FastingSessionDetailsDialogData,
} from '../../components/fasting-session-details-dialog/fasting-session-details-dialog';
import { FastingSessionManagementDialogComponent } from '../../components/fasting-session-management-dialog/fasting-session-management-dialog';
import { FastingStartDialogComponent, type FastingStartDialogData } from '../../components/fasting-start-dialog/fasting-start-dialog';
import { FastingFacade } from '../../lib/fasting.facade';
import { cycleAdvance } from '../../lib/fasting-cycle-action';
import { hasFastingDevelopmentDraft, readFastingDevelopmentContext } from '../../lib/fasting-development';
import {
    FASTING_ENERGY_EMOJI_SCALE,
    FASTING_HUNGER_EMOJI_SCALE,
    FASTING_MOOD_EMOJI_SCALE,
    FASTING_SESSION_CHECK_INS_PAGE_SIZE,
    FASTING_WARNING_THRESHOLD_HOURS,
} from '../../lib/fasting-page.constants';
import type {
    FastingCheckInViewModel,
    FastingHistorySessionViewModel,
    FastingMessageViewModel,
    FastingProtocolPreview,
} from '../../lib/fasting-page.types';
import { DEFAULT_FASTING_PLAN, type FastingPlanSelection, isFastingPlan, planFromSession } from '../../lib/fasting-plan';
import { cyclicDayView, fastingEndKeys, isFastingEndedEarly } from '../../lib/fasting-session-state';
import { fastingMinute, fastingStartIssue } from '../../lib/fasting-time';
import { FASTING_TOUR } from '../fasting-page-lib/fasting-tour';
import { FastingPageSkeletonComponent } from './fasting-page-skeleton';

@Component({
    selector: 'fd-fasting-page',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiInlineAlertComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        FastingPanoramaComponent,
        FastingPageSkeletonComponent,
        FastingModeCardsComponent,
        FastingRedesignPreviewComponent,
    ],
    templateUrl: './fasting-page.html',
    styleUrl: './fasting-page.scss',
    providers: [FastingFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingPageComponent {
    private readonly facade = inject(FastingFacade);
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly translateService = inject(TranslateService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly localizationService = inject(LocalizationService);
    private readonly toastService = inject(FdUiToastService);
    private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
    private readonly checkInRequested = computed(() => this.query().get('intent') === 'check-in');
    private readonly requestedSession = computed(() => {
        const id = this.query().get('sessionId');
        return id !== null && id.length > 0 && this.query().get('intent') === 'session-complete' ? entityId<'fasting-session'>(id) : null;
    });
    private checkInOpen = false;
    protected readonly plan = this.facade.plan;
    protected readonly week = this.facade.week;
    protected readonly timeZone = this.facade.timeZone;
    private readonly chosenStart = signal<Date | null>(null);
    protected readonly start = computed(() => this.chosenStart() ?? this.now());
    protected readonly customStart = computed(() => this.chosenStart() !== null);
    protected readonly minute = computed(() => fastingMinute(this.now(), this.timeZone()));
    private readonly currentLanguage = signal(this.localizationService.getCurrentLanguage());

    protected readonly isLoading = this.facade.isLoading;
    protected readonly overviewLoadError = this.facade.overviewLoadError;
    protected readonly isEnding = this.facade.isEnding;
    protected readonly isStarting = this.facade.isStarting;
    protected readonly isUpdatingCycle = this.facade.isUpdatingCycle;
    protected readonly isSessionMutationPending = computed(
        () => this.isEnding() || this.facade.isExtending() || this.facade.isReducing() || this.isUpdatingCycle(),
    );
    protected readonly isSavingCheckIn = this.facade.isSavingCheckIn;
    protected readonly isActive = this.facade.isActive;
    protected readonly canEditPlan = computed(() => !this.isActive() && !this.isStarting() && !this.isLoading());
    protected readonly currentSession = this.facade.currentSession;
    protected readonly elapsedFormatted = this.facade.elapsedFormatted;
    protected readonly remainingFormatted = this.facade.remainingFormatted;
    protected readonly progressPercent = this.facade.progressPercent;
    protected readonly selectedProtocolPreview = computed<FastingProtocolPreview>(() => {
        const mode = this.facade.selectedMode();
        return mode === 'cyclic'
            ? { mode, fastDays: this.facade.cyclicFastDays(), eatDays: this.facade.cyclicEatDays() }
            : { mode, durationHours: this.facade.plannedDurationHours() };
    });
    protected readonly now = this.facade.now;
    protected readonly stats = this.facade.stats;
    protected readonly history = this.facade.history;
    protected readonly hungerLevel = this.facade.hungerLevel;
    protected readonly energyLevel = this.facade.energyLevel;
    protected readonly moodLevel = this.facade.moodLevel;
    protected readonly selectedSymptoms = this.facade.selectedSymptoms;
    protected readonly checkInNotes = this.facade.checkInNotes;
    protected readonly hungerEmojiScale = FASTING_HUNGER_EMOJI_SCALE;
    protected readonly energyEmojiScale = FASTING_ENERGY_EMOJI_SCALE;
    protected readonly moodEmojiScale = FASTING_MOOD_EMOJI_SCALE;
    protected readonly alerts = computed(() => this.facade.insightsData().alerts);
    protected readonly insights = computed(() => this.facade.insightsData().insights);
    protected readonly visibleAlertItems = computed(() => {
        this.currentLanguage();
        const session = this.currentSession();
        return this.alerts()
            .filter(alert => this.facade.isPromptVisible(session, alert))
            .map(alert => this.buildMessageViewModel(alert));
    });
    protected readonly insightItems = computed(() => {
        this.currentLanguage();
        return this.insights().map(insight => this.buildMessageViewModel(insight));
    });
    protected readonly sessionCheckInVisibleCount = signal<Record<string, number>>({});
    protected readonly isLoadingMoreHistory = this.facade.isLoadingMoreHistory;
    protected readonly visibleHistory = this.history;
    protected readonly historyItems = computed<FastingHistorySessionViewModel[]>(() => {
        this.currentLanguage();
        this.expandedHistorySessionId();
        this.sessionCheckInVisibleCount();

        return this.visibleHistory().map(session => this.buildHistorySessionViewModel(session));
    });
    protected readonly canLoadMoreHistory = computed(() => this.facade.historyPage() < this.facade.historyTotalPages());
    protected readonly expandedHistorySessionId = signal<string | null>(null);
    public constructor() {
        connectDevelopmentScreen({
            kind: 'fasting',
            read: () => readFastingDevelopmentContext(this.facade),
            isDirty: () => hasFastingDevelopmentDraft(this.facade),
            openDraft: () => {
                this.openProtocolSettings();
            },
        });
        this.facade.initialize();
        effect(() => {
            const id = this.requestedSession();
            if (id !== null && !this.isLoading() && !this.overviewLoadError()) {
                untracked(() => {
                    void this.openNotificationSessionAsync(id);
                });
            }
        });
        effect(() => {
            if (this.checkInRequested() && !this.isLoading() && !this.overviewLoadError()) {
                untracked(() => {
                    void this.consumeCheckInIntentAsync();
                });
            }
        });
        effect(() => {
            if (this.isActive()) {
                this.chosenStart.set(null);
            }
        });

        this.translateService.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.currentLanguage.set(this.localizationService.getCurrentLanguage());
        });

        effect(() => {
            const version = this.facade.checkInSavedVersion();
            if (version <= 0) {
                return;
            }

            untracked(() => {
                this.toastService.success(this.translateService.instant('FASTING.CHECK_IN.SAVED_TOAST'));
            });
        });
    }

    protected retryOverview(): void {
        this.facade.initialize();
    }

    protected saveCheckIn(): void {
        this.facade.saveCheckIn();
    }

    protected startFasting(): void {
        const plan = this.plan();
        if (plan === null || this.isStarting() || this.isActive()) {
            return;
        }
        const start = this.chosenStart() ?? undefined;
        if (!this.validateStart(start)) {
            return;
        }
        if (plan.mode === 'intermittent') {
            this.facade.startFasting(start);
            return;
        }
        this.confirmPlanStart(plan, start);
    }

    private validateStart(start: Date | undefined): boolean {
        if (start === undefined) {
            return true;
        }
        const issue = fastingStartIssue(start, new Date(), this.timeZone(), this.history()[0]?.endedAtUtc);
        if (issue !== null) {
            this.toastService.error(this.translateService.instant(issue));
            this.editStart();
            return false;
        }
        return true;
    }

    private confirmPlanStart(plan: FastingPlanSelection, start: Date | undefined): void {
        const totalHours = plan.mode === 'extended' ? plan.extendedHours : plan.fastDays * HOURS_PER_DAY;
        const warning = totalHours > FASTING_WARNING_THRESHOLD_HOURS ? 'FASTING.EXTEND_WARNING_MESSAGE' : 'FASTING.WIZARD.WARNING';
        const dialog = this.dialogService.open<FastingSafetyDialogComponent, FastingSafetyDialogData, FastingSafetyDialogResult>(
            FastingSafetyDialogComponent,
            {
                preset: 'confirm',
                data: {
                    title: this.translateService.instant('FASTING.PLAN.CONFIRM_TITLE'),
                    preview: { plan, start, now: this.now, timeZone: this.timeZone },
                    message: this.translateService.instant(warning),
                    confirmLabel: this.translateService.instant(start === undefined ? 'FASTING.START_FAST' : 'FASTING.PLAN.START_AT'),
                    cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
                },
            },
        );
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (
                    result === 'confirm' &&
                    this.plan() === plan &&
                    (this.chosenStart() ?? undefined) === start &&
                    this.validateStart(start)
                ) {
                    this.facade.startFasting(start);
                }
            });
        this.closeDialogOnDestroy(dialog);
    }

    private async openNotificationSessionAsync(id: FastingSession['id']): Promise<void> {
        const consumed = await this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { intent: null, sessionId: null },
            queryParamsHandling: 'merge',
            preserveFragment: true,
            replaceUrl: true,
        });
        if (!consumed) {
            return;
        }
        const navigation = this.router.lastSuccessfulNavigation();
        const isCurrent = (): boolean => !this.destroyRef.destroyed && this.router.lastSuccessfulNavigation() === navigation;
        try {
            const session = await firstValueFrom(this.facade.findSession(id).pipe(takeUntilDestroyed(this.destroyRef)), {
                defaultValue: undefined,
            });
            if (!isCurrent()) {
                return;
            }
            if (session === undefined) {
                this.toastService.info(this.translateService.instant('FASTING.PLAN.SESSION_MISSING'));
                return;
            }
            this.openSessionDetails(session);
        } catch {
            if (isCurrent()) {
                this.toastService.error(this.translateService.instant('FASTING.REQUEST_ERROR'));
            }
        }
    }

    private async consumeCheckInIntentAsync(): Promise<void> {
        const sessionId = this.currentSession()?.id;
        // The dialog adds a history entry. Remove the one-time intent before opening it so Back can't replay the action.
        const consumed = await this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { intent: null },
            queryParamsHandling: 'merge',
            preserveFragment: true,
            replaceUrl: true,
        });
        if (!consumed || this.destroyRef.destroyed) {
            return;
        }
        if (this.isActive() && this.currentSession()?.id === sessionId) {
            this.openCheckInForm();
        } else {
            this.toastService.info(this.translateService.instant('FASTING.PLAN.NO_ACTIVE_SESSION'));
        }
    }

    protected openCheckInForm(): void {
        if (this.checkInOpen || this.currentSession()?.endedAtUtc !== null || this.isSessionMutationPending()) {
            return;
        }
        const dialog = this.dialogService.open<FastingCheckInDialogComponent, void, FastingCheckInDialogResult>(
            FastingCheckInDialogComponent,
            {
                preset: 'detail',
                size: 'md',
                providers: [{ provide: FastingFacade, useValue: this.facade }],
            },
        );
        this.checkInOpen = true;
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                this.checkInOpen = false;
                if (result !== 'saved') {
                    this.facade.resetCheckInDraft();
                }
            });
        this.closeDialogOnDestroy(dialog);
    }

    protected openSessionManagement(renderedSessionId: FastingSession['id']): void {
        const session = this.currentSession();
        if (session?.endedAtUtc !== null || session.id !== renderedSessionId || this.isSessionMutationPending()) {
            return;
        }

        const advance = cycleAdvance(session, this.now());
        const dialog = this.dialogService.open<
            FastingEndConfirmDialogComponent,
            FastingEndConfirmDialogData,
            FastingEndConfirmDialogResult
        >(FastingEndConfirmDialogComponent, {
            preset: 'confirm',
            data:
                advance === null
                    ? this.getEndConfirmDialogData(session)
                    : {
                          title: this.translateService.instant(advance.titleKey),
                          message: this.translateService.instant(advance.messageKey, { day: advance.day, total: advance.total }),
                          confirmLabel: this.translateService.instant(advance.actionKey),
                          cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
                      },
        });
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === 'confirm') {
                    this.applyConfirmedSessionAction(session, advance);
                }
            });
        this.closeDialogOnDestroy(dialog);
    }

    protected openProtocolSettings(initialMode?: FastingMode): void {
        if (this.isActive() || this.isStarting()) {
            return;
        }
        const dialog = this.dialogService.open<FastingProtocolDialogComponent, FastingProtocolDialogData, FastingPlanSelection>(
            FastingProtocolDialogComponent,
            {
                preset: 'detail',
                size: 'lg',
                data: {
                    plan: this.plan() ?? DEFAULT_FASTING_PLAN,
                    initialMode,
                    start: this.start,
                    now: this.now,
                    timeZone: this.timeZone,
                    canEdit: this.canEditPlan,
                },
            },
        );
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(plan => {
                if (plan !== undefined) {
                    this.facade.applyPlan(plan);
                }
            });
        this.closeDialogOnDestroy(dialog);
    }

    protected editStart(): void {
        const plan = this.plan();
        if (plan === null || this.isActive() || this.isStarting()) {
            return;
        }
        const dialog = this.dialogService.open<FastingStartDialogComponent, FastingStartDialogData, Date | null>(
            FastingStartDialogComponent,
            {
                preset: 'detail',
                size: 'sm',
                data: {
                    now: this.now,
                    initial: this.chosenStart() ?? new Date(),
                    timeZone: this.timeZone(),
                    hours: plan.mode === 'cyclic' ? HOURS_PER_DAY : this.facade.plannedDurationHours(),
                    firstDay: plan.mode === 'cyclic',
                    previousEnd: this.history()[0]?.endedAtUtc,
                },
            },
        );
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(value => {
                if (value !== undefined && !this.isActive()) {
                    this.chosenStart.set(value);
                }
            });
        this.closeDialogOnDestroy(dialog);
    }

    protected openReminders(): void {
        void this.router.navigate(['/profile'], { queryParams: { section: 'fasting-reminders' } });
    }

    protected openActiveSessionManagement(): void {
        if (!this.isActive() || this.currentSession()?.planType === 'Intermittent' || this.isSessionMutationPending()) {
            return;
        }

        const dialog = this.dialogService.open<FastingSessionManagementDialogComponent, void, void>(
            FastingSessionManagementDialogComponent,
            {
                preset: 'detail',
                ariaLabel: this.translateService.instant('FASTING.REDESIGN.MANAGE'),
                providers: [{ provide: FastingFacade, useValue: this.facade }],
            },
        );
        this.closeDialogOnDestroy(dialog);
    }

    protected openHistory(): void {
        const dialog = this.dialogService.open<FastingHistoryDialogComponent, FastingHistoryDialogData, void>(
            FastingHistoryDialogComponent,
            {
                preset: 'detail',
                size: 'md',
                data: {
                    timeZone: this.timeZone,
                    historyItems: this.historyItems,
                    now: this.now,
                    canLoadMoreHistory: this.canLoadMoreHistory,
                    isLoadingMoreHistory: this.isLoadingMoreHistory,
                    historyError: this.facade.historyError,
                    onSessionOpen: (session, onClose) => {
                        this.openSessionDetails(session, onClose);
                    },
                    onHistoryLoadMore: () => {
                        this.loadMoreHistory();
                    },
                },
            },
        );
        this.closeDialogOnDestroy(dialog);
    }

    protected openSessionDetails(session: FastingSession, onClose?: (planApplied: boolean) => void): void {
        const checkIns = [...this.getSessionCheckIns(session)].sort((a, b) => Date.parse(a.checkedInAtUtc) - Date.parse(b.checkedInAtUtc));
        const repeatPlan = planFromSession(session, this.plan() ?? DEFAULT_FASTING_PLAN);
        const dialog = this.dialogService.open<FastingSessionDetailsDialogComponent, FastingSessionDetailsDialogData, 'repeat'>(
            FastingSessionDetailsDialogComponent,
            {
                preset: 'detail',
                size: 'md',
                data: {
                    session,
                    now: this.now,
                    timeZone: this.timeZone(),
                    sessionTypeLabel: this.getHistorySessionTypeLabel(session),
                    protocolDisplay: this.getHistoryProtocolDisplay(session),
                    badgeKey: this.getHistoryBadgeKey(session.status, session),
                    checkIns: checkIns.map(checkIn => this.buildCheckInViewModel(checkIn, true)),
                    chartCheckIns: checkIns,
                    canRepeat: !this.isActive() && !this.isStarting() && session.endedAtUtc !== null && isFastingPlan(repeatPlan),
                },
            },
        );
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                const applyPlan = result === 'repeat' && !this.isActive() && !this.isStarting() && isFastingPlan(repeatPlan);
                if (applyPlan) {
                    this.facade.applyPlan(repeatPlan);
                    this.toastService.success(this.translateService.instant('FASTING.PLAN.APPLIED'));
                }
                onClose?.(applyPlan);
            });
        this.closeDialogOnDestroy(dialog);
    }

    private closeDialogOnDestroy<T, R>(dialog: FdUiDialogRef<T, R>): void {
        const unregisterCleanup = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        dialog.afterClosed().subscribe({ complete: unregisterCleanup });
    }

    protected startFastingTour(force = true): void {
        const config =
            this.plan() !== null || this.isActive()
                ? FASTING_TOUR
                : { ...FASTING_TOUR, steps: FASTING_TOUR.steps.filter(step => step.id === 'timer' || step.id === 'help') };
        this.tourService.start(this.localizedTour.build(config), { force });
    }

    protected dismissPrompt(promptId: string): void {
        this.facade.dismissPrompt(promptId);
    }

    protected snoozePrompt(promptId: string): void {
        this.facade.snoozePrompt(promptId);
    }

    protected loadMoreHistory(): void {
        this.facade.loadMoreHistory();
    }

    protected getHistoryAccentColor(session: FastingSession): string {
        if (isFastingEndedEarly(session)) {
            return 'var(--fd-color-orange-500)';
        }
        switch (session.status) {
            case 'Completed': {
                return 'var(--fd-color-green-500)';
            }
            case 'Interrupted': {
                return 'var(--fd-color-orange-500)';
            }
            case 'Skipped': {
                return 'var(--fd-color-sky-500)';
            }
            case 'Postponed': {
                return 'var(--fd-color-ai)';
            }
            case 'Active': {
                return 'var(--fd-color-slate-400)';
            }
        }
    }

    protected getHistoryBadgeKey(status: FastingSessionStatus, session?: FastingSession): string {
        if (session !== undefined && isFastingEndedEarly(session)) {
            return 'FASTING.BADGE_ENDED_EARLY';
        }
        switch (status) {
            case 'Completed': {
                return 'FASTING.BADGE_COMPLETED';
            }
            case 'Interrupted': {
                return 'FASTING.BADGE_INTERRUPTED';
            }
            case 'Skipped': {
                return 'FASTING.BADGE_SKIPPED';
            }
            case 'Postponed': {
                return 'FASTING.BADGE_POSTPONED';
            }
            case 'Active': {
                return 'FASTING.BADGE_INCOMPLETE';
            }
        }
    }

    protected getHistorySessionTypeLabel(session: FastingSession): string {
        if (session.planType === 'Cyclic') {
            const day = cyclicDayView(session);
            const label = this.translateService.instant(day?.key ?? 'FASTING.CYCLIC_TYPE');
            return day !== null && day.position !== null ? `${label} ${day.position}` : label;
        }

        const option = FASTING_PROTOCOLS.find(item => item.value === session.protocol);
        const isIntermittent = option === undefined ? session.planType === 'Intermittent' : option.category === 'intermittent';
        return this.translateService.instant(isIntermittent ? 'FASTING.INTERMITTENT_TYPE' : 'FASTING.EXTENDED_TYPE');
    }

    protected getHistoryProtocolDisplay(session: FastingSession): string {
        if (session.planType === 'Cyclic') {
            return this.getCyclicProtocolDisplay(session);
        }

        const option = FASTING_PROTOCOLS.find(item => item.value === session.protocol);
        const hoursLabel = this.translateService.instant('FASTING.HOURS');

        if (option === undefined) {
            return this.formatHistoryDuration(session.initialPlannedDurationHours, session.addedDurationHours, hoursLabel);
        }

        if (option.value === 'CustomIntermittent') {
            return this.getIntermittentRatioLabel(session.initialPlannedDurationHours);
        }

        const baseLabel =
            option.value === 'Custom'
                ? `${session.initialPlannedDurationHours} ${hoursLabel}`
                : this.translateService.instant(option.labelKey);

        const addedHours = session.addedDurationHours;
        if (addedHours === 0) {
            return baseLabel;
        }

        if (addedHours > 0) {
            return `${baseLabel} (+${addedHours} ${hoursLabel})`;
        }

        return `${baseLabel} (${addedHours} ${hoursLabel})`;
    }

    protected hasCheckIn(session: FastingSession): boolean {
        return this.getSessionCheckIns(session).length > 0;
    }

    protected isHistorySessionExpanded(sessionId: string): boolean {
        return this.expandedHistorySessionId() === sessionId;
    }

    protected toggleHistorySession(sessionId: string): void {
        this.expandedHistorySessionId.update(current => (current === sessionId ? null : sessionId));
    }

    protected getHistoryCheckInToggleKey(session: FastingSession): string {
        return this.isHistorySessionExpanded(session.id) ? 'FASTING.HIDE_HISTORY_CHECK_INS' : 'FASTING.SHOW_HISTORY_CHECK_INS';
    }

    protected getSessionCheckInCount(session: FastingSession): number {
        return this.getSessionCheckIns(session).length;
    }

    protected getCheckInSummary(hunger: number | null, energy: number | null, mood: number | null): string {
        return this.translateService.instant('FASTING.CHECK_IN.SUMMARY', {
            hunger: this.getHungerEmoji(hunger),
            energy: this.getEnergyEmoji(energy),
            mood: this.getMoodEmoji(mood),
        });
    }

    protected getSessionCheckIns(session: FastingSession): FastingCheckIn[] {
        if (session.checkIns.length > 0) {
            return session.checkIns;
        }

        if (session.checkInAtUtc === null) {
            return [];
        }

        return [
            {
                id: `${session.id}:latest`,
                checkedInAtUtc: session.checkInAtUtc,
                hungerLevel: session.hungerLevel ?? 0,
                energyLevel: session.energyLevel ?? 0,
                moodLevel: session.moodLevel ?? 0,
                symptoms: session.symptoms,
                notes: session.checkInNotes,
            },
        ];
    }

    protected getVisibleSessionCheckIns(session: FastingSession): FastingCheckIn[] {
        const allCheckIns = this.getSessionCheckIns(session);
        const visibleCount = this.sessionCheckInVisibleCount()[session.id] ?? FASTING_SESSION_CHECK_INS_PAGE_SIZE;
        return allCheckIns.slice(0, visibleCount);
    }

    protected canLoadMoreSessionCheckIns(session: FastingSession): boolean {
        const allCheckIns = this.getSessionCheckIns(session);
        const visibleCount = this.sessionCheckInVisibleCount()[session.id] ?? FASTING_SESSION_CHECK_INS_PAGE_SIZE;
        return allCheckIns.length > visibleCount;
    }

    protected loadMoreSessionCheckIns(sessionId: string): void {
        this.sessionCheckInVisibleCount.update(current => ({
            ...current,
            [sessionId]: (current[sessionId] ?? FASTING_SESSION_CHECK_INS_PAGE_SIZE) + FASTING_SESSION_CHECK_INS_PAGE_SIZE,
        }));
    }

    protected getHistoryCheckInRegionId(sessionId: string): string {
        return `fasting-history-checkins-${sessionId}`;
    }

    private formatHistoryDuration(baseHours: number, addedHours: number, hoursLabel: string): string {
        if (addedHours === 0) {
            return `${baseHours} ${hoursLabel}`;
        }

        if (addedHours > 0) {
            return `${baseHours} ${hoursLabel} (+${addedHours} ${hoursLabel})`;
        }

        return `${baseHours} ${hoursLabel} (${addedHours} ${hoursLabel})`;
    }

    private getIntermittentRatioLabel(fastHours: number): string {
        return `${fastHours}:${HOURS_PER_DAY - fastHours}`;
    }

    private getSymptomLabel(symptom: string): string {
        return this.translateService.instant(`FASTING.CHECK_IN.SYMPTOMS.${symptom.toUpperCase()}`);
    }

    private buildCheckInViewModel(checkIn: FastingCheckIn, compact = false): FastingCheckInViewModel {
        return {
            checkIn,
            checkedInAtLabel: this.formatSessionDateLabel(checkIn.checkedInAtUtc, compact),
            relativeCheckedInAt: this.formatRelativeTime(checkIn.checkedInAtUtc),
            summary: this.getCheckInSummary(checkIn.hungerLevel, checkIn.energyLevel, checkIn.moodLevel),
            symptomLabels: checkIn.symptoms.map(symptom => this.getSymptomLabel(symptom)),
        };
    }

    private buildMessageViewModel(message: FastingMessage): FastingMessageViewModel {
        return {
            message,
            severity: this.getAlertSeverity(message),
            title: this.getTranslatedMessage(message, 'titleKey'),
            body: this.getTranslatedMessage(message, 'bodyKey'),
        };
    }

    private buildHistorySessionViewModel(session: FastingSession): FastingHistorySessionViewModel {
        const checkInCount = this.getSessionCheckInCount(session);
        return {
            session,
            startedAtLabel: this.formatSessionDateLabel(session.startedAtUtc),
            accentColor: this.getHistoryAccentColor(session),
            sessionTypeLabel: this.getHistorySessionTypeLabel(session),
            protocolDisplay: this.getHistoryProtocolDisplay(session),
            badgeKey: this.getHistoryBadgeKey(session.status, session),
            hasCheckIns: checkInCount > 0,
            checkInCount,
            canViewChart: checkInCount > 1,
            isExpanded: this.isHistorySessionExpanded(session.id),
            checkInRegionId: this.getHistoryCheckInRegionId(session.id),
            toggleKey: this.getHistoryCheckInToggleKey(session),
            visibleCheckIns: this.getVisibleSessionCheckIns(session).map(checkIn => this.buildCheckInViewModel(checkIn)),
            canLoadMoreCheckIns: this.canLoadMoreSessionCheckIns(session),
        };
    }

    private getCyclicProtocolDisplay(session: FastingSession): string {
        const { fastDays, eatDays, eatWindowHours } = planFromSession(session);
        return `${fastDays}:${eatDays} (${HOURS_PER_DAY - eatWindowHours}:${eatWindowHours})`;
    }

    private formatSessionDateLabel(value: string | Date, compact = false): string {
        return new Intl.DateTimeFormat(resolveAppLocale(this.localizationService.getCurrentLanguage()), {
            timeZone: this.timeZone(),
            day: 'numeric',
            month: 'short',
            year: compact ? undefined : 'numeric',
            hourCycle: 'h23',
            hour: '2-digit',
            minute: '2-digit',
        }).format(new Date(value));
    }

    private getTranslatedMessage(descriptor: FastingMessage, field: 'titleKey' | 'bodyKey'): string {
        const key = descriptor[field];
        return this.translateService.instant(key, this.resolveMessageParams(descriptor.bodyParams));
    }

    private getAlertSeverity(message: FastingMessage): FdUiInlineAlertSeverity {
        switch (message.tone) {
            case 'warning': {
                return 'warning';
            }
            case 'positive': {
                return 'success';
            }
            case 'neutral': {
                return 'info';
            }
        }
    }

    protected getEnergyEmoji(level: number | null | undefined): string {
        return this.energyEmojiScale.find(option => option.value === level)?.emoji ?? '—';
    }

    protected getHungerEmoji(level: number | null | undefined): string {
        return this.hungerEmojiScale.find(option => option.value === level)?.emoji ?? '—';
    }

    protected getMoodEmoji(level: number | null | undefined): string {
        return this.moodEmojiScale.find(option => option.value === level)?.emoji ?? '—';
    }

    protected formatRelativeTime(value: string | null): string | null {
        if (value === null || value.length === 0) {
            return null;
        }

        const timestamp = new Date(value).getTime();
        if (Number.isNaN(timestamp)) {
            return null;
        }

        const diffMs = timestamp - Date.now();
        const diffMinutes = Math.round(diffMs / MS_PER_MINUTE);
        const locale = resolveAppLocale(this.localizationService.getCurrentLanguage());
        const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });

        if (Math.abs(diffMinutes) < MINUTES_PER_HOUR) {
            return formatter.format(diffMinutes, 'minute');
        }

        const diffHours = Math.round(diffMinutes / MINUTES_PER_HOUR);
        if (Math.abs(diffHours) < HOURS_PER_DAY) {
            return formatter.format(diffHours, 'hour');
        }

        const diffDays = Math.round(diffHours / HOURS_PER_DAY);
        return formatter.format(diffDays, 'day');
    }

    private resolveMessageParams(params: Record<string, string> | null): Record<string, string> | undefined {
        if (params === null) {
            return undefined;
        }

        return Object.fromEntries(
            Object.entries(params).map(([key, value]) => [
                key,
                value.startsWith('FASTING.') ? this.translateService.instant(value) : value,
            ]),
        );
    }

    private applyConfirmedSessionAction(session: FastingSession, advance: ReturnType<typeof cycleAdvance>): void {
        const current = this.currentSession();
        if (current?.id !== session.id || current.endedAtUtc !== null || this.isSessionMutationPending()) {
            return;
        }
        if (advance === null) {
            this.facade.endFasting(session);
            return;
        }
        if (current.durationRevision !== session.durationRevision || current.plannedDurationHours !== session.plannedDurationHours) {
            return;
        }
        if (advance.samePhase) {
            this.facade.postponeCyclicDay();
        } else {
            this.facade.skipCyclicDay();
        }
    }

    private getEndConfirmDialogData(session: FastingSession): FastingEndConfirmDialogData {
        const { titleKey, messageKey, actionKey } = fastingEndKeys(session, this.now());
        return {
            title: this.translateService.instant(titleKey),
            message: this.translateService.instant(messageKey),
            confirmLabel: this.translateService.instant(actionKey),
            cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
        };
    }
}
