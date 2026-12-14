const WEEK_LENGTH = 7;
const MONTHS = { month: 1, quarter: 3, halfYear: 6, year: 12 } as const;

export type RelativePeriod = 'week' | keyof typeof MONTHS;

// All periods include today. Clamp a missing day in a shorter month before
// changing the day, so March 31 minus one month stays in February.
export function reportingPeriodStart(period: RelativePeriod, end: Date): Date {
    const start = new Date(end);
    if (period === 'week') {
        start.setDate(start.getDate() - WEEK_LENGTH + 1);
        return start;
    }
    const day = start.getDate();
    start.setMonth(start.getMonth() - MONTHS[period] + 1, 0);
    start.setDate(Math.min(day, start.getDate()));
    if (period === 'year') {
        start.setDate(start.getDate() + 1);
    }
    return start;
}
