import { formatHistoryDateLabel, formatHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import { compareDatesAsc, parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
export { formatHistoryNumericDate as formatWeightHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import type { WeightEntry, WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import type { WeightEntryViewModel } from './weight-history.types';

const CALENDAR_DATE_LENGTH = 10;

export type WeightHistoryChartPoint = {
    label: string;
    value: number | null;
};

export function buildWeightHistoryChartPoints(
    points: WeightEntrySummaryPoint[],
    locale: string,
    currentYear = new Date().getFullYear(),
): WeightHistoryChartPoint[] {
    const ordered = [...points].sort((a, b) => compareDatesAsc(a.startDate, b.startDate));
    const firstDate = parseCalendarDateUtc(ordered[0]?.startDate);
    const lastDate = parseCalendarDateUtc(ordered.at(-1)?.startDate);
    const showYear = firstDate?.getUTCFullYear() !== currentYear || lastDate?.getUTCFullYear() !== currentYear;

    return ordered.map(point => ({
        label:
            point.startDate.slice(0, CALENDAR_DATE_LENGTH) === point.endDate.slice(0, CALENDAR_DATE_LENGTH)
                ? formatHistoryDateLabel(point.startDate, locale, showYear)
                : `${formatHistoryDateLabel(point.startDate, locale, showYear)} – ${formatHistoryDateLabel(point.endDate, locale, showYear)}`,
        value: point.averageWeightKg > 0 ? point.averageWeightKg : null,
    }));
}

export function buildWeightEntryViewModels(entries: WeightEntry[], locale: string): WeightEntryViewModel[] {
    return entries.map(entry => ({
        entry,
        dateLabel: formatHistoryNumericDate(entry.date, locale),
    }));
}
