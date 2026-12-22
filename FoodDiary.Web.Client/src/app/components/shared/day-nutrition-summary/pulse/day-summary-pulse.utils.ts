import { requiredAt } from '../../../../shared/lib/required-at';

const SCALE = 100;
const CENTER = SCALE / 2;
const HANDLE = 0.44;
const CUBIC_DEGREE = 3;
const HALO_RADIUS = 10.5;
const HALO_GROWTH = 1.9;
const HALF_STEP = 0.5;
const GOAL_BLEND_KCAL = 18;

type PulsePoint = {
    x: number;
    y: number;
    sum: number;
};

type PulseTrace = {
    points: readonly PulsePoint[];
    path: string;
    goalY: number;
    total: number;
};

type PulseCursor = {
    x: number;
    y: number;
    halo: number;
    excessTint: number;
};

// The path uses a 100 × 100 viewBox. Percent positions in the outer SVG keep markers round at every aspect ratio.
export function buildPulseTrace(meals: ReadonlyArray<{ calories: number }>, goal: number): PulseTrace {
    const total = meals.reduce((sum, meal) => sum + meal.calories, 0);
    const maximum = Math.max(goal, total, 1);
    const offset = (value: number): number => SCALE * (1 - value / maximum);
    const step = meals.length === 1 ? 0 : SCALE / (meals.length - 1);
    let sum = 0;
    let path = '';
    let previousY = 0;
    const points = meals.map(({ calories }, index) => {
        sum += calories;
        const x = meals.length === 1 ? CENTER : index * step;
        const y = offset(sum);
        const startHandle = x - step + step * HANDLE;
        const endHandle = x - step * HANDLE;
        path += index === 0 ? `M ${x} ${y}` : ` C ${startHandle} ${previousY} ${endHandle} ${y} ${x} ${y}`;
        previousY = y;
        return { x, y, sum };
    });
    return { points, path, total, goalY: goal > 0 ? offset(goal) : 0 };
}

export function pulseCursorAt(points: readonly PulsePoint[], position: number, goal: number): PulseCursor {
    const step = Math.max(0, Math.min(position, points.length - 1));
    const index = Math.floor(step);
    const start = requiredAt(points, index);
    const end = points[index + 1] ?? start;
    const t = step - index;
    const back = 1 - t;
    // Evaluate the same cubic as the path. Its Y handles share their endpoints' heights.
    const dx = CUBIC_DEGREE * back * t * (back * HANDLE + t * (1 - HANDLE)) + t * t * t;
    const dy = t * t * (CUBIC_DEGREE - 2 * t);
    const sum = start.sum + (end.sum - start.sum) * dy;
    const blend = goal > 0 ? (sum - goal + GOAL_BLEND_KCAL) / (2 * GOAL_BLEND_KCAL) : 0;
    return {
        x: start.x + (end.x - start.x) * dx,
        y: start.y + (end.y - start.y) * dy,
        halo: HALO_RADIUS + (HALO_GROWTH * t * back) / (HALF_STEP * HALF_STEP),
        excessTint: SCALE * Math.min(1, Math.max(0, blend)),
    };
}
