import { inject, Injectable } from '@angular/core';
import { type Observable, throwError } from 'rxjs';

import { calendarDate, optionalCalendarDate } from '../../../shared/models/semantics/date-value';
import { PLANNED_MEAL_ACTIONS, type PlannedMealEntry } from '../../meals/contracts/planned-meal-actions';
import type { MealPlanMeal } from '../models/meal-plan.data';

export type MealPlanDiaryEntry = PlannedMealEntry;

@Injectable()
export class MealPlanDiaryFacade {
    private readonly diary = inject(PLANNED_MEAL_ACTIONS);

    public list(date: string, toDate?: string): Observable<MealPlanDiaryEntry[]> {
        return this.diary.list(calendarDate(date), optionalCalendarDate(toDate));
    }

    public save(meal: MealPlanMeal, date: string, servings: number, entry?: MealPlanDiaryEntry | null): Observable<MealPlanDiaryEntry> {
        if (!Number.isFinite(servings) || servings <= 0) {
            return throwError(() => new RangeError('Invalid serving count.'));
        }
        if (entry !== undefined && entry !== null) {
            if (entry.planMealId !== meal.id || entry.recipeId !== meal.recipeId || entry.date !== date) {
                return throwError(() => new Error('The diary entry no longer matches the planned meal.'));
            }
            return this.diary.update(entry, servings);
        }
        const expectedRecipeRevision = meal.recipeServingRevision ?? '';
        if (expectedRecipeRevision.length === 0) {
            return throwError(() => new Error('Missing recipe serving revision.'));
        }
        return this.diary.create({
            date: calendarDate(date),
            planMealId: meal.id,
            recipeId: meal.recipeId,
            expectedRecipeRevision,
            servings,
        });
    }

    public remove(entry: MealPlanDiaryEntry): Observable<void> {
        return this.diary.remove(entry);
    }
}
