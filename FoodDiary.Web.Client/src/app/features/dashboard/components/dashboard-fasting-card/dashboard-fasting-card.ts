import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    type ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardHeaderDirective, FdUiCardTitleDirective, FdUiIconComponent } from 'fd-ui-kit';

import { FastingPanoramaComponent } from '../../../../components/shared/fasting-panorama/fasting-panorama';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { cycleBreak } from '../../../../shared/lib/fasting-phase';
import { fastingDayDistance, fastingMinute } from '../../../../shared/lib/fasting-time';
import { buildFastingCycle, buildFastingTimeline } from '../../../../shared/lib/fasting-timeline';
import { formatFastingDuration } from '../../../../shared/lib/fasting-timer-card-state';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import { buildFastingScale, fastingStampFormatter } from './dashboard-fasting-timeline';
import { FastingPlanComponent } from './fasting-plan';
import { FastingQuickCheckComponent } from './fasting-quick-check/fasting-quick-check';

type Panel = 'overview' | 'plan' | 'check-in';
const SECONDS_SUFFIX = -3;

@Component({
    selector: 'fd-dashboard-fasting-card',
    imports: [
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        TranslatePipe,
        FdUiIconComponent,
        FastingPanoramaComponent,
        FastingPlanComponent,
        FastingQuickCheckComponent,
    ],
    templateUrl: './dashboard-fasting-card.html',
    styleUrl: './dashboard-fasting-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardFastingCardComponent {
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);

    public readonly timeZone = input<string>();
    public readonly session = input.required<FastingSession | null>();
    public readonly navigate = output();
    public readonly refresh = output();

    protected readonly language = injectCurrentLanguage();
    private readonly planButton = viewChild<ElementRef<HTMLButtonElement>>('planButton');
    private readonly checkButton = viewChild<ElementRef<HTMLButtonElement>>('checkButton');
    private readonly now = signal(new Date());
    private readonly sessionId = computed(() => this.session()?.id);
    protected readonly panel = linkedSignal<Panel>(() => {
        this.sessionId();
        return 'overview';
    });
    private readonly pause = computed(() => {
        const session = this.session();
        return session === null ? null : cycleBreak(session, this.now());
    });
    private readonly isPaused = computed(() => this.pause() !== null);
    protected readonly showElapsed = linkedSignal(() => {
        this.sessionId();
        this.isPaused();
        return false;
    });
    private readonly currentMinute = computed(() => Math.floor(this.now().getTime() / MS_PER_MINUTE));
    protected readonly minuteOfDay = computed(() => fastingMinute(new Date(this.currentMinute() * MS_PER_MINUTE), this.timeZone()));
    protected readonly planTimeline = computed(() => {
        const session = this.session();
        const start = session !== null ? Date.parse(session.startedAtUtc) : Number.NaN;
        const end = session === null || session.endedAtUtc === null ? this.now().getTime() : Date.parse(session.endedAtUtc);
        const elapsed = Number.isFinite(end - start) ? Math.max(0, end - start) : 0;
        return buildFastingTimeline(session, elapsed);
    });
    protected readonly timeline = computed(() => {
        const timeline = this.planTimeline();
        const pause = this.pause();
        if (pause === null) {
            return timeline;
        }
        return {
            ...timeline,
            eating: false,
            durationHours: pause.hours,
            elapsedMs: pause.elapsedMs,
            remainingMs: pause.remainingMs,
            start: pause.start,
            end: pause.end,
            position: pause.progress,
        };
    });
    private readonly cycleDays = computed(() => buildFastingCycle(this.session()));
    protected readonly cycleProtocol = computed(() => {
        const days = this.cycleDays();
        if (days.length === 0) {
            return null;
        }
        this.language();
        const fast = days.filter(day => !day.eating).length;
        const day = days.find(item => item.current)?.day;
        return {
            ratio: `${fast}:${days.length - fast}`,
            label: this.translate.instant('DASHBOARD.FASTING_CARD.CYCLE_DAY', { day, total: days.length }),
        };
    });
    protected readonly protocol = computed(() => {
        this.language();
        const session = this.session();
        const axis = this.planTimeline();
        if (session === null) {
            return '';
        }
        if (axis.intermittent && axis.durationHours < HOURS_PER_DAY && !axis.eating) {
            return `${axis.durationHours}:${HOURS_PER_DAY - axis.durationHours}`;
        }
        const cycle = this.cycleProtocol();
        return cycle === null ? this.hours(axis.durationHours) : `${cycle.ratio} · ${cycle.label}`;
    });
    protected readonly phaseIcon = computed(() => (this.isPaused() ? 'schedule' : this.timeline().eating ? 'restaurant' : 'bedtime'));
    protected readonly phaseTitle = computed(() =>
        this.isPaused() ? 'FASTING.PHASES.BREAK' : this.timeline().eating ? 'FASTING.EATING_WINDOW' : 'FASTING.TITLE',
    );
    protected readonly over = computed(() => this.timeline().remainingMs < 0);
    protected readonly canOpenFasting = computed(() => this.over() && this.session()?.endedAtUtc === null);
    protected readonly timerLabel = computed(() => {
        if (this.showElapsed()) {
            return 'DASHBOARD.FASTING_CARD.ELAPSED';
        }
        if (this.isPaused()) {
            return this.timeline().remainingMs === 0 ? 'FASTING.PHASES.DAY_READY' : 'FASTING.PHASES.NEXT_DAY';
        }
        if (this.over()) {
            return 'DASHBOARD.FASTING_CARD.OVER';
        }
        const axis = this.timeline();
        if (axis.eating) {
            return 'DASHBOARD.FASTING_CARD.UNTIL_WINDOW_END';
        }
        const days = this.cycleDays();
        if (days.length === 0) {
            return 'DASHBOARD.FASTING_CARD.UNTIL_GOAL';
        }
        const current = days.findIndex(day => day.current);
        return days[current + 1]?.eating === true ? 'DASHBOARD.FASTING_CARD.UNTIL_EATING' : 'DASHBOARD.FASTING_CARD.UNTIL_DAY_END';
    });
    protected readonly markIcon = computed(() => {
        if (this.showElapsed()) {
            return this.phaseIcon();
        }
        if (this.timerLabel() === 'DASHBOARD.FASTING_CARD.UNTIL_EATING') {
            return 'restaurant';
        }
        return this.timeline().eating ? 'bedtime' : 'flag';
    });
    protected readonly toggleLabel = computed(() => {
        if (!this.showElapsed()) {
            return 'DASHBOARD.FASTING_CARD.SHOW_ELAPSED';
        }
        return this.over() ? 'DASHBOARD.FASTING_CARD.SHOW_OVERTIME' : 'DASHBOARD.FASTING_CARD.SHOW_REMAINING';
    });
    protected readonly elapsed = computed(() => formatFastingDuration(this.timeline().elapsedMs));
    protected readonly clock = computed(() => {
        const remaining = this.timeline().remainingMs;
        const countdown = Math.ceil(remaining / MS_PER_SECOND) * MS_PER_SECOND;
        const value = this.showElapsed() ? this.elapsed() : formatFastingDuration(Math.abs(countdown));
        const prefix = !this.showElapsed() && this.over() ? '+' : '';
        return { main: prefix + value.slice(0, SECONDS_SUFFIX), seconds: value.slice(SECONDS_SUFFIX) };
    });
    private readonly stamp = computed(() => fastingStampFormatter(this.language(), this.timeZone()));
    protected readonly startStamp = computed(() => this.stamp()(this.timeline().start));
    protected readonly endStamp = computed(() => this.stamp()(this.timeline().end));
    protected readonly mark = computed(() => {
        const axis = this.timeline();
        const date = this.showElapsed() ? axis.start : axis.end;
        if (date === null) {
            return '—';
        }
        const distance = fastingDayDistance(date, this.now(), this.timeZone());
        const label = distance === 0 ? 'TODAY' : distance === 1 ? 'TOMORROW' : distance === -1 ? 'YESTERDAY' : 'DATE_AT';
        const stamp = this.showElapsed() ? this.startStamp() : this.endStamp();
        return this.translate.instant(`DASHBOARD.FASTING_CARD.${label}`, { time: stamp.time, date: stamp.day });
    });
    protected readonly checkInTime = computed(() => {
        const value = this.session()?.checkInAtUtc;
        return value !== undefined && value !== null && Number.isFinite(Date.parse(value)) ? this.stamp()(new Date(value)).time : null;
    });
    protected readonly summary = computed(() => {
        this.language();
        const axis = this.timeline();
        const swapped = this.showElapsed();
        const total = this.hours(axis.durationHours);
        const left = Math.abs(axis.remainingMs);
        const time = this.shortDuration(swapped ? left : axis.elapsedMs);
        const label =
            swapped && this.over() ? 'DASHBOARD.FASTING_CARD.OVER' : swapped ? 'FASTING.REMAINING' : 'DASHBOARD.FASTING_CARD.ELAPSED';
        return { label, time, total };
    });
    protected readonly percent = computed(() => Math.round(this.timeline().position));
    private readonly duration = computed(() => this.timeline().durationHours);
    protected readonly scale = computed(() => buildFastingScale(this.duration()));
    protected readonly segments = computed(() => {
        const elapsed = this.timeline().elapsedMs / MS_PER_HOUR;
        return this.scale().segments.map(segment => ({
            ...segment,
            fill: Math.max(0, Math.min(1, (elapsed - segment.offset) / segment.hours)) * PERCENT_MULTIPLIER,
        }));
    });

    public constructor() {
        effect(onCleanup => {
            if (this.session()?.endedAtUtc !== null) {
                return;
            }
            this.now.set(new Date());
            const interval = setInterval(() => {
                this.now.set(new Date());
            }, MS_PER_SECOND);
            onCleanup(() => {
                clearInterval(interval);
            });
        });
    }

    protected closePanel(): void {
        const button = this.panel() === 'plan' ? this.planButton : this.checkButton;
        this.panel.set('overview');
        afterNextRender(() => button()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
    }

    private hours(value: number): string {
        return `${value} ${this.translate.instant('FASTING.HOURS')}`;
    }
    private shortDuration(ms: number): string {
        const hours = Math.floor(ms / MS_PER_HOUR);
        const minutes = Math.floor(ms / MS_PER_MINUTE) % MINUTES_PER_HOUR;
        const hoursText = hours > 0 ? this.hours(hours) : '';
        const minutesText = hours === 0 || minutes > 0 ? `${minutes} ${this.translate.instant('FASTING.MINUTES')}` : '';
        return [hoursText, minutesText].filter(Boolean).join(' ');
    }
}
