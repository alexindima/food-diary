import { describe, expect, it } from 'vitest';

import { readRecipeCalories, recipeNutrientPerServing } from './recipe-nutrition-display.utils';

const RECIPE_CALORIES = 2525;
const SERVING_CALORIES = 505;
const SERVINGS = 5;
const FRACTIONAL_CALORIES = 333.33;
const HALF_FRACTIONAL_CALORIES = 166.665;

describe('recipe nutrition display', () => {
    it.each(['calories', 'CaloriesPerBase'])('hides partial sums for missing %s', field => {
        expect(readRecipeCalories({ totalCalories: RECIPE_CALORIES, unknownNutrients: [field] })).toBeNull();
    });

    it('hides legacy partial sums but keeps a known total when only fiber is missing', () => {
        const recipe = { totalCalories: RECIPE_CALORIES, missingIngredientCount: 1 };
        expect(readRecipeCalories(recipe)).toBeNull();
        expect(readRecipeCalories({ ...recipe, unknownNutrients: ['fiberPerBase'] })).toBe(RECIPE_CALORIES);
    });

    it('keeps explicit zeroes and leaves missing calories unknown', () => {
        expect(readRecipeCalories({ totalCalories: RECIPE_CALORIES, manualCalories: 0 })).toBe(0);
        expect(readRecipeCalories({ totalCalories: 0 })).toBe(0);
        expect(readRecipeCalories({})).toBeNull();
    });

    it('scales the stored recipe total to one serving without rounding away precision', () => {
        expect(recipeNutrientPerServing(RECIPE_CALORIES, SERVINGS)).toBe(SERVING_CALORIES);
        expect(recipeNutrientPerServing(FRACTIONAL_CALORIES, 2)).toBe(HALF_FRACTIONAL_CALORIES);
    });

    it.each([null, undefined])('preserves missing nutrition %s', value => {
        expect(recipeNutrientPerServing(value, SERVINGS)).toBeNull();
    });

    it('preserves a known zero', () => {
        expect(recipeNutrientPerServing(0, SERVINGS)).toBe(0);
    });

    it.each([null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])('uses one serving for a legacy invalid count %s', servings => {
        expect(recipeNutrientPerServing(RECIPE_CALORIES, servings)).toBe(RECIPE_CALORIES);
    });
});
