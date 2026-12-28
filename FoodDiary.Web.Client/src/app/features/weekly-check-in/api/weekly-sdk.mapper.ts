import type { WeekSummaryHttpResponse } from '../../../shared/api/sdk/generated/model/week-summary-http-response';
import type { WeeklyCheckInHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-check-in-http-response';
import type { WeeklyGoalHttpResponse } from '../../../shared/api/sdk/generated/model/weekly-goal-http-response';
import { requireSdkFields, sdkEnum } from '../../../shared/api/sdk/sdk-response';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { WeeklyCheckInData, WeekSummary } from '../models/weekly-check-in.data';
import type { WeeklyGoal } from '../models/weekly-goal.data';

export function weeklyGoalFromSdk(response: WeeklyGoalHttpResponse): WeeklyGoal {
    const value = requireSdkFields(response, ['id', 'weekStart', 'type', 'targetDays', 'progressDays', 'isCompleted', 'reminderEnabled']);
    return {
        ...value,
        weekStart: calendarDate(value.weekStart),
        type: sdkEnum(value.type, ['DiaryLogging'] as const),
        reminderTime: value.reminderTime ?? null,
        timeZoneOffsetMinutes: value.timeZoneOffsetMinutes ?? null,
    };
}

function bodyMeasurements(week: WeekSummaryHttpResponse): Pick<WeekSummary, 'weightStart' | 'weightEnd' | 'waistStart' | 'waistEnd'> {
    return {
        weightStart: week.weightStart ?? null,
        weightEnd: week.weightEnd ?? null,
        waistStart: week.waistStart ?? null,
        waistEnd: week.waistEnd ?? null,
    };
}
function weekSummaryFromSdk(response: WeekSummaryHttpResponse): WeekSummary {
    const value = requireSdkFields(response, [
        'totalCalories',
        'avgDailyCalories',
        'avgProteins',
        'avgFats',
        'avgCarbs',
        'mealsLogged',
        'daysLogged',
        'totalHydrationMl',
        'avgDailyHydrationMl',
    ]);
    return {
        ...value,
        // The API also retains elapsed-calendar averages for existing consumers.
        // This screen compares only recorded food days and recorded water days.
        avgDailyCalories: value.avgLoggedCalories ?? value.avgDailyCalories,
        avgProteins: value.avgLoggedProteins ?? value.avgProteins,
        avgFats: value.avgLoggedFats ?? value.avgFats,
        avgCarbs: value.avgLoggedCarbs ?? value.avgCarbs,
        avgDailyHydrationMl: value.avgLoggedHydrationMl ?? value.avgDailyHydrationMl,
        days: value.days?.map(day => {
            const item = requireSdkFields(day, [
                'date',
                'mealCount',
                'calories',
                'breakfastCalories',
                'lunchCalories',
                'dinnerCalories',
                'snackCalories',
                'otherCalories',
            ]);
            return { ...item, date: calendarDate(item.date) };
        }),
        ...bodyMeasurements(value),
    };
}

export function weeklyCheckInFromSdk(response: WeeklyCheckInHttpResponse): WeeklyCheckInData {
    const value = requireSdkFields(response, ['thisWeek', 'lastWeek', 'trends', 'suggestions']);
    const trends = requireSdkFields(value.trends, [
        'calorieChange',
        'proteinChange',
        'fatChange',
        'carbChange',
        'hydrationChange',
        'mealsLoggedChange',
    ]);
    return {
        thisWeek: weekSummaryFromSdk(value.thisWeek),
        lastWeek: weekSummaryFromSdk(value.lastWeek),
        suggestions: value.suggestions,
        trends: { ...trends, weightChange: trends.weightChange ?? null, waistChange: trends.waistChange ?? null },
    };
}
