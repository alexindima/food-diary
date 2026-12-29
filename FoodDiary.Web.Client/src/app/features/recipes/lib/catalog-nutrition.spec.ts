import { describe, expect, it } from 'vitest';

import { entityId } from '../../../shared/models/semantics/entity-id';
import type { PublicRecipe, PublicRecipeFilters } from '../models/public-recipe.data';
import { catalogQuery, catalogSections, servingNutrition } from './catalog-nutrition';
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

    it('translates half-serving targets and manual bounds to whole-serving API filters without changing the original request', () => {
        const expected = { ...filters, remainingCalories: 200, remainingProtein: 5, remainingFat: 3, remainingCarbs: 10 };
        expect(catalogQuery(filters, remaining)).toStrictEqual(expected);
        expect(catalogQuery(filters, remaining, half)).toStrictEqual({
            ...filters,
            remainingCalories: 400,
            maxCaloriesPerServing: 500,
            minProteinPerServing: 30,
        });
        expect(catalogQuery(filters, remaining)).toStrictEqual(expected);
        expect(filters).not.toHaveProperty('remainingCalories');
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

    it('distinguishes complete protein matches from recipes exceeding the remaining fat or carbs and recipes below the protein target', () => {
        const fat = { ...recipe, id: entityId<'recipe'>('fat'), totalFats: 8 };
        const carbs = { ...recipe, id: entityId<'recipe'>('carbs'), totalCarbs: 22 };
        const lowProtein = { ...recipe, id: entityId<'recipe'>('low-protein'), totalProteins: 8 };
        const page = { data: [recipe, fat, carbs, lowProtein], page: 1, limit: 20, totalPages: 1, totalItems: 4 };
        expect(catalogSections({ page, portions: 1, remaining })).toEqual([
            { label: 'PROTEIN', recipes: [recipe] },
            { label: 'OTHER', recipes: [fat, carbs, lowProtein] },
        ]);
        expect(catalogSections({ page, portions: half, remaining })).toEqual([{ label: 'HALF', recipes: page.data }]);
        expect(catalogSections({ page, portions: 1, remaining: { ...remaining, protein: 0 } })).toEqual([
            { label: 'ENERGY', recipes: page.data },
        ]);
    });
});
