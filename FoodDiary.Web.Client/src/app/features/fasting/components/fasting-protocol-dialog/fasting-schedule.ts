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
    rows: ScheduleRow[];
    firstWindow?: string;
};

export function scheduleFor(
    plan: FastingPlanSelection,
    start: Date,
    now: Date,
    { language, timeZone }: { language: string; timeZone?: string },
): FastingSchedule {
    // The API measures elapsed hours. Only convert to the profile's calendar when displaying each boundary.
    const at = (hours: number): Date => new Date(start.getTime() + hours * MS_PER_HOUR);
    const stamp = (date: Date): string => fastingDateTime(date, now, language, timeZone);
    const range = (from: Date, to: Date): string => {
        const end = fastingDayKey(from, timeZone) === fastingDayKey(to, timeZone) ? fastingTime(to, timeZone) : stamp(to);
        return `${stamp(from)} – ${end}`;
    };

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
                        unit: dayUnit(plan.fastDays, language),
                    },
                    {
                        icon: 'restaurant',
                        tone: 'food',
                        title: 'FASTING.WIZARD.FOOD_DAYS',
                        value: plan.eatDays,
                        unit: dayUnit(plan.eatDays, language),
                    },
                ],
                firstWindow: range(at(fastingHours), at(firstWindowEnd)),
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

export function dialPosition(instant: Date, timeZone?: string): number {
    return fastingMinute(instant, timeZone) / (MINUTES_PER_HOUR * HOURS_PER_DAY);
}
