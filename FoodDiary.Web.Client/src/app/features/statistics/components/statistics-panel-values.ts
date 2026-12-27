import { getLocalizedNumberFormatter } from '../../../shared/i18n/localized-number-formatter';
import type { DailyMetric, StatisticsMetric } from '../models/statistics-report';

export const PERCENT = 100;
export const NUTRIENTS = [
    { key: 'protein', icon: 'fitness_center', color: 'var(--fd-color-nutrition-plot-proteins)', energy: 4 },
    { key: 'fat', icon: 'water_drop', color: 'var(--fd-color-nutrition-plot-fats)', energy: 9 },
    { key: 'carbs', icon: 'grass', color: 'var(--fd-color-nutrition-plot-carbs)', energy: 4 },
    { key: 'fiber', icon: 'spa', color: 'var(--fd-color-nutrition-plot-fiber)', energy: 0 },
] as const;
export const MACRO_NUTRIENTS = NUTRIENTS.filter(nutrient => nutrient.key !== 'fiber');

export function metricLabel(metric: StatisticsMetric): string {
    return `STATISTICS.TREND.METRIC.${metric.toUpperCase()}`;
}

export function panelMetric(metric: StatisticsMetric): DailyMetric {
    return metric === 'macros' ? 'calories' : metric;
}

export function metricUnit(metric: DailyMetric): string {
    if (metric === 'calories') {
        return 'GENERAL.UNITS.KCAL';
    }
    return metric === 'water' ? 'GENERAL.UNITS.ML' : 'GENERAL.UNITS.G';
}

export function panelNumber(value: number | null, language: string, metric?: DailyMetric): string {
    if (value === null) {
        return '—';
    }
    const precision = metric === 'calories' || metric === 'water' ? 0 : 1;
    return getLocalizedNumberFormatter(language, 0, precision).format(value).replace('-', '−');
}

export function panelChange(value: number | null, reference: number | null, language: string, metric?: DailyMetric): string | null {
    if (value === null || reference === null) {
        return null;
    }
    const diff = value - reference;
    const formatted = panelNumber(Math.abs(diff), language, metric);
    if (formatted === '0') {
        return '0';
    }
    return `${diff > 0 ? '+' : '−'}${formatted}`;
}

export function comparisonLabel(delta: string | null): string {
    if (delta === null) {
        return 'STATISTICS.PANELS.NO_COMPARISON';
    }
    return delta === '0' ? 'STATISTICS.PANELS.UNCHANGED' : 'STATISTICS.PANELS.CHANGE';
}
