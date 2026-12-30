import { inject, Injectable } from '@angular/core';
import { type Observable, throwError } from 'rxjs';

import { calendarDate, optionalCalendarDate } from '../../../shared/models/semantics/date-value';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../shared/models/semantics/meal-quantity';
import { PLANNED_MEAL_ACTIONS, type PlannedMealEntry, type PlannedProductEntry } from '../../meals/contracts/planned-meal-actions';
import type { MealPlanMeal, MealPlanProduct } from '../models/meal-plan.data';

export type MealPlanDiaryEntry = PlannedMealEntry;
export type MealPlanProductDiaryEntry = PlannedProductEntry;

function isMeasurementRevision(value: number | undefined): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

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

    public listProducts(date: string, toDate?: string): Observable<MealPlanProductDiaryEntry[]> {
        return this.diary.listProducts(calendarDate(date), optionalCalendarDate(toDate));
    }

    public saveProduct(
        product: MealPlanProduct,
        date: string,
        amount: number,
        entry?: MealPlanProductDiaryEntry | null,
    ): Observable<MealPlanProductDiaryEntry> {
        if (!Number.isFinite(amount) || amount <= 0 || amount > MAXIMUM_CONSUMED_QUANTITY) {
            return throwError(() => new RangeError('Invalid product quantity.'));
        }
        if (entry !== undefined && entry !== null) {
            if (entry.planProductId !== product.id || entry.productId !== product.productId || entry.date !== date) {
                return throwError(() => new Error('The diary entry no longer matches the planned product.'));
            }
            return this.diary.updateProduct(entry, amount);
        }
        const revision = product.measurementRevision;
        if (!isMeasurementRevision(revision)) {
            return throwError(() => new Error('Missing product measurement revision.'));
        }
        return this.diary.createProduct({
            date: calendarDate(date),
            planProductId: product.id,
            productId: product.productId,
            expectedUnit: product.unit,
            expectedMeasurementRevision: revision,
            amount,
        });
    }

    public remove(entry: MealPlanDiaryEntry | MealPlanProductDiaryEntry): Observable<void> {
        return this.diary.remove(entry);
    }
}
