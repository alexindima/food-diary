import type { FdUiBarChartCategory } from 'fd-ui-kit';

import { resolveAppLocale } from '../../../../shared/lib/locale.constants';
import { capitalizeFirstLetter } from '../../../../shared/lib/text-display.utils';
import type { DailyMetric, StatisticsBucket, StatisticsReport } from '../../models/statistics-report';
import { MACRO_NUTRIENTS, metricLabel, metricUnit, NUTRIENTS, panelMetric, panelNumber } from '../statistics-panel-values';

const WEEK = 7;
const SHORT_YEAR_DIGITS = 2;
const COLORS: Record<DailyMetric, string> = {
    calories: 'var(--fd-color-primary-500)',
    protein: NUTRIENTS[0].color,
    fat: NUTRIENTS[1].color,
    carbs: NUTRIENTS[2].color,
    fiber: NUTRIENTS[3].color,
    water: 'var(--fd-color-sky-500)',
};
type Translate = (key: string) => string;

export function trendSeries({ metric }: StatisticsReport): Array<{ key: DailyMetric; label: string; color: string }> {
    const keys = metric === 'macros' ? MACRO_NUTRIENTS.map(item => item.key) : [metric];
    return keys.map(key => ({ key, label: metricLabel(key), color: COLORS[key] }));
}

export function trendGoals(report: StatisticsReport): Array<number | null> | null {
    if (report.metric === 'macros' && report.mode === 'line') {
        return null;
    }
    const key = panelMetric(report.metric);
    const goals = report.buckets.map(bucket => bucket.goals[key]);
    return goals.some(goal => goal !== null) ? goals : null;
}

// The diary's energy may differ from 4/9/4. Preserve its actual total and divide it in the recorded proportions.
function categoryValues(report: StatisticsReport, bucket: StatisticsBucket, translate: Translate): FdUiBarChartCategory['values'] {
    const { values } = bucket;
    const { metric } = report;
    const entry = (key: DailyMetric, value: number | null): FdUiBarChartCategory['values'][number] => ({
        label: translate(metricLabel(key)),
        value,
        color: COLORS[key],
    });
    if (metric !== 'macros') {
        return [entry(metric, values[metric])];
    }
    if (report.mode === 'line') {
        return MACRO_NUTRIENTS.map(({ key }) => entry(key, values[key]));
    }
    const { calories } = values;
    if (calories === null) {
        return [];
    }
    const energies = MACRO_NUTRIENTS.map(({ key, energy }) => ({ key, value: (values[key] ?? 0) * energy }));
    const total = energies.reduce((sum, part) => sum + part.value, 0);
    if (total === 0) {
        return [{ ...entry('calories', calories), color: 'var(--fd-color-text-muted)' }];
    }
    return energies.map(({ key, value }) => entry(key, (value / total) * calories));
}

function describeBucket(report: StatisticsReport, bucket: StatisticsBucket, language: string, translate: Translate): string {
    const key = panelMetric(report.metric);
    const label = (name: string): string => translate(`STATISTICS.TREND.${name}`);
    const format = (metric: DailyMetric, value: number | null): string =>
        value === null ? label('EMPTY') : `${panelNumber(value, language, metric)} ${translate(metricUnit(metric))}`;
    const parts: string[] = [];
    if (bucket.days > 1) {
        parts.push(label('AVERAGE'));
    }
    if (report.metric !== 'macros' || report.mode === 'bars') {
        parts.push(`${translate(metricLabel(key))} ${format(key, bucket.values[key])}`);
        const goal = bucket.goals[key];
        if (goal !== null) {
            parts.push(`${label('GOAL')} ${format(key, goal)}`);
        } else {
            parts.push(translate('NUTRITION_TREND.NO_GOAL'));
        }
    }
    if (report.metric === 'macros') {
        for (const { key: macro } of MACRO_NUTRIENTS) {
            parts.push(`${translate(metricLabel(macro))} ${format(macro, bucket.values[macro])}`);
        }
    }
    if (report.compare) {
        parts.push(`${label('PREVIOUS')} ${format(key, bucket.previous[key])}`);
    }
    return parts.join(', ');
}

export function trendCategories(
    report: StatisticsReport,
    language: string,
    translate: Translate,
): { categories: FdUiBarChartCategory[]; dense: boolean } {
    const { grain, buckets } = report;
    const daily = grain === 'day';
    const dense = !daily || buckets.length > WEEK;
    const locale = resolveAppLocale(language);
    const dates = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
    const tick = new Intl.DateTimeFormat(locale, grain === 'month' ? { month: 'short' } : { day: '2-digit', month: '2-digit' });
    const first = buckets[0]?.start ?? report.overall.start;
    const last = buckets.at(-1)?.start ?? report.overall.end;
    const spansYears = first.getFullYear() !== last.getFullYear();
    const spansMonths = spansYears || first.getMonth() !== last.getMonth();
    const weekday = dense ? null : new Intl.DateTimeFormat(locale, { weekday: 'short' });
    const label = (start: Date, index: number): string => {
        if (weekday !== null) {
            return `${capitalizeFirstLetter(weekday.format(start))}\n${start.getDate()}`;
        }
        const edge = index === 0 || index === buckets.length - 1;
        if (grain === 'month' && spansYears && edge) {
            return `${tick.format(start)} ’${String(start.getFullYear()).slice(-SHORT_YEAR_DIGITS)}`;
        }
        if (daily && !(spansMonths && (edge || start.getDate() === 1))) {
            return String(start.getDate());
        }
        return tick.format(start);
    };
    const categories = buckets.map((bucket, index) => {
        const { start, end } = bucket;
        return {
            label: label(start, index),
            ariaLabel: `${dates.formatRange(start, end)}, ${describeBucket(report, bucket, language, translate)}`,
            highlighted: !report.mean && index === report.selectedIndex,
            values: categoryValues(report, bucket, translate),
        };
    });
    return { categories, dense };
}
