import { describe, expect, it } from 'vitest';

import { entityId } from '../../../shared/models/semantics/entity-id';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';
import { catalogQuery, catalogSections, servingNutrition, snackLimit } from './catalog-nutrition';
import { portionLabel } from './catalog-portion-label';
import { publicRecipeFixture } from './public-recipe.test-helper';

const recipe: PublicRecipe = { ...publicRecipeFixture(), missingIngredientCount: 0 };
const half = 0.5;
const filters: PublicRecipeFilters = {
    page: 1,
    category: 'soups',
    search: 'Soup',
    maxCaloriesPerServing: 250,
    minProteinPerServing: 15,
    favoritesOnly: true,
};
const remaining = { calories: 200, protein: 5, fat: 3, carbs: 10 };

describe('Catalog portion nutrition', () => {
    it('divides recipe totals by servings before scaling all four values to the portion', () => {
        expect(servingNutrition(recipe)).toEqual({ calories: 100, protein: 5, fat: 2.5, carbs: 10 });
        expect(servingNutrition(recipe, half)).toEqual({ calories: 50, protein: 2.5, fat: 1.25, carbs: 5 });
    });

    it('accepts known zero values and keeps unknown fiber separate from the four required nutrients', () => {
        const known = { ...recipe, totalFats: 0, totalFiber: null, unknownNutrients: ['FiberPerBase'] };
        expect(servingNutrition(known)).toEqual({ calories: 100, protein: 5, fat: 0, carbs: 10 });
    });

    it.each([
        { missingIngredientCount: 1 },
        { totalCalories: null },
        { totalProteins: null },
        { totalFats: null },
        { totalCarbs: null },
        { unknownNutrients: ['ProteinsPerBase'] },
        { unknownNutrients: ['fat'] },
        { totalProteins: Number.NaN },
        { totalCarbs: -1 },
        { servings: 0 },
    ])('does not turn incomplete or invalid nutrition into a match for %j', invalid => {
        expect(servingNutrition({ ...recipe, ...invalid })).toBeNull();
    });

    it('keeps the request unchanged when matching is disabled', () => {
        expect(catalogQuery(filters, null)).toStrictEqual(filters);
    });

    it('sends the actual manual bounds for each amount and bases the snack cap on the dated goal', () => {
        const goal = { ...remaining, calorieGoal: 1800 };
        const expected = {
            ...filters,
            remainingCalories: 200,
            remainingProtein: 5,
            remainingFat: 3,
            remainingCarbs: 10,
            smartPortions: true,
            snackCalories: 180,
        };
        expect(catalogQuery(filters, goal)).toStrictEqual({ ...expected, snack: false });
        expect(catalogQuery(filters, goal, true)).toStrictEqual({ ...expected, snack: true });
        expect(snackLimit({ ...goal, calorieGoal: 0 })).toBe(0);
        expect(filters).not.toHaveProperty('remainingCalories');
    });

    it.each([
        { amount: 0.25, label: '¼', calories: 25 },
        { amount: 0.5, label: '½', calories: 50 },
        { amount: 0.75, label: '¾', calories: 75 },
        { amount: 1, label: '1', calories: 100 },
        { amount: 1.25, label: '1¼', calories: 125 },
        { amount: 1.5, label: '1½', calories: 150 },
        { amount: 99.75, label: '99¾', calories: 9975 },
    ])('shows the precise amount for $amount portions', ({ amount, label, calories }) => {
        expect(portionLabel(amount)).toBe(label);
        expect(servingNutrition(recipe, amount)?.calories).toBe(calories);
    });

    it('clamps the search budget without destroying the signed values needed for the preview', () => {
        const balance = { calories: -100, protein: -2, fat: -10, carbs: 12 };
        expect(catalogQuery(filters, balance)).toMatchObject({
            remainingCalories: 0,
            remainingProtein: 0,
            remainingFat: 0,
            remainingCarbs: 12,
        });
        expect(balance).toEqual({ calories: -100, protein: -2, fat: -10, carbs: 12 });
    });

    it('preserves server groups, serving-specific order and page boundaries', () => {
        const larger = { ...recipe, recommendedPortions: 1.25, portionGroup: 'protein' };
        const smaller = { ...recipe, id: entityId<'recipe'>('small'), recommendedPortions: 0.75, portionGroup: 'protein' };
        const standard = { ...recipe, id: entityId<'recipe'>('standard'), recommendedPortions: 1, portionGroup: 'balanced' };
        const extra = { ...recipe, id: entityId<'recipe'>('extra'), recommendedPortions: half, portionGroup: 'energy' };
        const page = { data: [larger, smaller, standard, extra], page: 1, limit: 4, totalPages: 2, totalItems: 5 };
        expect(catalogSections({ page, remaining })).toEqual([
            { label: 'PROTEIN', recipes: [larger, smaller] },
            { label: 'BALANCED', recipes: [standard] },
            { label: 'ENERGY', recipes: [extra] },
        ]);
        expect(catalogSections({ page: { ...page, data: [extra], page: 2 }, remaining })).toEqual([{ label: 'ENERGY', recipes: [extra] }]);
        expect(catalogSections({ page, remaining: null })).toEqual([{ label: 'ALL', recipes: page.data }]);
    });
});
