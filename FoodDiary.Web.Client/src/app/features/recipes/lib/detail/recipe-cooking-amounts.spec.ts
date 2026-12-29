import { describe, expect, it } from 'vitest';

import { recipeIngredientFromStored } from '../../../../shared/models/recipe-ingredient';
import { cookingAmount } from './recipe-cooking-amounts';

describe('Recipe ingredient scaling', () => {
    it('keeps a small positive quantity when display rounding would turn it into zero', () => {
        const ingredient = recipeIngredientFromStored({ id: 'salt', productId: 'salt', amount: 0.001 });
        const portions = 4;
        expect(cookingAmount(ingredient, 1, portions)).toBe(ingredient.amount / portions);
        expect(cookingAmount(ingredient, portions, portions)).toBe(ingredient.amount);
    });
});
