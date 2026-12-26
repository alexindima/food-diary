import {
    calculateCycleDayNumber,
    cycleDateKey,
    isCycleHistoryGap,
    resolveCyclePredictionRange,
    resolveCycleStartDateKey,
} from '../../../../shared/lib/cycle-calendar.utils';
import { parseCalendarDateUtc } from '../../../../shared/lib/local-date.utils';
import {
    BLEEDING_TYPE_BLEEDING,
    CYCLE_TRACKING_MODE_NO_PERIOD,
    CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION,
    CYCLE_TRACKING_MODE_PREGNANCY,
    type CyclePredictions,
    type CycleResponse,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
} from '../../../../shared/models/cycle.data';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';

const WEEK_LENGTH = 7;
const DATE_LENGTH = 10;

function covers(start: string, end: string | null | undefined, key: string): boolean {
    const from = cycleDateKey(start);
    // An episode with no end records its start, not continuous bleeding until today.
    return from !== null && from <= key && key <= (cycleDateKey(end) ?? from);
}

function mondayOf(date: Date): Date {
    const monday = new Date(date);
    monday.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + WEEK_LENGTH - 1) % WEEK_LENGTH));
    return monday;
}

function loggedDates(cycle: CycleResponse): Set<string | null> {
    return new Set([
        ...cycle.bleedingEntries.map(entry => cycleDateKey(entry.date)),
        ...cycle.symptoms.map(entry => cycleDateKey(entry.date)),
        ...cycle.fertilitySignals.map(entry => cycleDateKey(entry.date)),
        ...(cycle.dayNotes ?? []).map(entry => cycleDateKey(entry.date)),
    ]);
}

function formatDates(start: string, end: string, locale: string, today: string): string {
    const from = parseCalendarDateUtc(start);
    const to = parseCalendarDateUtc(end);
    if (from === null || to === null) {
        return '';
    }
    const includeYear =
        from.getUTCFullYear() !== to.getUTCFullYear() || from.getUTCFullYear() !== parseCalendarDateUtc(today)?.getUTCFullYear();
    const formatter = new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: includeYear || from.getUTCMonth() !== to.getUTCMonth() ? 'short' : 'long',
        year: includeYear ? 'numeric' : undefined,
        timeZone: 'UTC',
    });
    return start === end ? formatter.format(from) : formatter.formatRange(from, to);
}

function predictionPaused(cycle: CycleResponse, predictions: CyclePredictions | null): boolean {
    return (
        cycle.mode === CYCLE_TRACKING_MODE_NO_PERIOD ||
        cycle.mode === CYCLE_TRACKING_MODE_PREGNANCY ||
        cycle.mode === CYCLE_TRACKING_MODE_POSTPARTUM_LACTATION ||
        predictions?.reasonCodes?.includes('prediction_paused_by_state') === true
    );
}

type WeekInput = {
    cycle: CycleResponse;
    predictions: CyclePredictions | null;
    reference: string;
    selected: string;
    today: string;
    locale: string;
};

type Forecast = ReturnType<typeof resolveCyclePredictionRange>;
type WeekDay = {
    key: string;
    day: number;
    weekday: string;
    label: string;
    disabled: boolean;
    current: boolean;
    period: boolean;
    forecast: boolean;
    hasEntry: boolean;
    status: string;
    confirmed: boolean;
};
type Summary = {
    number: number | null;
    lastStart: string;
    title: string;
    description: string;
    value: string;
};
type CycleWeek = Summary & {
    cycle: CycleResponse;
    days: WeekDay[];
    date: CalendarDate;
    dateLabel: string;
    period: boolean;
    canConfirm: boolean;
    recorded: boolean;
    status: string;
    action: string;
    future: boolean;
};

function dayStatus(period: boolean, forecast: boolean, recorded: boolean): string {
    if (period) {
        return 'CYCLE_CARD.PERIOD';
    }
    if (forecast) {
        return 'CYCLE_CARD.FORECAST';
    }
    return recorded ? 'CYCLE_CARD.RECORDED' : 'CYCLE_CARD.EMPTY';
}

function weekDays(input: WeekInput, date: Date, range: Forecast): WeekDay[] {
    const { cycle, selected, today, locale } = input;
    const monday = mondayOf(date);
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
    const accessibleDate = new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
    const logged = loggedDates(cycle);
    const bleeding = new Set(
        cycle.bleedingEntries.filter(entry => entry.type === BLEEDING_TYPE_BLEEDING).map(entry => cycleDateKey(entry.date)),
    );
    const episodes = cycle.menstrualEpisodes ?? [];
    return Array.from({ length: WEEK_LENGTH }, (_, index) => {
        const current = new Date(monday);
        current.setUTCDate(monday.getUTCDate() + index);
        const key = current.toISOString().slice(0, DATE_LENGTH);
        const episode = episodes.find(item => covers(item.startDate, item.endDate, key));
        const period = episode !== undefined || bleeding.has(key);
        const hasEntry = period || logged.has(key);
        const forecast = !period && range !== null && range.start <= key && key <= range.end;
        return {
            key,
            weekday: weekday.format(current),
            day: current.getUTCDate(),
            label: accessibleDate.format(current),
            disabled: key > today,
            current: key === selected,
            period,
            forecast,
            hasEntry,
            status: dayStatus(period, forecast, hasEntry),
            confirmed: episode?.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED,
        };
    });
}

function periodDescription(input: WeekInput): Pick<Summary, 'description' | 'value'> {
    const episode = input.cycle.menstrualEpisodes?.find(item => covers(item.startDate, item.endDate, input.selected));
    const start = cycleDateKey(episode?.startDate);
    return start === null
        ? { description: 'CYCLE_CARD.PERIOD', value: '' }
        : { description: 'CYCLE_CARD.PERIOD_START', value: formatDates(start, start, input.locale, input.today) };
}

function describeWeek(input: WeekInput, start: string | null, range: Forecast, state: { paused: boolean; period: boolean }): Summary {
    const { paused, period } = state;
    const { selected, locale, today, predictions } = input;
    const summary = {
        number: paused ? null : calculateCycleDayNumber(start, selected),
        lastStart: '',
        title: 'CYCLE_CARD.LEARNING',
        value: '',
    };
    if (paused) {
        return { ...summary, title: 'CYCLE_CARD.PAUSED', description: 'CYCLE_CARD.PAUSED_HINT' };
    }
    if (period) {
        return { ...summary, ...periodDescription(input) };
    }
    if ((range !== null && selected > range.end) || isCycleHistoryGap(start, selected, range)) {
        return {
            ...summary,
            number: null,
            lastStart: start === null ? '' : formatDates(start, start, locale, today),
            title: 'CYCLE_CARD.NO_FORECAST',
            description: 'CYCLE_CARD.EXPIRED',
        };
    }
    if (range !== null) {
        return { ...summary, description: 'CYCLE_CARD.FORECAST', value: formatDates(range.start, range.end, locale, today) };
    }
    if (hasAmbiguousHistory(predictions)) {
        return { ...summary, title: 'CYCLE_CARD.NO_FORECAST', description: 'CYCLE_CARD.CHECK_JOURNAL' };
    }
    return { ...summary, description: 'CYCLE_CARD.LEARNING_HINT' };
}

function hasAmbiguousHistory(predictions: CyclePredictions | null): boolean {
    return predictions?.reasonCodes?.includes('ambiguous_episode_history') === true;
}

function forecastForDay(input: WeekInput, start: string | null, paused: boolean): Forecast {
    // A weekly selection can cross a recorded start. The snapshot forecast only belongs to its own cycle.
    if (paused || start !== resolveCycleStartDateKey(input.cycle, input.reference)) {
        return null;
    }
    return resolveCyclePredictionRange(input.predictions);
}

export function buildCycleWeek(input: WeekInput): CycleWeek | null {
    const { cycle, selected, locale, today } = input;
    const date = parseCalendarDateUtc(selected);
    if (date === null) {
        return null;
    }
    const paused = predictionPaused(cycle, input.predictions);
    const start = resolveCycleStartDateKey(cycle, selected);
    const range = forecastForDay(input, start, paused);
    const days = weekDays(input, date, range !== null && selected > range.end ? null : range);
    const current = days.find(day => day.current);
    if (current === undefined) {
        return null;
    }
    return {
        ...describeWeek(input, start, range, { paused, period: current.period }),
        cycle,
        days,
        date: calendarDate(selected),
        dateLabel: formatDates(selected, selected, locale, today),
        period: current.period,
        canConfirm: !paused && !current.confirmed,
        recorded: current.hasEntry,
        status: current.hasEntry ? 'CYCLE_CARD.RECORDED' : selected === today ? 'CYCLE_CARD.TODAY_EMPTY' : 'CYCLE_CARD.EMPTY',
        action: current.hasEntry ? 'CYCLE_CARD.EDIT' : 'CYCLE_CARD.ADD',
        future: current.disabled,
    };
}
