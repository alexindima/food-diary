import type { NutrientBar } from '../../nutrition-summary/nutrition-summary.types';
import { getDayNutrientAnchor } from '../day-nutrition-contour.utils';
import type { DaySummaryValues } from '../day-summary.types';

const PERCENT = 100;
const VIEWBOX_SIZE = 416;
const VIEWBOX_OFFSET = -48;
const LABEL_EDGE_INSET = 1.5;
// Match the stacked grid in day-summary-chart.scss so connectors meet the correct label edges.
const STACKED_BELOW = 452;

type Point = { x: number; y: number };
export type ChartLayout = { unitsPerPixel: number; below: boolean; ends: Point[] };

// Convert label edges to the contour's SVG coordinates only after a layout change.
// Animated anchors move independently in this coordinate system.
export function measureDayChart(chart: DOMRect, layoutWidth: number, labels: DOMRect[]): ChartLayout {
    const unitsPerPixel = VIEWBOX_SIZE / chart.width;
    const cx = chart.left + chart.width / 2;
    const cy = chart.top + chart.height / 2;
    const below = layoutWidth < STACKED_BELOW;
    const ends = labels.map(box => {
        const x = below ? box.left + box.width / 2 : box.right < cx ? box.right - LABEL_EDGE_INSET : box.left + LABEL_EDGE_INSET;
        const y = !below ? box.top + box.height / 2 : box.bottom < cy ? box.bottom - LABEL_EDGE_INSET : box.top + LABEL_EDGE_INSET;
        return {
            x: (x - chart.left) * unitsPerPixel + VIEWBOX_OFFSET,
            y: (y - chart.top) * unitsPerPixel + VIEWBOX_OFFSET,
        };
    });
    return { unitsPerPixel, below, ends };
}

function progress(value: number, target: number): number {
    const ratio = value / target;
    return target > 0 && Number.isFinite(ratio) ? Math.max(0, ratio * PERCENT) : 0;
}

export type CalorieReading = {
    current: number;
    goal: number;
    delta: number;
    difference: number;
    remaining: number;
    overflow: number;
};
export type NutrientReading = NutrientBar & {
    percent: number;
    delta: number;
    difference: number;
    empty: string;
    icon: string;
    anchor: Point | null;
};
export function calorieReading(calories: number, goal: number): CalorieReading {
    const percent = progress(calories, goal);
    const current = Math.round(calories);
    const delta = current - Math.round(goal);
    return {
        current,
        goal,
        delta,
        difference: Math.abs(delta),
        remaining: PERCENT - Math.min(percent, PERCENT),
        overflow: Math.min(PERCENT, Math.max(0, percent - PERCENT)),
    };
}

export function nutrientReading(bar: NutrientBar, values: DaySummaryValues): NutrientReading {
    const { id, target } = bar;
    const current = id === 'protein' || id === 'carbs' || id === 'fats' || id === 'fiber' ? values[id] : bar.current;
    const percent = progress(current, target);
    const delta = current - target;
    const icon = id === 'protein' ? 'fitness_center' : id === 'carbs' ? 'grass' : id === 'fats' ? 'water_drop' : 'spa';
    return {
        ...bar,
        current,
        percent,
        delta,
        difference: Math.abs(delta),
        empty: `${Math.max(0, PERCENT - percent)}%`,
        icon: delta === 0 && target > 0 ? 'check_circle' : icon,
        anchor: getDayNutrientAnchor(id, percent),
    };
}
