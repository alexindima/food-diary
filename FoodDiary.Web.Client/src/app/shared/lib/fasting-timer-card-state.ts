import type { FastingSession } from '../models/fasting.data';
import { type FastingStagePresentation, resolveFastingStage } from './fasting-stage';
import { buildFastingTimeline } from './fasting-timeline';
import { MINUTES_PER_HOUR, MS_PER_SECOND, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from './time.constants';

const TIME_PAD_LENGTH = 2;

export type FastingTimerCardComputedState = {
    progressPercent: number;
    elapsedFormatted: string;
    remainingFormatted: string;
    remainingLabelKey: string;
    isOvertime: boolean;
    showStageProgress: boolean;
    ringColor: string | null;
    stage: FastingStagePresentation | null;
    nextStageFormatted: string | null;
};

export type FastingTimerCardComputedStateInput = {
    session: FastingSession | null;
    elapsedMs: number;
};

export function buildFastingTimerCardComputedState(input: FastingTimerCardComputedStateInput): FastingTimerCardComputedState {
    const { session, elapsedMs } = input;
    const timeline = buildFastingTimeline(session, elapsedMs);
    const stage = session === null || timeline.eating ? null : resolveFastingStage(timeline.elapsedMs, timeline.durationHours);
    const nextInMs = stage?.nextInMs ?? null;
    return {
        progressPercent: timeline.position,
        elapsedFormatted: formatFastingDuration(timeline.elapsedMs),
        remainingFormatted: formatFastingDuration(Math.max(0, timeline.remainingMs)),
        remainingLabelKey: 'FASTING.REMAINING',
        isOvertime: timeline.durationHours > 0 && timeline.remainingMs < 0,
        showStageProgress: !timeline.eating,
        ringColor: timeline.eating ? 'var(--fd-color-green-500)' : (stage?.color ?? null),
        stage,
        nextStageFormatted: nextInMs === null ? null : formatFastingDuration(nextInMs),
    };
}

export function formatFastingDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / MS_PER_SECOND);
    const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
    const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / MINUTES_PER_HOUR);
    const seconds = totalSeconds % SECONDS_PER_MINUTE;
    return `${String(hours).padStart(TIME_PAD_LENGTH, '0')}:${String(minutes).padStart(TIME_PAD_LENGTH, '0')}:${String(seconds).padStart(TIME_PAD_LENGTH, '0')}`;
}
