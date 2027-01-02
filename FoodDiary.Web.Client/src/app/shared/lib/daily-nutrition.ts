import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

export type DailyBalance = {
    calorieGoal: number;
    calories: number;
    protein: number;
    fat: number;
    carbs: number;
    /** Dated targets read alongside the diary, if available from the provider. */
    goals?: { calories: number; proteins: number; fats: number; carbs: number };
};
// Missing goals and incomplete logged nutrition require different guidance.
export type DailyNutritionResult = DailyBalance | 'incomplete' | null;
export type DailyNutrition = (day: Date, timeZoneId: string) => Observable<DailyNutritionResult>;
export const DAILY_NUTRITION = new InjectionToken<DailyNutrition>('DailyNutrition');
