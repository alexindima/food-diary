import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';

import { getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { UtcInstant } from '../../../../shared/models/semantics/date-value';
import type { RepeatRow } from './meal-repeat-preview';

export type MealRepeatSelectionRequest = {
    targetDate: UtcInstant;
    mealType: string;
    timeZoneId: string;
    expectedRevision: string;
    servings: number;
    items?: Array<{ id: string; amount: number }>;
    allowDuplicate: boolean;
};

export const REPEAT_STEP = 0.25;
export const REPEAT_MAX = 5;
const QUANTITY_PRECISION = 1_000_000;

export function scaledAmount(amount: number, servings: number): number {
    return Math.round(amount * servings * QUANTITY_PRECISION) / QUANTITY_PRECISION;
}

export function totalGrams(rows: readonly RepeatRow[], amounts: ReadonlyMap<string, number> | null, servings: number): number | null {
    let total = 0;
    for (const row of rows) {
        const value = amounts === null ? row.amount * servings : amounts.get(row.id);
        if (value === undefined) {
            continue;
        }
        if (row.gramsPerUnit === null || !(value > 0)) {
            return null;
        }
        total += row.gramsPerUnit * value;
    }
    return total > 0 ? total : null;
}

export function repeatFailure(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
        return 'MEAL_REPEAT.FAILED';
    }
    const code = getStringProperty(error.error, 'error');
    switch (code ?? '') {
        case 'Product.NotAccessible':
        case 'Recipe.NotAccessible': {
            return 'MEAL_REPEAT.UNAVAILABLE';
        }
        case 'Recipe.ServingConflict': {
            return 'MEAL_REPEAT.RECIPE_CHANGED';
        }
        case 'Product.MeasurementConflict': {
            return 'MEAL_REPEAT.MEASUREMENT_CHANGED';
        }
        case 'Idempotency.InProgress': {
            return 'MEAL_REPEAT.IN_PROGRESS';
        }
        case 'Meal.Duplicate': {
            return 'MEAL_REPEAT.DUPLICATE';
        }
        default: {
            return [HttpStatusCode.Conflict, HttpStatusCode.NotFound].includes(error.status) ? 'MEAL_REPEAT.CHANGED' : 'MEAL_REPEAT.FAILED';
        }
    }
}
