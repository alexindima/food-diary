import { formatHistoryNumericDate } from '../../../shared/lib/history-date-labels';
import { buildMeasurementChartPoints, type MeasurementChartPoint } from '../../../shared/measurements/measurement-chart.mapper';
import type { WeightEntry, WeightEntrySummaryPoint } from '../../../shared/models/weight-entry.data';
import type { WeightEntryViewModel } from './weight-history.types';

export { formatHistoryNumericDate as formatWeightHistoryNumericDate } from '../../../shared/lib/history-date-labels';
export { buildMeasurementChartPeriod as buildWeightHistoryChartPeriod } from '../../../shared/measurements/measurement-chart.mapper';

export function buildWeightHistoryChartPoints(points: readonly WeightEntrySummaryPoint[], locale: string): MeasurementChartPoint[] {
    return buildMeasurementChartPoints(points, locale, point => point.averageWeightKg);
}

export function buildWeightEntryViewModels(entries: WeightEntry[], locale: string): WeightEntryViewModel[] {
    return entries.map(entry => ({
        entry,
        dateLabel: formatHistoryNumericDate(entry.date, locale),
    }));
}
