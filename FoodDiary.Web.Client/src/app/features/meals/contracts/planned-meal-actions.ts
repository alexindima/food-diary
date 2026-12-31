import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { MeasurementUnit } from '../../../shared/models/product.data';
import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { EntityId, MealId, MealPlanMealId, ProductId, RecipeId } from '../../../shared/models/semantics/entity-id';

export type PlannedMealEntry = {
    mealId: MealId;
    canRemoveFromPlan: boolean;
    planMealId: MealPlanMealId;
    date: CalendarDate;
    recipeId: RecipeId;
    servings: number;
    revision: string;
    caloriesPerServing: number | null;
    proteinsPerServing: number | null;
    fatsPerServing: number | null;
    carbsPerServing: number | null;
};

export type PlannedMealInput = Pick<PlannedMealEntry, 'planMealId' | 'recipeId' | 'date' | 'servings'> & {
    expectedRecipeRevision: string;
};

export type PlannedProductEntry = {
    mealId: MealId;
    canRemoveFromPlan: boolean;
    planProductId: EntityId<'meal-plan-product'>;
    productId: ProductId;
    date: CalendarDate;
    amount: number;
    unit: MeasurementUnit;
    revision: string;
    baseAmount: number;
    caloriesPerBase: number | null;
    proteinsPerBase: number | null;
    fatsPerBase: number | null;
    carbsPerBase: number | null;
};

export type PlannedProductInput = Pick<PlannedProductEntry, 'planProductId' | 'productId' | 'date' | 'amount'> & {
    expectedUnit: MeasurementUnit;
    expectedMeasurementRevision: number;
};

export type PlannedMealActions = {
    list: (date: CalendarDate, toDate?: CalendarDate) => Observable<PlannedMealEntry[]>;
    create: (input: PlannedMealInput) => Observable<PlannedMealEntry>;
    update: (entry: PlannedMealEntry, servings: number) => Observable<PlannedMealEntry>;
    listProducts: (date: CalendarDate, toDate?: CalendarDate) => Observable<PlannedProductEntry[]>;
    createProduct: (input: PlannedProductInput) => Observable<PlannedProductEntry>;
    updateProduct: (entry: PlannedProductEntry, amount: number) => Observable<PlannedProductEntry>;
    remove: (entry: PlannedMealEntry | PlannedProductEntry) => Observable<void>;
};

export const PLANNED_MEAL_ACTIONS = new InjectionToken<PlannedMealActions>('PlannedMealActions');
