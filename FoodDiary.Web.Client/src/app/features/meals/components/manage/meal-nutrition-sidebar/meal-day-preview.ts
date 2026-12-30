import { formatDateInputValue } from '../../../../../shared/lib/local-date.utils';
import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import type { Meal } from '../../../../../shared/models/meal.data';
import { dateInProfileZone } from '../../../../../shared/platform/profile-calendar-day';
import type { DailyBalance, DailyNutritionResult } from '../../../../statistics/contracts/daily-nutrition';
import { remainingAfterMeal } from '../../../lib/quick/quick-meal-balance.facade';
import { hasQuickMealBalanceData, quickMealDisplayBalance } from '../../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS } from '../../quick-meal-drawer/quick-meal-display';
import type { NutritionTotals } from '../meal-manage-lib/meal-manage.types';

type PreviewInput = {
    balance: DailyNutritionResult;
    day: string | undefined;
    calendar: Intl.DateTimeFormat | null;
    original: Meal | null;
    totals: NutritionTotals;
};

function withoutOriginalMeal(balance: DailyBalance, { day, calendar, original }: PreviewInput): DailyBalance {
    if (original === null) {
        return balance;
    }
    const instant = new Date(original.date);
    const originalDay = calendar === null ? instant : dateInProfileZone(calendar, instant.getTime());
    // The statistics snapshot already includes this meal only on its original profile day.
    if (formatDateInputValue(originalDay) !== day) {
        return balance;
    }
    return {
        calorieGoal: balance.calorieGoal,
        calories: balance.calories + original.totalCalories,
        protein: balance.protein + original.totalProteins,
        fat: balance.fat + original.totalFats,
        carbs: balance.carbs + original.totalCarbs,
    };
}

export type MealDayPreview = {
    caption: string;
    calories: number;
    goal: number;
    loggedPercent: number;
    mealPercent: number;
    macros: Array<{ label: string; amount: number; exceeded: boolean }>;
};

export function mealDayPreview(input: PreviewInput): MealDayPreview | null {
    const { balance, totals } = input;
    if (balance === null || balance === 'incomplete' || !hasQuickMealBalanceData(totals)) {
        return null;
    }
    const baseline = withoutOriginalMeal(balance, input);
    const left = quickMealDisplayBalance(remainingAfterMeal(baseline, totals));
    const goal = balance.calorieGoal;
    const logged = Math.max(0, goal - baseline.calories);
    // Preserve both contributions when the diary or the current meal takes intake past the goal.
    const scale = Math.max(goal, logged + totals.calories);
    const percent = (value: number): number => (scale > 0 ? (value / scale) * PERCENT_MULTIPLIER : 0);
    return {
        caption: left.calories < 0 ? 'MEAL_NUTRITION.OVER' : 'MEAL_NUTRITION.LEFT',
        calories: Math.abs(left.calories),
        goal,
        loggedPercent: percent(logged),
        mealPercent: percent(totals.calories),
        macros: QUICK_MACROS.map(({ key, label }) => ({
            label,
            amount: Math.abs(left[key]),
            exceeded: left[key] < 0,
        })),
    };
}
