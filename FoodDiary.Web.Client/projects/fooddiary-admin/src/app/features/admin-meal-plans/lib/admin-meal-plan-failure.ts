import { adminApiErrorCode } from '../../../shared/api/admin-api-error';

export function adminMealPlanSaveFailureKey(error: unknown): string {
    const code = adminApiErrorCode(error);
    if (code === 'MealPlan.RevisionConflict') {
        return 'ADMIN_MEAL_PLANS.CONFLICT';
    }
    return code === 'MealPlan.HiddenRecipeReferences' ? 'ADMIN_MEAL_PLANS.HIDDEN_RECIPES' : 'ADMIN_MEAL_PLANS.SAVE_ERROR';
}
