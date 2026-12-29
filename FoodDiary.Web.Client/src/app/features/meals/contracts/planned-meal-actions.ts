import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { CalendarDate } from '../../../shared/models/semantics/date-value';
import type { MealId, MealPlanMealId, RecipeId } from '../../../shared/models/semantics/entity-id';

export type PlannedMealEntry = {
    mealId: MealId;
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

export type PlannedMealActions = {
    list: (date: CalendarDate, toDate?: CalendarDate) => Observable<PlannedMealEntry[]>;
    create: (input: PlannedMealInput) => Observable<PlannedMealEntry>;
    update: (entry: PlannedMealEntry, servings: number) => Observable<PlannedMealEntry>;
    remove: (entry: PlannedMealEntry) => Observable<void>;
};

export const PLANNED_MEAL_ACTIONS = new InjectionToken<PlannedMealActions>('PlannedMealActions');
