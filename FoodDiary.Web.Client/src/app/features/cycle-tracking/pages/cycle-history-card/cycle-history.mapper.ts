import { parseCalendarDateUtc } from '../../../../shared/lib/local-date.utils';
import { MS_PER_DAY } from '../../../../shared/lib/time.constants';
import {
    BLEEDING_TYPE_BLEEDING,
    CYCLE_FLOW_NONE,
    type CycleResponse,
    MENSTRUAL_EPISODE_STATUS_CONFIRMED,
    type MenstrualEpisode,
} from '../../../../shared/models/cycle.data';

const RECENT_CYCLES = 3;
// Each tile represents one day. Keep long intervals as exact dates and duration instead of truncating or compressing them.
const MAX_DAY_TILES = 60;
const PERCENT = 100;

type Boundary = { start: number; episode: MenstrualEpisode };
type Interval = { current: Boundary; next: Boundary; length: number };
type HistoryRow = {
    start: number;
    range: string;
    length: number;
    days: boolean[];
    width: number;
    markedCount: number;
    noteKey: string | null;
};

export type CycleHistoryPreview = { rows: HistoryRow[]; hasMarks: boolean; hasHistory: boolean };

function orderedStarts(episodes: MenstrualEpisode[], today: number): Boundary[] {
    const starts = new Map<number, MenstrualEpisode>();
    for (const episode of episodes) {
        const start = parseCalendarDateUtc(episode.startDate)?.getTime();
        if (start === undefined || start > today) {
            continue;
        }
        if (!starts.has(start) || episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED) {
            starts.set(start, episode);
        }
    }
    return [...starts].sort(([left], [right]) => right - left).map(([start, episode]) => ({ start, episode }));
}

function recentIntervals(starts: Boundary[]): Interval[] {
    const intervals: Interval[] = [];
    let next: Boundary | undefined;
    for (const current of starts) {
        // An excluded start still closes the previous interval. Never join the two across it.
        if (next !== undefined) {
            intervals.push({ current, next, length: (next.start - current.start) / MS_PER_DAY });
        }
        if (intervals.length === RECENT_CYCLES) {
            break;
        }
        next = current;
    }
    return intervals;
}

function recordedDays(cycle: CycleResponse): Set<number> {
    const days = new Set<number>();
    for (const entry of cycle.bleedingEntries) {
        if (entry.type === BLEEDING_TYPE_BLEEDING && entry.flow !== CYCLE_FLOW_NONE) {
            const day = parseCalendarDateUtc(entry.date)?.getTime();
            if (day !== undefined) {
                days.add(day);
            }
        }
    }
    return days;
}

function strip(interval: Interval, recorded: Set<number>): boolean[] {
    const { current, length } = interval;
    if (length > MAX_DAY_TILES) {
        return [];
    }
    // Inferred ranges may bridge days without a log. Only a confirmed range can fill those days.
    const confirmed = current.episode.status === MENSTRUAL_EPISODE_STATUS_CONFIRMED;
    const end = parseCalendarDateUtc(current.episode.endDate)?.getTime() ?? current.start;
    return Array.from({ length }, (_, index) => {
        const date = current.start + index * MS_PER_DAY;
        return (confirmed && date <= end) || recorded.has(date);
    });
}

function noteFor(interval: Interval): string | null {
    if (interval.current.episode.excludedFromPredictions) {
        return 'CYCLE_INSIGHTS.EXCLUDED';
    }
    if (interval.length > MAX_DAY_TILES) {
        return 'CYCLE_INSIGHTS.LONG_INTERVAL';
    }
    if (
        interval.current.episode.status !== MENSTRUAL_EPISODE_STATUS_CONFIRMED ||
        interval.next.episode.status !== MENSTRUAL_EPISODE_STATUS_CONFIRMED
    ) {
        return 'CYCLE_INSIGHTS.INFERRED';
    }
    return null;
}

function dateRange(interval: Interval, year: number, locale: string): string {
    const start = new Date(interval.current.start);
    const end = interval.next.start - MS_PER_DAY;
    const includeYear = start.getUTCFullYear() !== year;
    const formatter = new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: includeYear ? 'short' : 'long',
        year: includeYear ? 'numeric' : undefined,
        timeZone: 'UTC',
    });
    return formatter.formatRange(start, end);
}

export function buildCycleHistory(cycle: CycleResponse, today: Date, locale: string): CycleHistoryPreview {
    const year = today.getFullYear();
    const starts = orderedStarts(cycle.menstrualEpisodes ?? [], Date.UTC(year, today.getMonth(), today.getDate()));
    const intervals = recentIntervals(starts);
    const maxDays = Math.max(1, ...intervals.map(interval => interval.length).filter(days => days <= MAX_DAY_TILES));
    const recorded = recordedDays(cycle);
    const rows = intervals.map(interval => {
        const days = strip(interval, recorded);
        return {
            start: interval.current.start,
            range: dateRange(interval, year, locale),
            length: interval.length,
            days,
            width: (days.length * PERCENT) / maxDays,
            markedCount: days.filter(Boolean).length,
            noteKey: noteFor(interval),
        };
    });
    return { rows, hasMarks: rows.some(row => row.markedCount > 0), hasHistory: starts.length > 0 };
}
