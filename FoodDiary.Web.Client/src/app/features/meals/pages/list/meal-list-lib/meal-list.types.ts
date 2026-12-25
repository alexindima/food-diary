import type { FavoriteMeal, Meal, MealDaySummary } from '../../../../../shared/models/meal.data';

export type FavoriteMealView = {
    favorite: FavoriteMeal;
    displayName: string | null;
    displayNameKey: string;
};

export type MealDateGroupView = {
    date: Date;
    dateLabel: string;
    totalCalories?: string;
    summary?: MealDaySummary;
    items: Meal[];
};
