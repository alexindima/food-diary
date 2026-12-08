import { normalizeStartOfLocalDay, toNextLocalDayStartIso } from '../../../shared/lib/local-date.utils';
import type { ExportDiaryRequest, ExportFormat } from '../../../shared/models/export.models';
import type { DateRange } from './statistics-data-mapper';

export type StatisticsExportRequestConfig = {
    range: DateRange;
    format: ExportFormat;
    currentLang: string;
    fallbackLang: string | null;
    timeZoneId: string;
};

export function buildStatisticsExportRequest(config: StatisticsExportRequestConfig): ExportDiaryRequest {
    const { range, format, currentLang, fallbackLang, timeZoneId } = config;

    return {
        dateFrom: normalizeStartOfLocalDay(range.start).toISOString(),
        dateTo: toNextLocalDayStartIso(range.end),
        dateToExclusive: true,
        format,
        locale: resolveExportLocale(currentLang, fallbackLang),
        timeZoneId,
    };
}

function resolveExportLocale(currentLang: string, fallbackLang: string | null): string | undefined {
    if (currentLang.length > 0) {
        return currentLang;
    }

    if (fallbackLang !== null && fallbackLang.length > 0) {
        return fallbackLang;
    }

    return undefined;
}
