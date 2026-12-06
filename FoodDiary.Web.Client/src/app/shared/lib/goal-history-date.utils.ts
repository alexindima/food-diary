import { parseDateValue } from './local-date.utils';

export function formatGoalHistoryDates(
    start: string,
    end: string | null,
    locale: string,
): { startDateLabel: string; endDateLabel: string | null; dateRange: string } {
    const startValue = parseDateValue(start);
    const endValue = parseDateValue(end);
    const full = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
    const startDateLabel = startValue === null ? '' : cleanDate(full.format(startValue));
    const endDateLabel = endValue === null ? null : cleanDate(full.format(endValue));
    if (startValue === null || endValue === null || startDateLabel === endDateLabel) {
        return { startDateLabel, endDateLabel, dateRange: startDateLabel };
    }
    const first =
        startValue.getFullYear() === endValue.getFullYear()
            ? cleanDate(new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(startValue))
            : startDateLabel;
    return { startDateLabel, endDateLabel, dateRange: `${first} — ${endDateLabel}` };
}

function cleanDate(value: string): string {
    return value.replace(/\s+г\.$/u, '').trim();
}
