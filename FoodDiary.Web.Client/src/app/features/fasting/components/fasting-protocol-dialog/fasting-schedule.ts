import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_HOUR } from '../../../../shared/lib/time.constants';
import type { FastingPlanSelection } from '../../lib/fasting-plan';
import { fastingDateTime, fastingDayKey, fastingMinute, fastingTime } from '../../lib/fasting-time';
import { dayUnit } from './fasting-wizard.model';

type ScheduleRow = {
    icon: string;
    tone: 'food' | 'fast' | 'once';
    title: string;
    time?: string;
    value?: number;
    unit?: string;
};

export type FastingSchedule = {
    rows: [ScheduleRow, ScheduleRow];
    firstWindow?: string;
    eatWindowHours?: number;
};

type ScheduleFormat = { language: string; timeZone?: string; absoluteDates?: boolean };

function scheduleClock(
    now: Date,
    { language, timeZone, absoluteDates = false }: ScheduleFormat,
): { stamp: (date: Date) => string; range: (from: Date, to: Date) => string } {
    const calendar = absoluteDates ? new Intl.DateTimeFormat(language, { timeZone, day: 'numeric', month: 'short' }) : null;
    const stamp = (date: Date): string =>
        calendar === null ? fastingDateTime(date, now, language, timeZone) : `${calendar.format(date)}, ${fastingTime(date, timeZone)}`;
    const range = (from: Date, to: Date): string => {
        const end = fastingDayKey(from, timeZone) === fastingDayKey(to, timeZone) ? fastingTime(to, timeZone) : stamp(to);
        return `${stamp(from)} – ${end}`;
    };
    return { stamp, range };
}

export function scheduleFor(plan: FastingPlanSelection, start: Date, now: Date, format: ScheduleFormat): FastingSchedule {
    // The API measures elapsed hours. Only convert to the profile's calendar when displaying each boundary.
    const at = (hours: number): Date => new Date(start.getTime() + hours * MS_PER_HOUR);
    const { stamp, range } = scheduleClock(now, format);

    switch (plan.mode) {
        case 'extended': {
            return {
                rows: [
                    { icon: 'play_arrow', tone: 'once', title: 'FASTING.WIZARD.OPEN', time: stamp(start) },
                    {
                        icon: 'flag',
                        tone: 'once',
                        title: 'FASTING.WIZARD.FINISH',
                        time: stamp(at(plan.extendedHours)),
                        value: plan.extendedHours,
                        unit: 'FASTING.HOURS',
                    },
                ],
            };
        }
        case 'cyclic': {
            const fastingHours = plan.fastDays * HOURS_PER_DAY;
            // Switching to an eating day starts its window immediately; the user confirms each transition.
            const firstWindowEnd = fastingHours + plan.eatWindowHours;
            return {
                rows: [
                    {
                        icon: 'dark_mode',
                        tone: 'fast',
                        title: 'FASTING.WIZARD.FAST',
                        time: range(start, at(fastingHours)),
                        value: plan.fastDays,
                        unit: dayUnit(plan.fastDays, format.language),
                    },
                    {
                        icon: 'restaurant',
                        tone: 'food',
                        title: 'FASTING.WIZARD.FOOD_DAYS',
                        value: plan.eatDays,
                        unit: dayUnit(plan.eatDays, format.language),
                    },
                ],
                firstWindow: range(at(fastingHours), at(firstWindowEnd)),
                eatWindowHours: plan.eatWindowHours,
            };
        }
        case 'intermittent': {
            const end = at(plan.intermittentHours);
            return {
                rows: [
                    {
                        icon: 'dark_mode',
                        tone: 'fast',
                        title: 'FASTING.WIZARD.FAST',
                        time: range(start, end),
                        value: plan.intermittentHours,
                        unit: 'FASTING.HOURS',
                    },
                    {
                        icon: 'restaurant',
                        tone: 'food',
                        title: 'FASTING.WIZARD.WINDOW',
                        time: range(end, at(HOURS_PER_DAY)),
                        value: HOURS_PER_DAY - plan.intermittentHours,
                        unit: 'FASTING.HOURS',
                    },
                ],
            };
        }
    }
}

export function scheduleRows(schedule: FastingSchedule, compact: boolean): ScheduleRow[] {
    const [start, end] = schedule.rows;
    if (schedule.firstWindow !== undefined) {
        const firstWindow: ScheduleRow = {
            icon: 'restaurant',
            tone: 'food',
            title: 'FASTING.WIZARD.FIRST_WINDOW',
            time: schedule.firstWindow,
        };
        // The editor already shows the two day counts and window length in the steppers.
        if (compact) {
            return [{ ...start, value: undefined, unit: undefined }, firstWindow];
        }
        return [start, { ...end, icon: 'calendar_today' }, { ...firstWindow, value: schedule.eatWindowHours, unit: 'FASTING.HOURS' }];
    }
    if (!compact && end.tone === 'once') {
        return [
            start,
            { icon: 'schedule', tone: 'once', title: 'FASTING.WIZARD.DURATION', value: end.value, unit: end.unit },
            { ...end, value: undefined, unit: undefined },
        ];
    }
    return schedule.rows;
}

export function dialPosition(instant: Date, timeZone?: string): number {
    return fastingMinute(instant, timeZone) / (MINUTES_PER_HOUR * HOURS_PER_DAY);
}
