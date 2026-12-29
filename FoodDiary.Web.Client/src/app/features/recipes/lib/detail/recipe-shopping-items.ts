import type { Recipe, RecipeIngredient } from '../../../../shared/models/recipe.data';
import type { ShoppingListItemDto } from '../../../../shared/models/shopping-list.data';
import { resolveServingsUnitKey } from '../recipe-servings.utils';
import { cookingAmount } from './recipe-cooking-amounts';

const MAX_SHOPPING_AMOUNT = 1_000_000;

type RecipeShoppingItem = {
    index: number;
    item: ShoppingListItemDto;
    requiredAmount?: number;
    portionNote?: (amount: number) => string;
};

export function buildRecipeShoppingItems(
    recipe: Recipe,
    translate: (key: string) => string,
    servings = recipe.servings,
): RecipeShoppingItem[] {
    return recipe.steps
        .flatMap(step => step.ingredients)
        .flatMap((ingredient, index): RecipeShoppingItem[] => {
            const entry = toShoppingItem(index, ingredient, translate, cookingAmount(ingredient, servings, recipe.servings));
            return entry === null ? [] : [entry];
        });
}

function toShoppingItem(
    index: number,
    ingredient: RecipeIngredient,
    translate: (key: string) => string,
    scaledAmount: number,
): RecipeShoppingItem | null {
    const name = ingredientName(ingredient);
    if (name.length === 0) {
        return null;
    }

    const item = { name, isChecked: false };
    if (typeof ingredient.textName === 'string') {
        return { index, item: { ...item, note: ingredient.amountText?.trim() ?? null } };
    }

    const amount = shoppingAmount(scaledAmount);
    const productId = ingredient.productId;
    if (typeof productId === 'string') {
        return {
            index,
            requiredAmount: amount ?? undefined,
            item: { ...item, productId, amount, unit: ingredient.productBaseUnit ?? null },
        };
    }

    if (amount === null || typeof ingredient.nestedRecipeId !== 'string') {
        return { index, item: { ...item, note: null } };
    }
    const portionNote = (quantity: number): string => `${quantity} ${translate(resolveServingsUnitKey(quantity))}`;
    return { index, requiredAmount: amount, portionNote, item: { ...item, note: portionNote(amount) } };
}

function ingredientName(ingredient: RecipeIngredient): string {
    return (ingredient.textName ?? ingredient.productName ?? ingredient.nestedRecipeName ?? '').trim();
}

function shoppingAmount(amount: number): number | null {
    return amount > 0 && amount <= MAX_SHOPPING_AMOUNT ? amount : null;
}
