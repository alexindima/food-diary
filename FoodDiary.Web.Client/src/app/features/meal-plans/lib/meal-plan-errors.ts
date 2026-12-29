import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';

export function mealPlanErrorKey(error: unknown, fallback: string): string {
    const body = getRecordProperty(error, 'error');
    const code = getStringProperty(body, 'error') ?? getStringProperty(body, 'code');
    if (code === 'MealPlan.RecipeUnavailable') {
        return 'MEAL_PLANS.UI.RECIPE_UNAVAILABLE';
    }
    return code === 'MealPlan.NoIngredients' ? 'MEAL_PLANS.UI.NO_PRODUCTS' : fallback;
}
