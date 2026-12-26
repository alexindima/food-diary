import { cycleDateKey, resolveCyclePredictionRange, resolveCycleStartDateKey } from '../../../../shared/lib/cycle-calendar.utils';
import { formatDateInputValue, parseCalendarDateUtc } from '../../../../shared/lib/local-date.utils';
import {
    CYCLE_REPRODUCTIVE_STATE_CYCLING,
    CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE,
    CYCLE_TRACKING_MODE_NO_PERIOD,
    CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION,
    CYCLE_TRACKING_MODE_PREGNANCY,
    type CycleResponse,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    type MenstrualEpisode,
} from '../../../../shared/models/cycle.data';
import type { CycleOverviewViewModel, CyclePredictionViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

// Only a shortcut for recent starts. A missing end never means ongoing bleeding.
const END_SHORTCUT_DAYS = 14;

type HeroInput = {
    cycle: CycleResponse;
    overview: CycleOverviewViewModel;
    today: Date;
    locale: string;
    prediction: CyclePredictionViewModel | null;
};

type Headline = {
    caption: string;
    title: string;
    hint: string;
    periodAction: string | null;
};

type Forecast = {
    caption: string;
    title: string;
    hint: string;
    details?: boolean;
};

type HeroView = Headline & {
    openEpisode: MenstrualEpisode | null;
    forecast: Forecast;
    params: { today: string; start: string; day: number | null; range: string; count: number };
};

function tracksPeriods(cycle: CycleResponse): boolean {
    return (
        cycle.mode !== CYCLE_TRACKING_MODE_PREGNANCY &&
        cycle.mode !== CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION &&
        cycle.mode !== CYCLE_TRACKING_MODE_NO_PERIOD &&
        (cycle.reproductiveState === CYCLE_REPRODUCTIVE_STATE_CYCLING || cycle.reproductiveState === CYCLE_REPRODUCTIVE_STATE_PERIMENOPAUSE)
    );
}

function headline(input: HeroInput, open: MenstrualEpisode | null, recordedThroughToday: boolean): Headline {
    const { cycle, overview } = input;
    if (!tracksPeriods(cycle)) {
        return { caption: 'CYCLE_HERO.TODAY', title: 'CYCLE_HERO.JOURNAL', hint: 'CYCLE_HERO.LOG_HINT', periodAction: null };
    }
    if (overview.lastStartLabel !== undefined) {
        return {
            caption: 'CYCLE_HERO.LAST_START',
            title: 'CYCLE_HERO.DATE',
            hint: 'CYCLE_HERO.GAP_HINT',
            periodAction: 'CYCLE_HERO.UPDATE_DATES',
        };
    }
    if (overview.cycleDayNumber === null) {
        return {
            caption: 'CYCLE_HERO.FIRST',
            title: 'CYCLE_HERO.ASK_START',
            hint: 'CYCLE_HERO.LATER',
            periodAction: 'CYCLE_HERO.SET_DATE',
        };
    }
    const action = open === null ? 'CYCLE_HERO.START' : 'CYCLE_HERO.END';
    return {
        caption: 'CYCLE_HERO.TODAY',
        title: 'CYCLE_HERO.DAY',
        hint: 'CYCLE_HERO.START_DATE',
        periodAction: recordedThroughToday ? null : action,
    };
}

function forecastPanel(input: HeroInput, hasRange: boolean, recent: boolean, recordedThroughToday: boolean): Forecast {
    const reason = input.prediction?.limitedReasonKey;
    if (reason === 'CYCLE_TRACKING.PREDICTIONS_PAUSED' || !tracksPeriods(input.cycle)) {
        return { caption: 'CYCLE_HERO.FORECAST', title: 'CYCLE_HERO.PAUSED', hint: 'CYCLE_HERO.PAUSED_HINT' };
    }
    if (recent || recordedThroughToday) {
        return {
            caption: 'CYCLE_HERO.PERIOD',
            title: recordedThroughToday ? 'CYCLE_HERO.RECORDED_TODAY' : 'CYCLE_HERO.NO_END',
            hint: recordedThroughToday ? 'CYCLE_HERO.REVIEW_DATES' : 'CYCLE_HERO.LATER',
            details: recordedThroughToday,
        };
    }
    return forecastEstimate(input, hasRange);
}

function forecastEstimate({ overview, prediction }: HeroInput, hasRange: boolean): Forecast {
    const reason = prediction?.limitedReasonKey;
    if (hasRange && overview.cycleDayNumber !== null) {
        return {
            caption: 'CYCLE_HERO.POSSIBLE_START',
            title: 'CYCLE_HERO.RANGE',
            hint: prediction !== null && prediction.completedCycleCount > 0 ? 'CYCLE_HERO.COUNT' : 'CYCLE_HERO.BY_HISTORY',
            details: true,
        };
    }
    if (
        reason === 'CYCLE_TRACKING.PREDICTIONS_EXPIRED' ||
        reason === 'CYCLE_TRACKING.PREDICTIONS_AMBIGUOUS' ||
        overview.lastStartLabel !== undefined
    ) {
        return { caption: 'CYCLE_HERO.FORECAST', title: 'CYCLE_HERO.UNAVAILABLE', hint: 'CYCLE_HERO.CHECK_DATES', details: true };
    }
    return { caption: 'CYCLE_HERO.FORECAST', title: 'CYCLE_HERO.LEARNING', hint: 'CYCLE_HERO.LEARNING_HINT' };
}

function predictionRange(input: HeroInput, today: string): string {
    const range = resolveCyclePredictionRange(input.prediction?.prediction);
    if (range === null || range.end < today || input.prediction?.hasPredictionRanges !== true) {
        return '';
    }
    const from = parseCalendarDateUtc(range.start);
    const to = parseCalendarDateUtc(range.end);
    if (from === null || to === null) {
        return '';
    }
    const dates = new Intl.DateTimeFormat(input.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return from.getUTCFullYear() === to.getUTCFullYear() ? dates.formatRange(from, to) : `${dates.format(from)} – ${dates.format(to)}`;
}

function recentOpenEpisode(latest: MenstrualEpisode | undefined, input: HeroInput): MenstrualEpisode | null {
    const day = input.overview.cycleDayNumber;
    if (latest === undefined || day === null || day > END_SHORTCUT_DAYS || !tracksPeriods(input.cycle)) {
        return null;
    }
    return latest.endDate === null || latest.endDate === undefined ? latest : null;
}

export function buildJournalHero(input: HeroInput): HeroView {
    const { cycle, today, locale, overview, prediction } = input;
    const todayKey = formatDateInputValue(today);
    const start = resolveCycleStartDateKey(cycle, todayKey);
    const date = parseCalendarDateUtc(start);
    const latest = cycle.menstrualEpisodes?.find(
        item => start !== null && item.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED && cycleDateKey(item.startDate) === start,
    );
    const openEpisode = recentOpenEpisode(latest, input);
    // Confirmation can carry over a recorded bleeding range without an explicit end-day choice.
    const recordedThroughToday = cycleDateKey(latest?.endDate) === todayKey;
    const range = predictionRange(input, todayKey);
    const dates = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return {
        ...headline(input, openEpisode, recordedThroughToday),
        forecast: forecastPanel(input, range !== '', openEpisode !== null, recordedThroughToday),
        openEpisode,
        params: {
            today: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(today),
            start: overview.lastStartLabel ?? (date === null ? '' : dates.format(date)),
            day: overview.cycleDayNumber,
            range,
            count: prediction?.completedCycleCount ?? 0,
        },
    };
}
