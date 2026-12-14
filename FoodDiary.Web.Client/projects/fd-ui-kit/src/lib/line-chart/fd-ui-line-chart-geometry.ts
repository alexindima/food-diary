import { chartValueAt } from '../chart/fd-ui-chart-value';
import type { FdUiLineChartPointGroup } from './fd-ui-line-chart.types';

export const LINE_CHART_VIEWBOX_WIDTH = 100;
export const LINE_CHART_VIEWBOX_HEIGHT = 64;
export const LINE_CHART_GRID_LINE_COUNT = 5;
const FLAT_RANGE_PADDING_RATIO = 0.05;
const LINE_CHART_CURVE_CONTROL_DIVISOR = 6;
const NICE_STEP_ONE = 1;
const NICE_STEP_ONE_AND_QUARTER = 1.25;
const NICE_STEP_ONE_AND_HALF = 1.5;
const NICE_STEP_TWO = 2;
const NICE_STEP_TWO_AND_HALF = 2.5;
const NICE_STEP_FIVE = 5;
const NICE_STEP_TEN = 10;
const LINE_CHART_NICE_STEP_MULTIPLIERS = [
    NICE_STEP_ONE,
    NICE_STEP_ONE_AND_QUARTER,
    NICE_STEP_ONE_AND_HALF,
    NICE_STEP_TWO,
    NICE_STEP_TWO_AND_HALF,
    NICE_STEP_FIVE,
    NICE_STEP_TEN,
] as const;

export function buildLinePath(points: FdUiLineChartPointGroup): string {
    if (points.length === 1) {
        const point = points[0];
        return `M ${point.x} ${point.y}`;
    }

    const [firstPoint, ...remainingPoints] = points;
    const segments = remainingPoints.map((point, index) => {
        const currentIndex = index + 1;
        const previousPoint = chartValueAt(points, index);
        const beforePreviousPoint = chartValueAt(points, currentIndex - 2, previousPoint);
        const nextPoint = chartValueAt(points, currentIndex + 1, point);
        const [minY, maxY] = previousPoint.y < point.y ? [previousPoint.y, point.y] : [point.y, previousPoint.y];
        const controlStartX = clamp(
            previousPoint.x + (point.x - beforePreviousPoint.x) / LINE_CHART_CURVE_CONTROL_DIVISOR,
            previousPoint.x,
            point.x,
        );
        const controlStartY = clamp(previousPoint.y + (point.y - beforePreviousPoint.y) / LINE_CHART_CURVE_CONTROL_DIVISOR, minY, maxY);
        const controlEndX = clamp(point.x - (nextPoint.x - previousPoint.x) / LINE_CHART_CURVE_CONTROL_DIVISOR, previousPoint.x, point.x);
        const controlEndY = clamp(point.y - (nextPoint.y - previousPoint.y) / LINE_CHART_CURVE_CONTROL_DIVISOR, minY, maxY);

        return `C ${controlStartX} ${controlStartY}, ${controlEndX} ${controlEndY}, ${point.x} ${point.y}`;
    });

    return [`M ${firstPoint.x} ${firstPoint.y}`, ...segments].join(' ');
}

export function buildAreaPath(path: string, points: FdUiLineChartPointGroup, baseline: number): string {
    const first = points[0];
    const last = chartValueAt(points, points.length - 1);

    return `${path} L ${last.x} ${baseline} L ${first.x} ${baseline} Z`;
}

export function getFlatRangePadding(value: number): number {
    return Math.max(1, Math.abs(value) * FLAT_RANGE_PADDING_RATIO);
}

export function getNiceMaxValue(minValue: number, maxValue: number): number {
    const tickCount = LINE_CHART_GRID_LINE_COUNT - 1;
    const rawStep = (maxValue - minValue) / tickCount;
    const step = getNiceStep(rawStep);

    return minValue + step * tickCount;
}

function getNiceStep(rawStep: number): number {
    if (!Number.isFinite(rawStep) || rawStep <= 0) {
        return 1;
    }

    const magnitude = NICE_STEP_TEN ** Math.floor(Math.log10(rawStep));
    const normalizedStep = rawStep / magnitude;
    const multiplier = LINE_CHART_NICE_STEP_MULTIPLIERS.find(value => normalizedStep <= value) ?? NICE_STEP_TEN;

    return multiplier * magnitude;
}

export function clamp(value: number, minValue: number, maxValue: number): number {
    return Math.min(Math.max(value, minValue), maxValue);
}
