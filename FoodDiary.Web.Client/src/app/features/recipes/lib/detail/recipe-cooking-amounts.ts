import type { RecipeIngredient } from '../../../../shared/models/recipe.data';
import { resolveIngredientUnitKey } from '../recipe-servings.utils';

const COOKING_PRECISION = 3;

/** Scale from the saved quantity every time. Free-form quantities are author text, not measurements. */
export function cookingAmount(ingredient: RecipeIngredient, servings: number, original: number): number {
    if (original === servings || original <= 0 || typeof ingredient.textName === 'string') {
        return ingredient.amount;
    }
    const amount = (ingredient.amount * servings) / original;
    const rounded = Number(amount.toFixed(COOKING_PRECISION));
    return rounded === 0 ? amount : rounded;
}

export function cookingMeasurement(
    ingredient: RecipeIngredient,
    servings: number,
    original: number,
): { amount: number | string; unitKey: string | null } {
    if (typeof ingredient.textName === 'string') {
        return { amount: ingredient.amountText ?? '', unitKey: null };
    }
    const amount = cookingAmount(ingredient, servings, original);
    return { amount, unitKey: resolveIngredientUnitKey({ ...ingredient, amount }) };
}
