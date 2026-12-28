import type { CalendarDate } from '../../../shared/models/semantics/date-value';

export type WeeklyFoodDay = {
    date: CalendarDate;
    mealCount: number;
    calories: number;
    breakfastCalories: number;
    lunchCalories: number;
    dinnerCalories: number;
    snackCalories: number;
    otherCalories: number;
};

export type WeeklyCheckInData = {
    thisWeek: WeekSummary;
    lastWeek: WeekSummary;
    trends: WeekTrend;
    suggestions: string[];
};

export type WeekSummary = {
    days?: readonly WeeklyFoodDay[];
    hydrationDaysLogged?: number;
    totalCalories: number;
    avgDailyCalories: number;
    avgProteins: number;
    avgFats: number;
    avgCarbs: number;
    mealsLogged: number;
    daysLogged: number;
    weightStart: number | null;
    weightEnd: number | null;
    waistStart: number | null;
    waistEnd: number | null;
    totalHydrationMl: number;
    avgDailyHydrationMl: number;
};

export type WeekTrend = {
    calorieChange: number;
    proteinChange: number;
    fatChange: number;
    carbChange: number;
    weightChange: number | null;
    waistChange: number | null;
    hydrationChange: number;
    mealsLoggedChange: number;
};
