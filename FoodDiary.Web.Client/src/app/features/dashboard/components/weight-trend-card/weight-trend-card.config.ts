import type { FdUiLineChartPoint } from 'fd-ui-kit';

import { parseCalendarDateUtc, parseDateValue } from '../../../../shared/lib/local-date.utils';
import { MS_PER_DAY } from '../../../../shared/lib/time.constants';
import type { MeasurementSystemService } from '../../../../shared/measurements/measurement-system.service';
import { DASHBOARD_TREND_DAYS } from '../../lib/dashboard-facade.config';
import type { DashboardMeasurementKind } from '../../lib/dashboard-measurement.facade';

export type WeightTrendPoint = {
    date: string | Date;
    value: number | null;
};

const WINDOW_SPAN = (DASHBOARD_TREND_DAYS - 1) * MS_PER_DAY;
const GOAL_MARGIN = 0.48;
const PADDING_RATIO = 0.13;
const MINIMUM_SPAN = 1;

export function measurementValue(units: MeasurementSystemService, kind: DashboardMeasurementKind, value: number, digits = 1): number {
    return kind === 'weight' ? units.displayWeight(value, digits) : units.displayLength(value, digits);
}

export function measurementWindow(day: string, locale: string): { start: number; end: number; dates: string[] } {
    const end = parseCalendarDateUtc(day)?.getTime() ?? 0;
    const start = end - WINDOW_SPAN;
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return { start, end, dates: [start, start + WINDOW_SPAN / 2, end].map(t => format.format(t)) };
}

function measurementTime(date: WeightTrendPoint['date']): number | undefined {
    const encoded = typeof date === 'string' ? date : parseDateValue(date)?.toISOString();
    return parseCalendarDateUtc(encoded)?.getTime();
}

export function chartPoints(
    input: readonly WeightTrendPoint[],
    period: { start: number; end: number },
    locale: string,
    display: (value: number) => number,
): Array<FdUiLineChartPoint & { value: number }> {
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
    const byDay = new Map<number, number>();
    for (const { date, value } of input) {
        if (value === null || value <= 0 || !Number.isFinite(value)) {
            continue;
        }
        const time = measurementTime(date);
        if (time !== undefined && time >= period.start && time <= period.end) {
            byDay.set(time, value);
        }
    }
    return Array.from(byDay)
        .sort(([a], [b]) => a - b)
        .map(([time, value]) => ({ label: format.format(time), value: display(value), xPosition: (time - period.start) / WINDOW_SPAN }));
}

// Only bring nearby goals into the chart. A remote goal would flatten the day-to-day changes.
export function measurementBounds(values: number[], goal: number | null): { minimum: number; maximum: number; showGoal: boolean } {
    const low = values.length > 0 ? Math.min(...values) : 0;
    const high = values.length > 0 ? Math.max(...values) : 0;
    const span = Math.max(MINIMUM_SPAN, high - low);
    const showGoal = values.length > 1 && goal !== null && goal >= low - span * GOAL_MARGIN && goal <= high + span * GOAL_MARGIN;
    const padding = span * PADDING_RATIO;
    return {
        minimum: (showGoal ? Math.min(low, goal) : low) - padding,
        maximum: (showGoal ? Math.max(high, goal) : high) + padding,
        showGoal,
    };
}
