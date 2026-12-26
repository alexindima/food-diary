import {
    CYCLE_TRACKING_MODE_PERIMENOPAUSE,
    CYCLE_TRACKING_MODE_PERIOD_TRACKING,
    CYCLE_TRACKING_MODE_TRYING_TO_CONCEIVE,
    type CyclePredictions,
    type CycleResponse,
} from '../models/cycle.data';
import { formatDateInputValue, parseCalendarDateUtc } from './local-date.utils';
import { MS_PER_DAY } from './time.constants';

const CALENDAR_DATE_LENGTH = 10;

export function cycleDateKey(value: Date | string | null | undefined): string | null {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : formatDateInputValue(value);
    }
    // An API timestamp carries a calendar label, even when encoded as UTC midnight.
    return parseCalendarDateUtc(value)?.toISOString().slice(0, CALENDAR_DATE_LENGTH) ?? null;
}

export function resolveCyclePredictionRange(prediction: CyclePredictions | null | undefined): { start: string; end: string } | null {
    if (prediction === undefined || prediction === null || prediction.reasonCodes?.includes('prediction_paused_by_state') === true) {
        return null;
    }
    const start = cycleDateKey(prediction.nextPeriodStartFrom);
    const end = cycleDateKey(prediction.nextPeriodStartTo ?? prediction.nextPeriodStartFrom);
    return start !== null && end !== null && end >= start ? { start, end } : null;
}

export function resolveCycleStartDateKey(
    cycle: Pick<CycleResponse, 'mode' | 'menstrualEpisodes'>,
    referenceDateKey: string,
): string | null {
    if (
        cycle.mode !== CYCLE_TRACKING_MODE_PERIOD_TRACKING &&
        cycle.mode !== CYCLE_TRACKING_MODE_TRYING_TO_CONCEIVE &&
        cycle.mode !== CYCLE_TRACKING_MODE_PERIMENOPAUSE
    ) {
        return null;
    }

    let lastStart: string | null = null;
    for (const episode of cycle.menstrualEpisodes ?? []) {
        const key = cycleDateKey(episode.startDate);
        if (key !== null && key <= referenceDateKey && (lastStart === null || key > lastStart)) {
            lastStart = key;
        }
    }
    return lastStart;
}

export function calculateCycleDayNumber(startDateKey: string | null, dateKey: string): number | null {
    const start = parseCalendarDateUtc(startDateKey);
    const date = parseCalendarDateUtc(dateKey);
    if (start === null || date === null || date < start) {
        return null;
    }
    // A new cycle starts only with a recorded episode, even if a forecast window has passed.
    return (date.getTime() - start.getTime()) / MS_PER_DAY + 1;
}

// Display rule only. After two full calendar months without a new start, show
// the last recorded date instead of claiming that this is still the same cycle.
export function isCycleHistoryGap(start: string | null, selected: string, range: { end: string } | null): boolean {
    const recorded = parseCalendarDateUtc(start);
    if (start === null || recorded === null) {
        return false;
    }
    if (range !== null && range.end >= start) {
        return selected > range.end;
    }
    const monthsWithoutStart = 2;
    recorded.setUTCMonth(recorded.getUTCMonth() + monthsWithoutStart);
    return selected >= formatCalendarKey(recorded);
}

function formatCalendarKey(date: Date): string {
    return date.toISOString().slice(0, CALENDAR_DATE_LENGTH);
}
