import type { Meal, MealDaySummary } from '../../../../../shared/models/meal.data';

export type MealDateGroupView = {
    date: Date;
    dateLabel: string;
    totalCalories?: string;
    summary?: MealDaySummary;
    items: Meal[];
};
