// Deliberate public surface; consumers must provide scoped facades at their owner.
export { isConsumedQuantity as validProductAmount } from '../../../shared/models/semantics/meal-quantity';
export { resolveQuickProductAmount } from '../lib/quick/quick-meal.config';
export type { QuickMealItem } from '../lib/quick/quick-meal.service';
export { QuickMealService } from '../lib/quick/quick-meal.service';
export { scaledMealItemNutrition, scaledRecipeNutrition } from '../lib/quick/quick-meal-nutrition';
export { injectProductPortionDraft, type ProductPortionDraft } from '../lib/quick/quick-product-portion';
export { injectRecipePortionDraft, type RecipePortionDraft } from '../lib/quick/quick-recipe-portion';
