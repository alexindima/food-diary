import { formatHistoryDateLabel, formatHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import { compareDatesAsc, parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
export { formatHistoryNumericDate as formatWaistHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import type { WaistEntry, WaistEntrySummaryPoint } from '../../../shared/models/waist-entry.data';
import type { WaistEntryViewModel } from './waist-history.types';

const CALENDAR_DATE_LENGTH = 10;

export type WaistHistoryChartPoint = {
    label: string;
    value: number | null;
};

export function buildWaistHistoryChartPoints(
    points: WaistEntrySummaryPoint[],
    locale: string,
    currentYear = new Date().getFullYear(),
): WaistHistoryChartPoint[] {
    const ordered = [...points].sort((a, b) => compareDatesAsc(a.startDate, b.startDate));

    const firstDate = parseCalendarDateUtc(ordered[0]?.startDate);
    const lastDate = parseCalendarDateUtc(ordered.at(-1)?.startDate);
    const showYear = firstDate?.getUTCFullYear() !== currentYear || lastDate?.getUTCFullYear() !== currentYear;
    return ordered.map(point => ({
        label:
            point.startDate.slice(0, CALENDAR_DATE_LENGTH) === point.endDate.slice(0, CALENDAR_DATE_LENGTH)
                ? formatHistoryDateLabel(point.startDate, locale, showYear)
                : `${formatHistoryDateLabel(point.startDate, locale, showYear)} – ${formatHistoryDateLabel(point.endDate, locale, showYear)}`,
        value: point.averageCircumferenceCm > 0 ? point.averageCircumferenceCm : null,
    }));
}

export function buildWaistEntryViewModels(entries: WaistEntry[], locale: string): WaistEntryViewModel[] {
    return entries.map(entry => ({
        entry,
        dateLabel: formatHistoryNumericDate(entry.date, locale),
    }));
}
