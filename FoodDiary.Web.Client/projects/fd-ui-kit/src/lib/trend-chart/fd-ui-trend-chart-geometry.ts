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

export function trendCategory(category: FdUiBarChartCategory): TrendCategory {
    const segments = category.values.flatMap(({ value, color }) =>
        value === null || !Number.isFinite(value) ? [] : [{ value: Math.max(value, 0), color: color ?? DEFAULT_COLOR }],
    );
    const total = segments.length > 0 ? segments.reduce((sum, segment) => sum + segment.value, 0) : null;
    const [first = '', second] = category.label.split('\n');
    return {
        total,
        segments: segments.map(({ value, color }) => ({ color, share: total === null || total === 0 ? 0 : (value / total) * PERCENT })),
        caption: second === undefined ? '' : first,
        label: second ?? first,
        ariaLabel: category.ariaLabel,
        highlighted: category.highlighted === true,
    };
}

export function trendTicks(upperBound: number): number[] {
    const raw = Math.max(1, upperBound / SCALE_INTERVALS);
    const magnitude = BASE ** Math.floor(Math.log10(raw));
    const precision = raw < 2 * magnitude ? Math.max(magnitude / 2, 1) : magnitude;
    const step = Math.ceil(raw / precision) * precision;
    return Array.from({ length: SCALE_INTERVALS + 1 }, (_, index) => (SCALE_INTERVALS - index) * step);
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
