import { getLocalizedNumberFormatter } from '../../../shared/i18n/localized-number-formatter';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { addCalendarDays } from '../lib/statistics-data-mapper';
import type { DailyMetric, StatisticsMetric, StatisticsReport } from '../models/statistics-report';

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

export function selectionDates(
    { selected, overall, compare }: StatisticsReport,
    language: string,
): { current: string; previous: string | null } {
    // Drilling into a week keeps the comparison aligned with the original report.
    const { start, end } = selected;
    const priorStart = compare ? addCalendarDays(start, -overall.days) : null;
    const sameYear = (priorStart ?? start).getFullYear() === overall.end.getFullYear();
    const format = new Intl.DateTimeFormat(resolveAppLocale(language), {
        day: 'numeric',
        month: 'short',
        year: sameYear ? undefined : 'numeric',
    });
    return {
        current: format.formatRange(start, end),
        previous: priorStart === null ? null : format.formatRange(priorStart, addCalendarDays(end, -overall.days)),
    };
}
