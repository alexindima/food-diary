import type { FdUiBarChartCategory } from '../bar-chart/fd-ui-bar-chart.types';

const PERCENT = 100;
const SCALE_INTERVALS = 3;
const BASE = 10;
const DEFAULT_COLOR = 'var(--fd-color-primary-500)';

type TrendCategory = {
    total: number | null;
    segments: ReadonlyArray<{ share: number; color: string }>;
    caption: string;
    label: string;
    ariaLabel: string | undefined;
    highlighted: boolean;
};

export function trendCategory(category: FdUiBarChartCategory, separate = false): TrendCategory {
    const segments = category.values.flatMap(({ value, color }) =>
        value === null || !Number.isFinite(value) ? [] : [{ value: Math.max(value, 0), color: color ?? DEFAULT_COLOR }],
    );
    const combined = segments.reduce((acc, segment) => (separate ? Math.max(acc, segment.value) : acc + segment.value), 0);
    const total = segments.length > 0 ? combined : null;
    const [first = '', second] = category.label.split('\n');
    return {
        total,
        segments: segments.map(({ value, color }) => ({ color, share: total === null || total === 0 ? 0 : (value / total) * PERCENT })),
        caption: second === undefined ? '' : first,
        label: second ?? first,
        ariaLabel:
            category.ariaLabel ??
            (separate ? [category.label, ...category.values.map(item => `${item.label} ${item.value ?? '—'}`)].join(', ') : undefined),
        highlighted: category.highlighted === true,
    };
}

export function trendTicks(upperBound: number): [number, ...number[]] {
    const raw = Math.max(1, upperBound / SCALE_INTERVALS);
    const magnitude = BASE ** Math.floor(Math.log10(raw));
    const precision = raw < 2 * magnitude ? Math.max(magnitude / 2, 1) : magnitude;
    const step = Math.ceil(raw / precision) * precision;
    const maximum = SCALE_INTERVALS * step;
    return [maximum, ...Array.from({ length: SCALE_INTERVALS }, (_, index) => (SCALE_INTERVALS - index - 1) * step)];
}

type TrendDatum = { height: number; missing: boolean };

// Horizontal tangents keep the curve inside its neighbours and clear of the value labels.
export function trendCurve(data: readonly TrendDatum[]): { line: string; area: string } {
    const width = PERCENT / Math.max(data.length, 1);
    let line = '';
    let area = '';
    let run = '';
    let start = 0;
    let previousY = 0;
    for (const [index, datum] of data.entries()) {
        if (datum.missing) {
            continue;
        }
        const x = (index + 1 / 2) * width;
        const y = PERCENT - datum.height;
        const middle = index * width;
        if (run === '') {
            run = `M ${x} ${y}`;
            start = x;
        } else {
            run += ` C ${middle} ${previousY} ${middle} ${y} ${x} ${y}`;
        }
        previousY = y;
        if (data[index + 1]?.missing !== false) {
            if (x !== start) {
                line += run;
                area += `${run} L ${x} ${PERCENT} L ${start} ${PERCENT} Z`;
            }
            run = '';
        }
    }
    return { line, area };
}

type TrendSeries = {
    color: string;
    points: ReadonlyArray<number | null>;
    marker: 'circle' | 'square' | 'diamond';
    comparison: boolean;
};

function trendValue(value: number | null | undefined): number | null {
    return value !== null && value !== undefined && Number.isFinite(value) && value >= 0 ? value : null;
}

// Index by series before filtering. Missing values must not shift the following series.
export function trendSeries(
    categories: readonly FdUiBarChartCategory[],
    multiple: boolean,
    comparison: ReadonlyArray<number | null> | null,
): TrendSeries[] {
    const series: TrendSeries[] = [];
    if (comparison !== null) {
        series.push({
            color: 'var(--fd-color-text-muted)',
            points: categories.map((_, index) => trendValue(comparison[index])),
            marker: 'circle',
            comparison: true,
        });
    }
    if (multiple) {
        const nextMarker: Record<TrendSeries['marker'], TrendSeries['marker']> = { circle: 'diamond', diamond: 'square', square: 'circle' };
        let marker: TrendSeries['marker'] = 'circle';
        const count = Math.max(0, ...categories.map(category => category.values.length));
        for (let i = 0; i < count; i++) {
            series.push({
                color: categories.find(category => category.values[i]?.color !== undefined)?.values[i]?.color ?? DEFAULT_COLOR,
                points: categories.map(category => trendValue(category.values[i]?.value)),
                marker,
                comparison: false,
            });
            marker = nextMarker[marker];
        }
    }
    return series.filter(item => item.points.some(value => value !== null));
}

export function trendOverlay(series: TrendSeries, maximum: number): TrendSeries & { line: string; levels: ReadonlyArray<number | null> } {
    const levels = series.points.map(value => (value === null ? null : (value / maximum) * PERCENT));
    const path = trendCurve(levels.map(level => ({ height: level ?? 0, missing: level === null })));
    return { ...series, line: path.line, levels };
}
