import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

export type DailyBalance = { calorieGoal: number; calories: number; protein: number; fat: number; carbs: number };
export type DailyNutrition = (day: Date, timeZoneId: string) => Observable<DailyBalance | null>;
export const DAILY_NUTRITION = new InjectionToken<DailyNutrition>('DailyNutrition');
