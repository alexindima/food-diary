import { computed, inject, type Signal } from '@angular/core';

import { formatDateInputValue, formatTimeInputValue } from '../../../shared/lib/local-date.utils';
import { type MealTypeOption, resolveMealTypeByClock } from '../../../shared/lib/meal-type.util';
import { UserFacade } from '../../../shared/lib/user.facade';
import { profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { parseProfileInput } from '../../../shared/platform/profile-instant';

export function injectMealProfileZone(): Signal<string> {
    const user = inject(UserFacade).user;
    return computed(
        () => profileDayFormatter(user()?.timeZoneId)?.resolvedOptions().timeZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
}

export function mealTypeForClock(time: string): MealTypeOption {
    const [hour, minute] = time.split(':');
    return resolveMealTypeByClock(Number(hour), Number(minute));
}

export function getDateInputValue(date: Date): string {
    return formatDateInputValue(date);
}

export function getTimeInputValue(date: Date): string {
    return formatTimeInputValue(date);
}

export function isExistingMealLocalDateTime(date: string, time: string, zone?: string): boolean {
    if (zone !== undefined) {
        return parseProfileInput(date, time, zone) !== null;
    }
    const instant = new Date(`${date}T${time}`);
    return Number.isFinite(instant.getTime()) && getDateInputValue(instant) === date && getTimeInputValue(instant) === time;
}
