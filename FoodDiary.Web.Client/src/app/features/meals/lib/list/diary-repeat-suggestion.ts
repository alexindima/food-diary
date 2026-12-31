import { computed, inject, type Signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { catchError, map, of } from 'rxjs';

import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { type CalendarDate, calendarDate } from '../../../../shared/models/semantics/date-value';
import { profileInputFields, profileStartOfDay } from '../../../../shared/platform/profile-instant';
import { MealService } from '../../api/meal.service';
import { shiftDay } from './diary-calendar';

type EmptyDay = {
    day: Date;
    zone: string;
    recorded: readonly string[];
};

export type DiaryRepeatSuggestion = {
    sourceDate: CalendarDate | '';
    labelKey: string;
    includeYear?: boolean;
};

export function injectDiaryRepeatSuggestion(emptyDay: () => EmptyDay | undefined): Signal<DiaryRepeatSuggestion | undefined> {
    const meals = inject(MealService);
    const context = computed(emptyDay);
    const inWeek = computed(() => {
        const current = context();
        if (current === undefined) {
            return undefined;
        }
        const today = formatDateInputValue(current.day);
        return current.recorded
            .filter(date => date < today)
            .sort()
            .at(-1);
    });
    // Only look beyond the calendar strip if it contains no earlier day.
    const prior = rxResource({
        params: () => (inWeek() === undefined ? context() : undefined),
        stream: ({ params: { day, zone } }) =>
            meals
                .queryOverview(
                    1,
                    1,
                    {
                        dateTo: profileStartOfDay(day, zone).toISOString(),
                        dateToExclusive: true,
                        timeZoneId: zone,
                    },
                    { include: false },
                )
                .pipe(
                    map(result => {
                        const meal = result.allMeals.data[0];
                        return meal === undefined ? null : profileInputFields(new Date(meal.date), zone).date;
                    }),
                    catchError(() => of(null)),
                ),
    });
    return computed(() => {
        const current = context();
        if (current === undefined) {
            return undefined;
        }
        const sourceDate = inWeek() ?? prior.value() ?? '';
        const source = parseLocalDateInputValue(sourceDate);
        if (source === null || source >= current.day) {
            return { sourceDate: '', labelKey: 'MEAL_LIST.REPEAT_DAY.CHOOSE' };
        }
        if (sourceDate === formatDateInputValue(shiftDay(current.day, -1))) {
            return { sourceDate: calendarDate(sourceDate), labelKey: 'MEAL_LIST.REPEAT_DAY.YESTERDAY' };
        }
        return {
            sourceDate: calendarDate(sourceDate),
            labelKey: 'MEAL_LIST.REPEAT_DAY.PREVIOUS',
            includeYear: source.getFullYear() !== current.day.getFullYear(),
        };
    });
}
