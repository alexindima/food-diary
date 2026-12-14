import { parseCalendarDateUtc } from './local-date.utils';
import { resolveAppLocale } from './locale.constants';
export function formatHistoryNumericDate(value: string, language: string): string {
    const date = parseCalendarDateUtc(value);
    if (date === null) {
        return value;
    }

    return new Intl.DateTimeFormat(resolveAppLocale(language), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
    }).format(date);
}

export function formatHistoryDateLabel(dateString: string, locale: string, showYear: boolean): string {
    const date = parseCalendarDateUtc(dateString);
    if (date === null) {
        return dateString;
    }

    const day = new Intl.DateTimeFormat(resolveAppLocale(locale), { day: '2-digit', timeZone: 'UTC' }).format(date);
    const month = abbreviateMonth(new Intl.DateTimeFormat(resolveAppLocale(locale), { month: 'short', timeZone: 'UTC' }).format(date));
    return showYear ? `${day}\n${month}\n${date.getUTCFullYear()}` : `${day}\n${month}`;
}

function abbreviateMonth(month: string): string {
    const shortMonthLength = 3;
    return month.endsWith('.') || month.length <= shortMonthLength ? month : `${month.slice(0, shortMonthLength)}.`;
}
