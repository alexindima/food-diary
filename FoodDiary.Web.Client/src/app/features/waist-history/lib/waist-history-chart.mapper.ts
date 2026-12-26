import { formatHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import { buildMeasurementChartPoints, type MeasurementChartPoint } from '../../../shared/measurements/measurement-chart.mapper';
import type { WaistEntry, WaistEntrySummaryPoint } from '../../../shared/models/waist-entry.data';
import type { WaistEntryViewModel } from './waist-history.types';

export { formatHistoryNumericDate as formatWaistHistoryNumericDate } from '../../../shared/lib/history-date-labels';
export { buildMeasurementChartPeriod as buildWaistHistoryChartPeriod } from '../../../shared/measurements/measurement-chart.mapper';

export function buildWaistHistoryChartPoints(points: readonly WaistEntrySummaryPoint[], locale: string): MeasurementChartPoint[] {
    return buildMeasurementChartPoints(points, locale, point => point.averageCircumferenceCm);
}

export function buildWaistEntryViewModels(entries: WaistEntry[], locale: string): WaistEntryViewModel[] {
    return entries.map(entry => ({
        entry,
        dateLabel: formatHistoryNumericDate(entry.date, locale),
    }));
}
