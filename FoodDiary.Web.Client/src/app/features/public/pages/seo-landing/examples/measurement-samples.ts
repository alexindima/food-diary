/* eslint-disable @typescript-eslint/no-magic-numbers -- Sample readings and coordinates for the two aligned plots in the public example. */
export const measurements = {
    weight: { unit: 'SEO_PAGE.KG', values: [73.2, 73.4, 73.1, 72.9, 73.1, 72.8, 72.7] as const },
    waist: { unit: 'SEO_PAGE.CM', values: [84, 83.8, 83.8, 83.4, 83.5, 83.1, 83] as const },
};

const dayOfMonth = (index: number): string => String(index + 3);
export const measurementWeek = measurements.weight.values.map((_, index) => dayOfMonth(index));
type MeasurementSeries = {
    unit: string;
    label: string;
    metric: keyof typeof measurements;
    viewBox: string;
    points: Array<{ day: string; x: number; y: number; value: number }>;
    line: string;
};

const first = measurements.weight.values[0];
const last = measurements.weight.values[6];
export const weightSummary = { first, last, difference: last - first, firstDay: measurementWeek[0], lastDay: measurementWeek.at(-1) };

function buildSeries(metric: keyof typeof measurements, sparse: boolean): MeasurementSeries {
    const { unit, values } = measurements[metric];
    const dates = values
        .map((value, index) => ({ value, index }))
        .filter(({ index }) => !sparse || (index % 2 === 0) === (metric === 'weight'));
    const readings = dates.map(({ value }) => value);
    const min = Math.min(...readings);
    const range = Math.max(Number.EPSILON, Math.max(...readings) - min);
    const height = sparse ? 80 : 150;
    const padding = 16;
    const points = dates.map(({ value, index }) => ({
        value,
        day: dayOfMonth(index),
        x: index * 60 + 30,
        y: height - padding - ((value - min) / range) * (height - 2 * padding),
    }));
    return {
        unit,
        label: metric === 'weight' ? 'SEO_PAGE.WEIGHT' : 'SEO_PAGE.WAIST',
        metric,
        viewBox: `0 0 420 ${height}`,
        points,
        line: points.map(({ x, y }) => `${x},${y}`).join(' '),
    };
}
export const measurementSeries = {
    weight: [buildSeries('weight', false)],
    both: [buildSeries('weight', true), buildSeries('waist', true)],
};
/* eslint-enable @typescript-eslint/no-magic-numbers -- End of sample measurements. */
