import type { Meal } from '../../../../shared/models/meal.data';

export type MealRepeatDayDialogData = {
    sourceDate: string;
    filteredSource?: boolean;
    targetDate: string;
    timeZoneId: string;
    today: string;
};

export type MealRepeatDayReceipt = {
    count: number;
    undoToken: string;
    /** Deadline on the monotonic browser clock, computed for this HTTP response only. */
    undoDeadlineMs: number;
};

export type MealRepeatDayResult = { targetDate: string };

export type MealDayVersion = { mealId: string; expectedRevision: string };

export type MealRepeatDayRequest = {
    sourceDate: string;
    targetDate: string;
    timeZoneId: string;
    items: Array<MealDayVersion & { servings: number; allowDuplicate: boolean }>;
    targetMeals: MealDayVersion[];
};

export type MealRepeatDayRow = {
    id: string;
    typeKey: string;
    time: string;
    description: string;
    imageUrl: string;
    placeholder: string;
    parts: Array<{ name: string; amount: number; unit: string }>;
    selected: boolean;
    servings: number;
    calories: number | null;
    match: 'occupied' | 'duplicate' | null;
};

export type MealRepeatDaySummary = {
    count: number;
    calories: number | null;
    proteins: number | null;
    fats: number | null;
    carbs: number | null;
    fiber: number | null;
    priorCalories: number | null;
    goal: number | null;
    priorCount: number;
    duplicateCount: number;
    occupiedCount: number;
};

export type DayMealChoice = Pick<MealRepeatDayRow, 'servings' | 'selected' | 'match' | 'time'> & { meal: Meal; validTime: boolean };
