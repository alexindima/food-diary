import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { FastingPanoramaComponent } from '../../../../components/shared/fasting-panorama/fasting-panorama';
import { MAX_CHECK_IN_LEVEL } from '../../../../shared/lib/fasting.constants';
import { cycleBreak, dailyWindow } from '../../../../shared/lib/fasting-phase';
import { buildFastingTimeline } from '../../../../shared/lib/fasting-timeline';
import { buildFastingTimerCardComputedState, formatFastingDuration } from '../../../../shared/lib/fasting-timer-card-state';
import { HOURS_PER_DAY, MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from '../../../../shared/lib/time.constants';
import type { FastingSession, FastingStats, FastingWeekDay } from '../../../../shared/models/fasting.data';
import { injectProfileCalendarDay } from '../../../../shared/platform/profile-calendar-day';
import { cycleAdvance } from '../../lib/fasting-cycle-action';
import type { FastingMessageViewModel, FastingProtocolPreview } from '../../lib/fasting-page.types';
import { DEFAULT_FASTING_PLAN } from '../../lib/fasting-plan';
import {
    calculateFastingElapsedMs,
    calculateFastingProgressPercent,
    cyclicDayView,
    fastingEndKeys,
    getFastingDurationDisplay,
    isFastingEndedEarly,
} from '../../lib/fasting-session-state';
import { fastingDateTime, fastingDayKey, fastingMinute, fastingTime } from '../../lib/fasting-time';
import { scheduleFor } from '../fasting-protocol-dialog/fasting-schedule';
import { dayUnit } from '../fasting-protocol-dialog/fasting-wizard.model';
import { FastingHeadingComponent } from './fasting-redesign-heading';
import { FastingRedesignHistoryComponent, type RhythmDay } from './fasting-redesign-history';
import { FastingRedesignInsightsComponent } from './fasting-redesign-insights';
import { FastingRedesignNoteComponent } from './fasting-redesign-note';
import { FastingStripComponent } from './fasting-redesign-strip';

type FastingLabel = {
    key: string;
    params: Record<string, number>;
};

const COMPLETE_PROGRESS = 100;
const LEFT_LABEL_LIMIT = 35;
const RIGHT_LABEL_LIMIT = 72;
const RECENT_SESSIONS_LIMIT = 3;
const RHYTHM_DAY_COUNT = 7;
const DEFAULT_CYCLIC_FAST_HOURS = 16;

@Component({
    selector: 'fd-fasting-redesign-preview',
    imports: [
        FdUiCardSurfaceDirective,
        FastingHeadingComponent,
        FastingStripComponent,
        FastingRedesignHistoryComponent,
        FastingRedesignInsightsComponent,
        FastingRedesignNoteComponent,
        FastingPanoramaComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
    ],
    templateUrl: './fasting-redesign-preview.html',
    styleUrl: './fasting-redesign-preview.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FastingRedesignPreviewComponent {
    private readonly translateService = inject(TranslateService);
    public readonly timeZone = input<string>();
    public readonly week = input<FastingWeekDay[]>();
    public readonly start = input<Date>();
    public readonly customStart = input(false);
    public readonly eatWindowHours = input(DEFAULT_FASTING_PLAN.eatWindowHours);
    public readonly editStartRequested = output();
    protected readonly today = injectProfileCalendarDay(this.timeZone);
    private readonly languageChange = toSignal(this.translateService.onLangChange);

    public readonly session = input.required<FastingSession | null>();
    public readonly stats = input.required<FastingStats | null>();
    public readonly history = input.required<FastingSession[]>();
    public readonly elapsedFormatted = input.required<string>();
    public readonly remainingFormatted = input.required<string>();
    public readonly progressPercent = input.required<number>();
    public readonly now = input.required<Date>();
    public readonly selectedProtocol = input.required<FastingProtocolPreview>();
    public readonly isStarting = input(false);
    public readonly isSessionMutationPending = input(false);
    public readonly alerts = input<readonly FastingMessageViewModel[]>([]);
    public readonly insights = input<readonly FastingMessageViewModel[]>([]);
    public readonly startRequested = output();
    public readonly checkInRequested = output();
    public readonly manageRequested = output<FastingSession['id']>();
    public readonly sessionManagementRequested = output();
    public readonly protocolSettingsRequested = output();
    public readonly historyRequested = output();
    public readonly sessionDetailsRequested = output<FastingSession>();
    public readonly alertDismissRequested = output<string>();

    protected readonly isActive = computed(() => this.session()?.endedAtUtc === null);
    protected readonly canManageSession = computed(() => this.isActive() && this.session()?.planType !== 'Intermittent');
    protected readonly timeline = computed(() =>
        buildFastingTimeline(this.session(), calculateFastingElapsedMs(this.session(), this.now())),
    );
    protected readonly interval = computed(() => {
        const session = this.session();
        if (session !== null) {
            return cycleBreak(session, this.now());
        }
        const plan = this.selectedProtocol();
        return !this.customStart() && plan.mode === 'intermittent' ? dailyWindow(this.history()[0], plan.durationHours, this.now()) : null;
    });
    protected readonly isPastTarget = computed(() => this.isActive() && this.interval() === null && this.timeline().remainingMs <= 0);
    protected readonly showFood = computed(() => this.interval()?.kind === 'food' || (this.interval() === null && this.timeline().eating));
    protected readonly advance = computed(() => cycleAdvance(this.session(), this.now()));
    protected readonly primaryKey = computed(() => {
        const action = this.managementLabelKey();
        switch (action) {
            case 'FASTING.INTERRUPT_FAST': {
                return 'FASTING.PLAN.INTERRUPT';
            }
            case 'FASTING.END_FAST': {
                return 'FASTING.PLAN.END';
            }
            default: {
                return action;
            }
        }
    });
    protected readonly startKey = computed(() => {
        if (this.customStart()) {
            return 'FASTING.PLAN.START_AT';
        }
        return this.interval() !== null ? 'FASTING.PHASES.START_EARLY' : 'FASTING.START_FAST';
    });
    protected readonly shownElapsed = computed(() => {
        const interval = this.interval();
        return interval !== null ? formatFastingDuration(interval.elapsedMs) : this.elapsedFormatted();
    });
    protected readonly shownRemaining = computed(() => {
        const interval = this.interval();
        return interval !== null ? formatFastingDuration(interval.remainingMs) : this.remainingFormatted();
    });
    protected readonly minute = computed(() => fastingMinute(this.now(), this.timeZone()));
    protected readonly startText = computed(() =>
        fastingDateTime(
            this.interval()?.start ?? this.timeline().start ?? this.start() ?? this.now(),
            new Date(this.todayInstant() * MS_PER_MINUTE),
            this.currentLocale(),
            this.timeZone(),
        ),
    );
    private readonly todayInstant = computed(() => Math.floor(this.now().getTime() / MS_PER_MINUTE));
    protected readonly plannedFood = computed(() => {
        const session = this.session();
        if (session?.planType !== 'Intermittent' || session.occurrenceKind !== 'FastingWindow' || !this.isActive() || this.isPastTarget()) {
            return null;
        }
        const hours = HOURS_PER_DAY - session.plannedDurationHours;
        const end = new Date(Date.parse(session.startedAtUtc) + MS_PER_DAY);
        return hours > 0 ? { hours, until: fastingTime(end, this.timeZone()) } : null;
    });
    protected readonly targetText = computed(() =>
        fastingDateTime(
            this.interval()?.end ?? this.targetAt() ?? this.now(),
            new Date(this.todayInstant() * MS_PER_MINUTE),
            this.currentLocale(),
            this.timeZone(),
        ),
    );
    private readonly schedulePlan = computed(() => {
        const protocol = this.selectedProtocol();
        return {
            ...DEFAULT_FASTING_PLAN,
            ...protocol,
            eatWindowHours: this.eatWindowHours(),
            extendedHours: protocol.mode === 'extended' ? protocol.durationHours : DEFAULT_FASTING_PLAN.extendedHours,
            intermittentHours: protocol.mode === 'intermittent' ? protocol.durationHours : DEFAULT_FASTING_PLAN.intermittentHours,
        };
    });
    protected readonly schedule = computed(() => {
        const protocol = this.selectedProtocol();
        const start = this.start() ?? this.now();
        const locale = this.currentLocale();
        const zone = this.timeZone();
        const p = this.schedulePlan();
        const info = scheduleFor(p, start, this.now(), { language: locale, timeZone: zone });
        const at = (hours: number): Date => new Date(start.getTime() + hours * MS_PER_HOUR);
        const { ratio, middle, endHours } = this.scheduleBoundaries();
        const days = (count: number): string => `${count} ${this.translateService.instant(dayUnit(count, locale))}`;
        const cycle = protocol.mode === 'cyclic';
        return {
            subtitle: info.firstWindow ?? info.rows[1].time,
            ratio,
            end:
                endHours === null
                    ? `${this.translateService.instant('FASTING.WIZARD.WINDOW')} · ${p.eatWindowHours} ${this.translateService.instant('FASTING.HOURS')}`
                    : fastingDateTime(at(endHours), this.now(), locale, zone),
            middle: middle === null ? null : fastingTime(at(middle), zone),
            label: cycle ? `${days(p.fastDays)} + ${days(p.eatDays)}` : this.protocolLabel(),
            left: cycle
                ? days(p.fastDays)
                : `${protocol.mode === 'extended' ? p.extendedHours : p.intermittentHours} ${this.translateService.instant('FASTING.HOURS')}`,
            right: cycle ? days(p.eatDays) : `${HOURS_PER_DAY - p.intermittentHours} ${this.translateService.instant('FASTING.HOURS')}`,
        };
    });
    private scheduleBoundaries(): { ratio: number; middle: number | null; endHours: number | null } {
        const plan = this.schedulePlan();
        if (plan.mode === 'extended') {
            return { ratio: COMPLETE_PROGRESS, middle: null, endHours: plan.extendedHours };
        }
        if (plan.mode === 'cyclic') {
            // Transitions require confirmation. Show the split by days without inventing a cycle end time.
            return { ratio: (plan.fastDays / (plan.fastDays + plan.eatDays)) * COMPLETE_PROGRESS, middle: null, endHours: null };
        }
        const ratio = (plan.intermittentHours / HOURS_PER_DAY) * COMPLETE_PROGRESS;
        const middle = ratio >= LEFT_LABEL_LIMIT && ratio <= RIGHT_LABEL_LIMIT ? plan.intermittentHours : null;
        return { ratio, middle, endHours: HOURS_PER_DAY };
    }
    protected readonly progress = computed(
        () => this.interval()?.progress ?? Math.min(COMPLETE_PROGRESS, Math.max(0, this.progressPercent())),
    );
    protected readonly primaryAlert = computed(() => this.alerts()[0] ?? null);
    protected readonly stageView = computed(() => {
        const session = this.session();
        if (session?.endedAtUtc !== null || this.isEatingPhase() || this.isPastTarget()) {
            return null;
        }

        return buildFastingTimerCardComputedState({
            session,
            elapsedMs: Math.max(0, this.now().getTime() - new Date(session.startedAtUtc).getTime()),
        }).stage;
    });
    protected readonly managementLabelKey = computed(() => {
        const session = this.session();
        return this.advance()?.actionKey ?? (session === null ? 'FASTING.END_FAST' : fastingEndKeys(session, this.now()).actionKey);
    });
    protected readonly phaseLabelKey = computed(() => {
        if (this.interval() !== null) {
            return this.showFood() ? 'FASTING.EATING_WINDOW' : 'FASTING.PHASES.BREAK';
        }
        const session = this.session();
        if (session?.planType === 'Extended') {
            return 'FASTING.EXTENDED_TYPE';
        }

        return this.isEatingPhase() ? 'FASTING.EATING_WINDOW' : 'FASTING.FASTING_WINDOW';
    });
    protected readonly nextPhaseLabelKey = computed<string | null>(() => {
        const session = this.session();
        if (session?.planType === 'Extended') {
            return null;
        }
        if (session?.planType === 'Cyclic') {
            if (session.occurrenceKind === 'EatDay' && this.interval() === null && session.plannedDurationHours < HOURS_PER_DAY) {
                return 'FASTING.PHASES.BREAK';
            }
            const day = cyclicDayView(session);
            if (day !== null) {
                return day.nextKey;
            }
        }

        return this.isEatingPhase() ? 'FASTING.FASTING_WINDOW' : 'FASTING.EATING_WINDOW';
    });
    protected readonly displayedProtocol = computed<FastingProtocolPreview>(() => {
        const session = this.session();
        if (session === null) {
            return this.selectedProtocol();
        }
        if (session.planType === 'Cyclic') {
            return { mode: 'cyclic', fastDays: session.cyclicFastDays ?? 1, eatDays: session.cyclicEatDays ?? 1 };
        }
        return { mode: session.planType === 'Extended' ? 'extended' : 'intermittent', durationHours: session.plannedDurationHours };
    });
    protected readonly flowView = computed<FastingLabel>((): FastingLabel => {
        const protocol = this.displayedProtocol();
        if (protocol.mode === 'cyclic') {
            return { key: 'FASTING.REDESIGN.CYCLIC_FLOW', params: { fastDays: protocol.fastDays, eatDays: protocol.eatDays } };
        }
        const fastHours = protocol.durationHours;
        if (protocol.mode === 'extended') {
            return { key: 'FASTING.REDESIGN.EXTENDED_FLOW', params: { hours: fastHours } };
        }

        return {
            key: 'FASTING.REDESIGN.INTERMITTENT_FLOW',
            params: { fastHours, eatHours: Math.max(0, HOURS_PER_DAY - fastHours) },
        };
    });
    protected readonly protocolLabel = computed(() => {
        this.languageChange();
        const protocol = this.displayedProtocol();
        if (protocol.mode === 'cyclic') {
            return `${protocol.fastDays}:${protocol.eatDays}`;
        }

        const duration = protocol.durationHours;
        return protocol.mode === 'extended' || duration >= HOURS_PER_DAY
            ? `${duration} ${this.translateService.instant('FASTING.HOURS')}`
            : `${duration}:${HOURS_PER_DAY - duration}`;
    });
    protected readonly targetAt = computed(() => {
        const session = this.session();
        if (session === null) {
            return null;
        }

        return new Date(new Date(session.startedAtUtc).getTime() + session.plannedDurationHours * MS_PER_HOUR);
    });
    protected readonly showNotes = computed(() => {
        const session = this.session();
        return (
            session !== null &&
            (session.checkInAtUtc !== null || session.checkIns.length > 0 || Boolean(session.notes) || Boolean(session.checkInNotes))
        );
    });
    protected readonly wellbeing = computed((): FastingLabel => {
        const session = this.session();
        if (session === null) {
            return { key: 'FASTING.REDESIGN.SESSION_DETAILS_TITLE', params: {} };
        }

        const symptoms = [...session.symptoms, ...session.checkIns.flatMap(checkIn => checkIn.symptoms)];
        if (symptoms.some(symptom => symptom !== 'good')) {
            return { key: 'FASTING.REDESIGN.WELLBEING_SYMPTOMS', params: {} };
        }

        const latest = session.checkIns.reduce<FastingSession['checkIns'][number] | null>(
            (current, item) => (current === null || Date.parse(item.checkedInAtUtc) > Date.parse(current.checkedInAtUtc) ? item : current),
            null,
        );
        const ratings = latest ?? (session.checkInAtUtc !== null ? session : null);
        if (ratings !== null && ratings.hungerLevel !== null && ratings.energyLevel !== null && ratings.moodLevel !== null) {
            return {
                key: 'FASTING.REDESIGN.WELLBEING_RATINGS',
                params: { hunger: ratings.hungerLevel, energy: ratings.energyLevel, mood: ratings.moodLevel, max: MAX_CHECK_IN_LEVEL },
            };
        }
        return {
            key: symptoms.includes('good') ? 'FASTING.REDESIGN.WELLBEING_GOOD' : 'FASTING.REDESIGN.SESSION_DETAILS_TITLE',
            params: {},
        };
    });
    protected readonly recentSessions = computed(() => {
        const currentSession = this.session();
        const history = this.history();
        if (currentSession?.endedAtUtc === null) {
            return [currentSession, ...history.filter(item => item.id !== currentSession.id)].slice(0, RECENT_SESSIONS_LIMIT);
        }

        return history.slice(0, RECENT_SESSIONS_LIMIT);
    });
    protected readonly currentLocale = computed(() => {
        this.languageChange();
        return this.translateService.currentLang() ?? 'en';
    });
    protected readonly rhythmDays = computed<RhythmDay[]>(() => {
        this.languageChange();
        return buildRhythmDays(this.history(), this.today(), this.timeZone(), (key, params) => this.translateService.instant(key, params));
    });

    protected readonly sessionDurationView = getFastingDurationDisplay;

    protected readonly recentRows = computed(() =>
        this.recentSessions().map(session => ({
            session,
            icon: session.planType === 'Cyclic' ? 'calendar_today' : session.planType === 'Intermittent' ? 'dark_mode' : 'timer',
            dateLabel: new Intl.DateTimeFormat(this.currentLocale(), { timeZone: this.timeZone(), day: 'numeric', month: 'short' }).format(
                new Date(session.startedAtUtc),
            ),
            time: fastingTime(new Date(session.startedAtUtc), this.timeZone()),
            duration: computed(() => this.sessionDurationView(session, session.endedAtUtc === null ? this.now() : undefined)),
            typeLabelKey: this.historyTypeLabelKey(session),
            protocolLabel: this.historyProtocolLabel(session),
            statusKey: this.historyStatusKey(session),
        })),
    );
    protected historyStatusKey(session: FastingSession): string {
        return isFastingEndedEarly(session) ? 'FASTING.BADGE_ENDED_EARLY' : `FASTING.BADGE_${session.status.toUpperCase()}`;
    }

    protected historyTypeLabelKey(session: FastingSession): string {
        switch (session.planType) {
            case 'Cyclic': {
                return cyclicDayView(session)?.key ?? 'FASTING.CYCLIC_TYPE';
            }
            case 'Extended': {
                return 'FASTING.EXTENDED_TYPE';
            }
            case 'Intermittent': {
                return 'FASTING.INTERMITTENT_TYPE';
            }
        }
    }

    protected historyProtocolLabel(session: FastingSession): string {
        this.languageChange();
        if (session.planType === 'Cyclic') {
            const position = cyclicDayView(session)?.position ?? null;
            if (position !== null) {
                return position;
            }
            const cycle = `${session.cyclicFastDays ?? 1}:${session.cyclicEatDays ?? 1}`;
            const eatingWindow = `${session.cyclicEatDayFastHours ?? DEFAULT_CYCLIC_FAST_HOURS}:${
                session.cyclicEatDayEatingWindowHours ?? HOURS_PER_DAY - DEFAULT_CYCLIC_FAST_HOURS
            }`;
            return `${cycle} · ${eatingWindow}`;
        }

        if (session.planType === 'Extended') {
            return `${session.plannedDurationHours} ${this.translateService.instant('FASTING.HOURS')}`;
        }

        return `${session.plannedDurationHours}:${Math.max(0, HOURS_PER_DAY - session.plannedDurationHours)}`;
    }

    private isEatingPhase(): boolean {
        const occurrenceKind = this.session()?.occurrenceKind;
        return occurrenceKind === 'EatingWindow' || occurrenceKind === 'EatDay';
    }
}

function buildRhythmDays(
    history: FastingSession[],
    now: Date,
    timeZone: string | undefined,
    translate: (key: string, params?: Record<string, number>) => string,
): RhythmDay[] {
    const weekStart = startOfLocalWeek(now);
    const weekEnd = addLocalDays(weekStart, RHYTHM_DAY_COUNT);
    const sessionsByDay = new Map<number, FastingSession[]>();

    for (const session of history) {
        if (
            (session.status !== 'Completed' && session.status !== 'Interrupted') ||
            session.occurrenceKind === 'EatDay' ||
            session.occurrenceKind === 'EatingWindow'
        ) {
            continue;
        }

        const startedAt = new Date(`${fastingDayKey(new Date(session.startedAtUtc), timeZone)}T12:00:00`);
        if (!Number.isFinite(startedAt.getTime()) || startedAt < weekStart || startedAt >= weekEnd) {
            continue;
        }

        const dayKey = startOfLocalDay(startedAt).getTime();
        const sessions = sessionsByDay.get(dayKey) ?? [];
        sessions.push(session);
        sessionsByDay.set(dayKey, sessions);
    }

    return Array.from({ length: RHYTHM_DAY_COUNT }, (_, index) => {
        const daySessions = sessionsByDay.get(addLocalDays(weekStart, index).getTime()) ?? [];
        return buildRhythmDay(index, daySessions, translate);
    });
}

function sessionTargetProgress(session: FastingSession): number {
    return calculateFastingProgressPercent(calculateFastingElapsedMs(session), session.plannedDurationHours * MS_PER_HOUR);
}

function buildRhythmDay(
    index: number,
    sessions: FastingSession[],
    translate: (key: string, params?: Record<string, number>) => string,
): RhythmDay {
    const [firstSession] = sessions;
    if (firstSession === undefined) {
        return {
            dayKey: `FASTING.REDESIGN.DAY_${index + 1}`,
            durationLabel: '-',
            progress: 0,
            count: 0,
            reached: 0,
            marked: 0,
            durationHours: 0,
            completed: false,
        };
    }

    const completedCount = sessions.filter(
        session => session.status === 'Completed' && sessionTargetProgress(session) >= COMPLETE_PROGRESS,
    ).length;
    const progress = sessions.reduce((sum, session) => sum + sessionTargetProgress(session), 0) / sessions.length;
    const durationLabel =
        sessions.length === 1
            ? formatRhythmProtocol(firstSession, translate)
            : translate('FASTING.REDESIGN.SESSIONS_COUNT', { count: sessions.length });

    return {
        dayKey: `FASTING.REDESIGN.DAY_${index + 1}`,
        durationLabel,
        progress,
        completed: completedCount === sessions.length,
        count: sessions.length,
        reached: completedCount,
        marked: sessions.filter(s => s.checkInAtUtc !== null || s.checkIns.length > 0).length,
        durationHours: sessions.reduce((sum, s) => sum + calculateFastingElapsedMs(s) / MS_PER_HOUR, 0),
    };
}

function formatRhythmProtocol(session: FastingSession, translate: (key: string) => string): string {
    return session.planType === 'Extended'
        ? `${session.plannedDurationHours} ${translate('FASTING.HOURS')}`
        : `${session.plannedDurationHours}:${Math.max(0, HOURS_PER_DAY - session.plannedDurationHours)}`;
}

function startOfLocalWeek(date: Date): Date {
    const day = startOfLocalDay(date);
    const mondayOffset = (day.getDay() + RHYTHM_DAY_COUNT - 1) % RHYTHM_DAY_COUNT;
    return addLocalDays(day, -mondayOffset);
}

function startOfLocalDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addLocalDays(date: Date, days: number): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}
