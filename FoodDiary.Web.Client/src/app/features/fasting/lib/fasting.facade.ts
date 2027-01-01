import { computed, DestroyRef, effect, inject, Injectable, signal, untracked, type WritableSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { map, type Observable, tap } from 'rxjs';

import { FrontendObservabilityService } from '../../../services/frontend-observability.service';
import { UserService } from '../../../shared/api/user.service';
import {
    DEFAULT_CHECK_IN_LEVEL,
    DEFAULT_EXTEND_HOURS,
    DEFAULT_FIRST_REMINDER_HOURS,
    DEFAULT_FOLLOW_UP_REMINDER_HOURS,
    DEFAULT_INTERMITTENT_FAST_HOURS,
    DEFAULT_REDUCE_HOURS,
    FASTING_HISTORY_PAGE_SIZE,
    FASTING_PROMPT_SNOOZE_HOURS,
    MAX_CHECK_IN_LEVEL,
    MIN_FASTING_HOURS,
} from '../../../shared/lib/fasting.constants';
import { dailyWindow } from '../../../shared/lib/fasting-phase';
import { resolveFastingReminderPresetId } from '../../../shared/lib/fasting-reminder-presets';
import { formatFastingDuration } from '../../../shared/lib/fasting-timer-card-state';
import { runTrackedRequest } from '../../../shared/lib/run-tracked-request';
import { HOURS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '../../../shared/lib/time.constants';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import {
    FASTING_PROTOCOL_CATALOG,
    FASTING_PROTOCOLS,
    type FastingHistoryQuery,
    type FastingInsights,
    type FastingMessage,
    type FastingMode,
    type FastingOverview,
    type FastingProtocol,
    type FastingSession,
    type FastingStats,
} from '../../../shared/models/fasting.data';
import { BrowserStorageService } from '../../../shared/platform/browser-storage.service';
import { acceptCurrentResourceResult } from '../../../shared/state/resource-result';
import { FastingService } from '../api/fasting.service';
import {
    cyclicFastingStart,
    extendedFastingHours,
    extendedFastingStart,
    fastingCycleDays,
    fastingDailyWindow,
    type FastingStartIntent,
    type IntermittentFastingProtocol,
    intermittentFastingStart,
    isExtendedFastingProtocol,
    isIntermittentFastingProtocol,
} from '../models/fasting-start-intent';
import { normalizeCyclicDays, normalizeFastingHours, normalizeIntermittentFastHours } from './fasting-input-normalization';
import { DEFAULT_FASTING_PLAN, type FastingPlanSelection, isFastingPlan, planFromSession, planProtocol } from './fasting-plan';
import { FastingPromptStateStore } from './fasting-prompt-state.store';
import {
    calculateFastingElapsedMs,
    calculateFastingProgressPercent,
    calculateMaxReducibleFastingHours,
    getFastingSessionDurationHours,
} from './fasting-session-state';

type FastingPromptState = {
    dismissed?: boolean;
    snoozedUntilUtc?: string;
};

@Injectable()
export class FastingFacade {
    private readonly fastingService = inject(FastingService);
    private readonly frontendObservability = inject(FrontendObservabilityService);
    private readonly promptStateStore = inject(FastingPromptStateStore);
    private readonly userService = inject(UserService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly storage = inject(BrowserStorageService);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    public readonly timeZone = computed(() => this.userService.user()?.timeZoneId ?? undefined);
    public readonly plan = signal<FastingPlanSelection | null>(null);
    public readonly week = signal<FastingOverview['week']>(undefined);
    private readonly planKey = computed(() => {
        const id = this.userService.user()?.id;
        return id !== undefined ? `fd_fasting_plan_${id}` : null;
    });
    private timerInterval: ReturnType<typeof setInterval> | null = null;
    private readonly initialOverviewRequest = signal<number | undefined>(undefined);
    private readonly initialOverview = rxResource({
        params: this.initialOverviewRequest,
        stream: ({ params, abortSignal }) =>
            this.fastingService.getOverview().pipe(
                tap(
                    acceptCurrentResourceResult({ params, abortSignal }, this.initialOverviewRequest, overview => {
                        this.applyOverview(overview);
                    }),
                ),
            ),
    });
    private readonly overviewRefreshRequest = signal<symbol | undefined>(undefined);
    private readonly overviewRefresh = rxResource({
        params: this.overviewRefreshRequest,
        stream: ({ params, abortSignal }) =>
            this.fastingService.getOverviewStrict().pipe(
                tap(
                    acceptCurrentResourceResult({ params, abortSignal }, this.overviewRefreshRequest, overview => {
                        this.applyOverview(overview);
                    }),
                ),
            ),
    });
    private readonly requestedHistory = signal<FastingHistoryQuery | undefined>(undefined);
    private historyFirstPage: FastingOverview['history'] | undefined;
    private readonly historyResource = rxResource({
        params: this.requestedHistory,
        stream: ({ params, abortSignal }) =>
            this.fastingService.getHistory(params).pipe(
                tap({
                    next: acceptCurrentResourceResult({ params, abortSignal }, this.requestedHistory, history => {
                        this.history.update(current => {
                            const sessionsById = new Map(current.map(session => [session.id, session]));
                            for (const session of history.data) {
                                sessionsById.set(session.id, session);
                            }
                            return [...sessionsById.values()];
                        });
                        this.historyPage.set(history.page);
                        this.historyTotalPages.set(history.totalPages);
                    }),
                    error: acceptCurrentResourceResult({ params, abortSignal }, this.requestedHistory, () => {
                        this.historyError.set('FASTING.REQUEST_ERROR');
                    }),
                }),
            ),
    });

    public readonly isLoading = this.initialOverview.isLoading;
    public readonly isRefreshing = this.overviewRefresh.isLoading;
    private readonly overviewReceived = signal(false);
    public readonly hasOverview = this.overviewReceived.asReadonly();
    public readonly overviewLoadError = computed(() => this.initialOverview.error() !== undefined);
    public readonly isStarting = signal(false);
    public readonly requestError = signal<string | null>(null);
    public readonly isEnding = signal(false);
    public readonly isExtending = signal(false);
    public readonly isReducing = signal(false);
    public readonly isUpdatingCycle = signal(false);
    public readonly isSavingCheckIn = signal(false);
    public readonly checkInError = signal<string | null>(null);
    public readonly currentSession = signal<FastingSession | null>(null);
    public readonly stats = signal<FastingStats | null>(null);
    public readonly history = signal<FastingSession[]>([]);
    public readonly historyPage = signal(1);
    public readonly historyError = signal<string | null>(null);
    public readonly historyTotalPages = signal(0);
    public readonly isLoadingMoreHistory = this.historyResource.isLoading;
    public readonly insightsData = signal<FastingInsights>({ alerts: [], insights: [] });
    public readonly checkInSavedVersion = signal(0);
    public readonly selectedMode = signal<FastingMode>('intermittent');
    public readonly selectedProtocol = signal<FastingProtocol>('Fast16Eat8');
    public readonly customHours = signal(DEFAULT_INTERMITTENT_FAST_HOURS);
    public readonly customIntermittentFastHours = signal(DEFAULT_INTERMITTENT_FAST_HOURS);
    public readonly cyclicEatDayProtocol = signal<IntermittentFastingProtocol>('Fast16Eat8');
    public readonly cyclicFastDays = signal(1);
    public readonly cyclicEatDays = signal(1);
    public readonly cyclicUsesCustomPreset = signal(false);
    public readonly cyclicEatDayFastHours = signal(DEFAULT_INTERMITTENT_FAST_HOURS);
    public readonly extendHours = signal(DEFAULT_EXTEND_HOURS);
    public readonly reduceHours = signal(DEFAULT_REDUCE_HOURS);
    public readonly hungerLevel = signal(DEFAULT_CHECK_IN_LEVEL);
    public readonly energyLevel = signal(DEFAULT_CHECK_IN_LEVEL);
    public readonly moodLevel = signal(DEFAULT_CHECK_IN_LEVEL);
    public readonly selectedSymptoms = signal<string[]>([]);
    public readonly checkInNotes = signal('');
    public readonly now = signal(new Date());
    public readonly promptState = signal<Partial<Record<string, FastingPromptState>>>(this.promptStateStore.read());

    public readonly isActive = computed(() => {
        const session = this.currentSession();
        return session?.endedAtUtc === null;
    });

    public readonly plannedDurationHours = computed(() => {
        const protocol = this.selectedProtocol();
        if (protocol === 'CustomIntermittent') {
            return this.customIntermittentFastHours();
        }
        if (protocol === 'Custom') {
            return this.customHours();
        }
        return FASTING_PROTOCOL_CATALOG[protocol].hours;
    });

    public readonly elapsedMs = computed(() => {
        return calculateFastingElapsedMs(this.currentSession(), this.now());
    });

    public readonly totalMs = computed(() => {
        const session = this.currentSession();
        if (session === null) {
            return this.plannedDurationHours() * MS_PER_HOUR;
        }
        return session.plannedDurationHours * MS_PER_HOUR;
    });

    public readonly progressPercent = computed(() => {
        return calculateFastingProgressPercent(this.elapsedMs(), this.totalMs());
    });

    public readonly elapsedFormatted = computed(() => formatFastingDuration(this.elapsedMs()));

    public readonly remainingFormatted = computed(() => {
        const remaining = Math.max(0, this.totalMs() - this.elapsedMs());
        return formatFastingDuration(remaining);
    });

    public readonly maxReducibleHours = computed(() => {
        return calculateMaxReducibleFastingHours(this.currentSession(), this.elapsedMs(), this.totalMs());
    });

    public readonly isOvertime = computed(() => this.elapsedMs() > this.totalMs());
    public readonly canExtendActiveSession = computed(() => {
        const session = this.currentSession();
        return session?.endedAtUtc === null && session.planType === 'Extended';
    });

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.stopTimer();
        });
        effect(onCleanup => {
            const request = this.overviewRefreshRequest();
            if (request === undefined || this.overviewRefresh.error() === undefined) {
                return;
            }
            const toast = untracked(() =>
                this.toastService.error(this.translateService.instant('FASTING.OVERVIEW_REFRESH_ERROR'), {
                    action: this.translateService.instant('ERRORS.RETRY'),
                }),
            );
            const action = toast.onAction().subscribe(() => {
                if (this.overviewRefreshRequest() === request) {
                    this.refreshOverview();
                }
            });
            onCleanup(() => {
                action.unsubscribe();
                toast.dismiss();
            });
        });
    }

    public initialize(): void {
        this.cancelOverviewRefresh();
        this.requestError.set(null);
        this.initialOverviewRequest.update(version => (version ?? 0) + 1);
    }

    public findSession(sessionId: FastingSession['id']): Observable<FastingSession | undefined> {
        return this.fastingService
            .getHistory({ sessionId, page: 1, limit: 1 })
            .pipe(map(page => page.data.find(session => session.id === sessionId)));
    }

    public loadMoreHistory(): void {
        if (this.isLoadingMoreHistory() || this.historyPage() >= this.historyTotalPages()) {
            return;
        }

        this.requestError.set(null);
        this.historyError.set(null);

        this.requestedHistory.set({
            page: this.historyPage() + 1,
            limit: FASTING_HISTORY_PAGE_SIZE,
        });
    }

    public applyPlan(plan: FastingPlanSelection): void {
        if (this.isActive() || this.isStarting() || !isFastingPlan(plan)) {
            return;
        }
        this.selectPlan(plan);
        const key = this.planKey();
        if (key !== null) {
            this.storage.setJson('local', key, plan);
        }
    }

    private selectPlan(plan: FastingPlanSelection): void {
        this.plan.set(plan);
        this.selectedMode.set(plan.mode);
        this.selectedProtocol.set(planProtocol(plan));
        this.customIntermittentFastHours.set(plan.intermittentHours);
        this.customHours.set(plan.extendedHours);
        this.cyclicFastDays.set(plan.fastDays);
        this.cyclicEatDays.set(plan.eatDays);
        this.cyclicEatDayFastHours.set(HOURS_PER_DAY - plan.eatWindowHours);
    }

    private restorePlan(overview: FastingOverview): void {
        if (this.plan() !== null) {
            return;
        }
        const key = this.planKey();
        const saved = key === null ? undefined : this.storage.getJson('local', key);
        const recent = overview.currentSession ?? overview.history.data[0];
        if (isFastingPlan(saved)) {
            this.selectPlan(saved);
        } else if (recent !== undefined) {
            const plan = planFromSession(recent);
            this.selectPlan(isFastingPlan(plan) ? plan : DEFAULT_FASTING_PLAN);
        }
    }

    public startFasting(start?: Date): void {
        if (this.isStarting() || this.isLoading() || this.overviewLoadError() || this.isActive()) {
            return;
        }
        const intent = this.buildStartIntent();
        if (intent === null) {
            this.requestError.set('FASTING.REQUEST_ERROR');
            this.toastService.error(this.translateService.instant('FASTING.REQUEST_ERROR'));
            return;
        }
        const request = start === undefined ? this.fastingService.start(intent) : this.fastingService.start(intent, start);
        this.trackRequest(this.isStarting, request, session => {
            if (session === null) {
                this.initialize();
                return;
            }
            this.applySessionReceipt(session);
            this.frontendObservability.recordFastingLifecycleEvent('session.started', {
                sessionId: session.id,
                protocol: session.protocol,
                planType: session.planType,
                plannedDurationHours: session.plannedDurationHours,
                occurrenceKind: session.occurrenceKind,
                ...this.getReminderTelemetryDetails(),
            });
            this.refreshOverview();
        });
    }

    public endFasting(confirmed: FastingSession): void {
        const activeSession = this.currentSession();
        if (activeSession?.endedAtUtc !== null || activeSession.id !== confirmed.id) {
            return;
        }
        if (activeSession.durationRevision !== confirmed.durationRevision) {
            this.reportRequestError('FASTING.SESSION_CHANGED');
            return;
        }

        this.trackRequest(this.isEnding, this.fastingService.end(confirmed), session => {
            // A successful End request returns a terminal occurrence.
            this.applySessionReceipt(session);
            this.frontendObservability.recordFastingLifecycleEvent('session.completed', {
                sessionId: session.id,
                protocol: session.protocol,
                planType: session.planType,
                status: session.status,
                plannedDurationHours: session.plannedDurationHours,
                actualDurationHours: getFastingSessionDurationHours(session),
                hadCheckIn: session.checkInAtUtc !== null,
                ...this.getReminderTelemetryDetails(),
            });
            this.clearPromptStateForSession(session.id);
            this.resetDraftState();
            this.refreshOverview();
        });
    }

    public selectProtocol(protocol: FastingProtocol): void {
        this.selectedProtocol.set(protocol);
    }

    public selectMode(mode: FastingMode): void {
        this.selectedMode.set(mode);

        if (mode === 'intermittent' && !this.isSelectedProtocolInCategory('intermittent')) {
            this.selectedProtocol.set('Fast16Eat8');
            return;
        }

        if (mode === 'extended' && !this.isSelectedProtocolInCategory('extended')) {
            this.selectedProtocol.set('Fast24');
        }
    }

    public setCustomHours(hours: number): void {
        this.customHours.set(this.clampFastingHours(hours));
    }

    public setCustomIntermittentFastHours(hours: number): void {
        this.customIntermittentFastHours.set(this.clampIntermittentFastHours(hours));
    }

    public setCyclicPreset(fastDays: number, eatDays: number): void {
        this.cyclicUsesCustomPreset.set(false);
        this.cyclicFastDays.set(this.clampCyclicDays(fastDays));
        this.cyclicEatDays.set(this.clampCyclicDays(eatDays));
    }

    public selectCustomCyclicPreset(): void {
        this.cyclicUsesCustomPreset.set(true);
    }

    public setCyclicFastDays(days: number): void {
        this.cyclicUsesCustomPreset.set(true);
        this.cyclicFastDays.set(this.clampCyclicDays(days));
    }

    public setCyclicEatDays(days: number): void {
        this.cyclicUsesCustomPreset.set(true);
        this.cyclicEatDays.set(this.clampCyclicDays(days));
    }

    public selectCyclicEatDayProtocol(protocol: IntermittentFastingProtocol): void {
        this.cyclicEatDayProtocol.set(protocol);

        if (protocol === 'CustomIntermittent') {
            return;
        }

        this.cyclicEatDayFastHours.set(this.clampIntermittentFastHours(FASTING_PROTOCOL_CATALOG[protocol].hours));
    }

    public setCyclicEatDayFastHours(hours: number): void {
        this.cyclicEatDayProtocol.set('CustomIntermittent');
        this.cyclicEatDayFastHours.set(this.clampIntermittentFastHours(hours));
    }

    public setExtendHours(hours: number): void {
        this.extendHours.set(this.clampFastingHours(hours));
    }

    public setReduceHours(hours: number): void {
        this.reduceHours.set(this.clampFastingHours(hours));
    }

    public setHungerLevel(level: number): void {
        this.hungerLevel.set(this.clampCheckInLevel(level));
    }

    public setEnergyLevel(level: number): void {
        this.energyLevel.set(this.clampCheckInLevel(level));
    }

    public setMoodLevel(level: number): void {
        this.moodLevel.set(this.clampCheckInLevel(level));
    }

    public toggleSymptom(symptom: string): void {
        this.selectedSymptoms.update(current =>
            current.includes(symptom) ? current.filter(value => value !== symptom) : [...current, symptom],
        );
    }

    public setCheckInNotes(value: string): void {
        this.checkInNotes.set(value);
    }

    public resetCheckInDraft(): void {
        this.checkInError.set(null);
        this.syncCheckInFromSession(this.currentSession());
    }

    public extendByHours(hours: number): void {
        const activeSession = this.currentSession();
        if (activeSession?.endedAtUtc !== null) {
            return;
        }

        const additionalHours = this.clampFastingHours(hours);
        this.trackRequest(this.isExtending, this.fastingService.extend({ additionalHours }, activeSession), session => {
            this.applySessionReceipt(session);
        });
    }

    public reduceTargetByHours(hours: number): void {
        const activeSession = this.currentSession();
        if (activeSession?.endedAtUtc !== null) {
            return;
        }

        const reducedHours = this.clampFastingHours(hours);
        if (reducedHours > this.maxReducibleHours()) {
            return;
        }

        this.trackRequest(this.isReducing, this.fastingService.reduceTarget({ reducedHours }, activeSession), session => {
            if (session.endedAtUtc !== null) {
                this.resetDraftState();
            }
            this.applySessionReceipt(session);
        });
    }

    public saveCheckIn(expectedSessionId?: FastingSession['id']): void {
        const session = this.currentSession();
        if (session?.endedAtUtc !== null) {
            return;
        }
        if (expectedSessionId !== undefined && session.id !== expectedSessionId) {
            this.checkInError.set('FASTING.SESSION_CHANGED');
            return;
        }
        const notes = this.checkInNotes().trim();
        const activeCheckInOwner = (): FastingSession | null => {
            const current = this.currentSession();
            return current?.id === session.id && current.endedAtUtc === null ? current : null;
        };
        this.checkInError.set(null);

        this.trackRequest(
            this.isSavingCheckIn,
            this.fastingService.updateCheckIn(
                {
                    hungerLevel: this.hungerLevel(),
                    energyLevel: this.energyLevel(),
                    moodLevel: this.moodLevel(),
                    symptoms: this.selectedSymptoms(),
                    checkInNotes: notes.length > 0 ? notes : null,
                },
                session.id,
                session.checkIns.length,
            ),
            updated => {
                const current = activeCheckInOwner();
                if (current === null) {
                    return;
                }
                const { checkInAtUtc, hungerLevel, energyLevel, moodLevel, symptoms, checkInNotes, checkIns } = updated;
                this.applySessionReceipt({
                    ...current,
                    checkInAtUtc,
                    hungerLevel,
                    energyLevel,
                    moodLevel,
                    symptoms,
                    checkInNotes,
                    checkIns,
                });
                this.checkInSavedVersion.update(version => version + 1);
                this.frontendObservability.recordFastingLifecycleEvent('check-in.saved', {
                    sessionId: updated.id,
                    protocol: updated.protocol,
                    planType: updated.planType,
                    hungerLevel: updated.hungerLevel,
                    energyLevel: updated.energyLevel,
                    moodLevel: updated.moodLevel,
                    symptomsCount: updated.symptoms.length,
                    hadNotes: updated.checkInNotes !== null && updated.checkInNotes.length > 0,
                    ...this.getReminderTelemetryDetails(),
                });
                this.clearPromptStateForSession(updated.id);
                this.refreshOverview();
            },
            (error: unknown): void => {
                if (activeCheckInOwner() !== null) {
                    if (this.isSessionConflict(error)) {
                        this.checkInError.set('FASTING.SESSION_CHANGED');
                        this.reloadAfterSessionConflict();
                    } else {
                        this.checkInError.set('FASTING.REQUEST_ERROR');
                    }
                }
            },
        );
    }

    public isPromptVisible(session: FastingSession | null, prompt: FastingMessage | null): boolean {
        if (session === null || prompt === null || session.endedAtUtc !== null) {
            return false;
        }

        const state = this.promptState()[this.getPromptStateKey(session.id, prompt.id)];
        if (state === undefined) {
            return true;
        }

        if (state.dismissed === true) {
            return false;
        }

        if (state.snoozedUntilUtc === undefined || state.snoozedUntilUtc.length === 0) {
            return true;
        }

        const snoozedUntilMs = new Date(state.snoozedUntilUtc).getTime();
        return Number.isNaN(snoozedUntilMs) || snoozedUntilMs <= this.now().getTime();
    }

    public dismissPrompt(promptId: string): void {
        const session = this.currentSession();
        if (session === null) {
            return;
        }

        this.updatePromptState(this.getPromptStateKey(session.id, promptId), { dismissed: true });
    }

    public snoozePrompt(promptId: string): void {
        const session = this.currentSession();
        if (session === null) {
            return;
        }

        const snoozedUntilUtc = new Date(this.now().getTime() + FASTING_PROMPT_SNOOZE_HOURS * MS_PER_HOUR).toISOString();
        this.updatePromptState(this.getPromptStateKey(session.id, promptId), { snoozedUntilUtc });
    }

    public skipCyclicDay(): void {
        const activeSession = this.currentSession();
        if (this.isUpdatingCycle() || activeSession?.endedAtUtc !== null) {
            return;
        }

        this.trackRequest(this.isUpdatingCycle, this.fastingService.skipCyclicDay(activeSession.id), session => {
            this.applySessionReceipt(session);
            this.refreshOverview();
        });
    }

    public postponeCyclicDay(): void {
        const activeSession = this.currentSession();
        if (this.isUpdatingCycle() || activeSession?.endedAtUtc !== null) {
            return;
        }

        this.trackRequest(this.isUpdatingCycle, this.fastingService.postponeCyclicDay(activeSession.id), session => {
            this.applySessionReceipt(session);
            this.refreshOverview();
        });
    }

    private hasDailyWindow(): boolean {
        const last = this.history()[0];
        return last !== undefined && dailyWindow(last, last.plannedDurationHours, new Date()) !== null;
    }

    private startTimer(live = true): void {
        this.stopTimer();
        this.now.set(new Date());
        this.timerInterval = setInterval(
            () => {
                this.now.set(new Date());
                if (live && !this.isActive() && !this.hasDailyWindow()) {
                    this.startTimer(false);
                }
            },
            live ? MS_PER_SECOND : MS_PER_MINUTE,
        );
    }

    private stopTimer(): void {
        if (this.timerInterval !== null) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
        }
    }

    private refreshOverview(): void {
        this.overviewRefreshRequest.set(Symbol());
    }

    private reloadAfterSessionConflict(): void {
        this.overviewReceived.set(false);
        this.stopTimer();
        this.currentSession.set(null);
        this.initialize();
        this.reportRequestError('FASTING.SESSION_CHANGED');
    }

    private cancelOverviewRefresh(): void {
        this.overviewRefreshRequest.set(undefined);
        this.overviewRefresh.set(undefined);
    }

    private applyOverview(overview: FastingOverview): void {
        this.overviewReceived.set(true);
        this.restorePlan(overview);
        this.week.set(overview.week);
        this.currentSession.set(overview.currentSession);
        this.stats.set(overview.stats);
        this.applyHistoryOverview(overview.history);
        this.insightsData.set(overview.insights);
        // The dialog still owns its draft after a rejected save. Only closing it adopts the new reading.
        if (this.checkInError() !== 'FASTING.SESSION_CHANGED') {
            this.syncCheckInFromSession(overview.currentSession);
        }

        this.startTimer(overview.currentSession?.endedAtUtc === null || this.hasDailyWindow());
    }

    private cancelHistoryRequest(): void {
        this.requestedHistory.set(undefined);
        this.historyResource.set(undefined);
        this.historyError.set(null);
    }

    private applyHistoryOverview(firstPage: FastingOverview['history']): void {
        const previous = this.historyFirstPage;
        this.historyFirstPage = firstPage;
        this.cancelHistoryRequest();

        const sameFirstPage =
            previous?.page === firstPage.page &&
            previous.limit === firstPage.limit &&
            previous.totalItems === firstPage.totalItems &&
            previous.totalPages === firstPage.totalPages &&
            previous.data.length === firstPage.data.length &&
            previous.data.every((row, index) => row.id === firstPage.data[index]?.id);

        if (sameFirstPage && this.historyPage() > firstPage.page) {
            const firstPageIds = new Set(firstPage.data.map(row => row.id));
            this.history.update(rows => [...firstPage.data, ...rows.filter(row => !firstPageIds.has(row.id))]);
            return;
        }

        this.history.set(firstPage.data);
        this.historyPage.set(firstPage.page);
        this.historyTotalPages.set(firstPage.totalPages);
    }

    private applySessionReceipt(session: FastingSession): void {
        this.initialOverviewRequest.set(undefined);
        this.cancelOverviewRefresh();
        this.cancelHistoryRequest();
        const current = session.endedAtUtc === null ? session : null;
        this.currentSession.set(current);
        this.syncCheckInFromSession(current);
        // A cyclic transition returns only the new session. The overview supplies the previous day's final status.
        this.history.update(rows => [session, ...rows.filter(row => row.id !== session.id && row.status !== 'Active')]);
        this.startTimer(current !== null || this.hasDailyWindow());
        if (current === null) {
            this.insightsData.update(previous => ({ ...previous, alerts: [] }));
        }
    }

    private syncCheckInFromSession(session: FastingSession | null): void {
        if (session === null) {
            this.resetCheckInDraftSignals();
            return;
        }

        this.hungerLevel.set(session.hungerLevel ?? DEFAULT_CHECK_IN_LEVEL);
        this.energyLevel.set(session.energyLevel ?? DEFAULT_CHECK_IN_LEVEL);
        this.moodLevel.set(session.moodLevel ?? DEFAULT_CHECK_IN_LEVEL);
        this.selectedSymptoms.set(session.symptoms);
        this.checkInNotes.set(session.checkInNotes ?? '');
    }

    private resetCheckInDraftSignals(): void {
        this.hungerLevel.set(DEFAULT_CHECK_IN_LEVEL);
        this.energyLevel.set(DEFAULT_CHECK_IN_LEVEL);
        this.moodLevel.set(DEFAULT_CHECK_IN_LEVEL);
        this.selectedSymptoms.set([]);
        this.checkInNotes.set('');
    }

    private isSelectedProtocolInCategory(category: 'intermittent' | 'extended'): boolean {
        const protocol = this.selectedProtocol();
        return FASTING_PROTOCOLS.some(item => item.value === protocol && item.category === category);
    }

    private getPromptStateKey(sessionId: string, promptId: string): string {
        return `${sessionId}:${promptId}`;
    }

    private updatePromptState(key: string, value: FastingPromptState): void {
        this.promptState.update(current => {
            const next = { ...current, [key]: { ...current[key], ...value } };
            this.promptStateStore.write(next);
            return next;
        });
    }

    private clearPromptStateForSession(sessionId: string): void {
        this.promptState.update(current => {
            const next = Object.fromEntries(Object.entries(current).filter(([key]) => !key.startsWith(`${sessionId}:`)));
            this.promptStateStore.write(next);
            return next;
        });
    }

    private trackRequest<T>(
        state: WritableSignal<boolean>,
        request$: Observable<T>,
        next: (value: T) => void,
        error?: (cause: unknown) => void,
    ): void {
        this.requestError.set(null);
        runTrackedRequest(this.destroyRef, state, request$, {
            next,
            error:
                error ??
                ((cause: unknown): void => {
                    if (this.isSessionConflict(cause)) {
                        this.reloadAfterSessionConflict();
                        return;
                    }
                    const code = getStringProperty(getRecordProperty(cause, 'error'), 'error');
                    if (code === 'Fasting.StartTimeOverlap' || code === 'Fasting.InvalidStartTime') {
                        this.reportRequestError(code === 'Fasting.StartTimeOverlap' ? 'FASTING.PLAN.OVERLAP' : 'FASTING.PLAN.INVALID_TIME');
                        return;
                    }
                    this.reportRequestError();
                }),
        });
    }

    private isSessionConflict(error: unknown): boolean {
        const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
        return (
            code === 'Fasting.AlreadyActive' ||
            code === 'Fasting.SessionChanged' ||
            code === 'Fasting.NoActiveSession' ||
            code === 'Concurrency.Conflict'
        );
    }

    private reportRequestError(message = 'FASTING.REQUEST_ERROR'): void {
        this.requestError.set(message);
        this.toastService.error(this.translateService.instant(message));
    }

    private getReminderTelemetryDetails(): Record<string, unknown> {
        const user = this.userService.user();
        const firstReminderHours = user?.fastingCheckInReminderHours ?? DEFAULT_FIRST_REMINDER_HOURS;
        const followUpReminderHours = user?.fastingCheckInFollowUpReminderHours ?? DEFAULT_FOLLOW_UP_REMINDER_HOURS;
        const reminderPresetId = resolveFastingReminderPresetId(firstReminderHours, followUpReminderHours);

        return {
            firstReminderHours,
            followUpReminderHours,
            reminderPresetId,
        };
    }

    private clampFastingHours(hours: number): number {
        return normalizeFastingHours(hours);
    }

    private clampIntermittentFastHours(hours: number): number {
        return normalizeIntermittentFastHours(hours);
    }

    private clampCyclicDays(days: number): number {
        return normalizeCyclicDays(days);
    }

    private clampCheckInLevel(level: number): number {
        return Math.max(MIN_FASTING_HOURS, Math.min(MAX_CHECK_IN_LEVEL, level));
    }

    private resetDraftState(): void {
        this.selectedMode.set('intermittent');
        this.selectedProtocol.set('Fast16Eat8');
        this.customHours.set(DEFAULT_INTERMITTENT_FAST_HOURS);
        this.customIntermittentFastHours.set(DEFAULT_INTERMITTENT_FAST_HOURS);
        this.cyclicEatDayProtocol.set('Fast16Eat8');
        this.cyclicFastDays.set(1);
        this.cyclicEatDays.set(1);
        this.cyclicUsesCustomPreset.set(false);
        this.cyclicEatDayFastHours.set(DEFAULT_INTERMITTENT_FAST_HOURS);
        this.extendHours.set(DEFAULT_EXTEND_HOURS);
        this.reduceHours.set(DEFAULT_REDUCE_HOURS);
        const applied = this.plan();
        if (applied !== null) {
            this.selectPlan(applied);
        }
    }

    private buildStartIntent(): FastingStartIntent | null {
        const selectedMode = this.selectedMode();
        if (selectedMode === 'cyclic') {
            return cyclicFastingStart(
                fastingCycleDays(this.cyclicFastDays()),
                fastingCycleDays(this.cyclicEatDays()),
                fastingDailyWindow(this.cyclicEatDayFastHours()),
            );
        }

        const protocol = this.selectedProtocol();
        if (selectedMode === 'intermittent' && isIntermittentFastingProtocol(protocol)) {
            return intermittentFastingStart(protocol, fastingDailyWindow(this.plannedDurationHours()));
        }
        if (selectedMode === 'extended' && isExtendedFastingProtocol(protocol)) {
            return extendedFastingStart(protocol, extendedFastingHours(this.plannedDurationHours()));
        }
        return null;
    }
}
