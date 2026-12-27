import { addCalendarDays, type DateRange, getDateRangeDayCount, MAX_STATISTICS_PERIOD_DAYS } from './statistics-data-mapper';

// Only a last, shortened interval needs a separate navigation step. Its visible dates stay exact.
export type CustomPeriod = DateRange & { stepDays?: number };

export function readCustomPeriod(start: Date | null, end: Date | null, step: string | null | undefined): CustomPeriod | null {
    if (start === null || end === null) {
        return null;
    }
    if (start > end) {
        return { start: end, end: start };
    }
    const stepDays = Number(step);
    return String(stepDays) === step &&
        Number.isInteger(stepDays) &&
        stepDays > getDateRangeDayCount({ start, end }) &&
        stepDays <= MAX_STATISTICS_PERIOD_DAYS
        ? { start, end, stepDays }
        : { start, end };
}

export function shiftCustomPeriod(range: CustomPeriod, direction: -1 | 1, today: Date): CustomPeriod {
    const stepDays = range.stepDays ?? getDateRangeDayCount(range);
    // After midnight a previously shortened interval can grow before advancing to the next one.
    const extend = direction === 1 && range.stepDays !== undefined;
    const start = extend ? range.start : addCalendarDays(range.start, direction * stepDays);
    const end = addCalendarDays(start, stepDays - 1);
    return direction === 1 && end > today ? { start, end: today, stepDays } : { start, end };
}
