import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import type { PublicRecipe, PublicRecipeIngredient } from '../models/public-recipe.data';
import { publicRecipeFixture } from './public-recipe.test-helper';
import { publicIngredientUnit, publicRecipeSeo, recipeImages, scaleIngredient } from './public-recipe.utils';

const TARGET_SERVINGS = 4;
const EXPECTED_AMOUNT = 200;
const SCHEMA_INGREDIENT_GRAMS = 100;

it('uses neutral serving labels for quantities without an amount', () => {
    expect(publicIngredientUnit('serving', null, 'en')).toBe('SERVINGS_OTHER');
});

it('keeps unlabelled quantities and omits empty instructions from legacy schema', () => {
    const recipe = completeRecipe();
    delete recipe.unknownNutrients;
    const step = requiredItem(recipe.steps, 0);
    requiredItem(step.ingredients, 0).unit = null;
    step.instruction = ' ';
    const schema = publicRecipeSeo(recipe).recipeStructuredData;
    expect(schema?.['recipeIngredient']).toEqual(['Rice — 100']);
    expect(schema?.['recipeInstructions']).toBeUndefined();
});

describe('public recipe presentation', () => {
    it('preserves cover order without duplicate photos', () => {
        expect(recipeImages(publicRecipeFixture())).toEqual(['cover.jpg', 'second.jpg']);
        expect(recipeImages({ imageUrl: null, images: [] })).toEqual([]);
    });
    it('scales numeric quantities, leaving free text unscaled', () => {
        const ingredient: PublicRecipeIngredient = {
            name: 'Rice',
            amount: 100,
            unit: 'g',
            amountText: null,
            recipeId: null,
            isAvailable: true,
        };
        expect(scaleIngredient(ingredient, TARGET_SERVINGS, 2)).toBe(EXPECTED_AMOUNT);
        expect(scaleIngredient({ ...ingredient, amount: null, amountText: 'to taste' }, TARGET_SERVINGS, 2)).toBeNull();
    });
    it('omits unavailable ingredients and incomplete nutrition from structured data', () => {
        const recipe = publicRecipeFixture();
        requiredItem(recipe.steps, 0).ingredients = [
            { name: null, amount: null, unit: null, amountText: null, recipeId: null, isAvailable: false },
        ];
        const seo = publicRecipeSeo(recipe);
        expect(seo.title).toBe('Soup');
        expect(seo.recipeStructuredData).not.toHaveProperty('recipeIngredient');
        expect(seo.recipeStructuredData).not.toHaveProperty('nutrition');
    });
});

describe('public recipe search metadata', () => {
    it('uses the first instruction as description and omits absent schema fields', () => {
        const recipe = {
            ...publicRecipeFixture(),
            description: null,
            category: null,
            prepTime: null,
            cookTime: null,
        };

        const seo = publicRecipeSeo(recipe);

        expect(seo.description).toBe('Boil');
        const serialized = JSON.stringify(seo.recipeStructuredData);
        expect(serialized).not.toMatch(/"(?:description|recipeCategory|prepTime|cookTime)":/u);
        expect(seo.recipeStructuredData?.['recipeInstructions']).toEqual([{ '@type': 'HowToStep', text: 'Boil' }]);
    });

    it('uses the recipe title when a legacy public recipe has no instructions or description', () => {
        const recipe = { ...publicRecipeFixture(), description: null, imageUrl: null, images: [], steps: [] };

        const seo = publicRecipeSeo(recipe);

        expect(seo.title).toBe(recipe.name);
        expect(seo.description).toBe(recipe.name);
        expect(seo.imageUrl).toBeUndefined();
        expect(seo.recipeStructuredData).not.toHaveProperty('image');
        expect(seo.recipeStructuredData).not.toHaveProperty('recipeInstructions');
        expect(seo.recipeStructuredData).not.toHaveProperty('author');
    });

    it('preserves free-text amounts, numeric units and named steps when publishing recipe schema', () => {
        const recipe = publicRecipeFixture();
        recipe.steps[0] = {
            ...requiredItem(recipe.steps, 0),
            title: 'Prepare the vegetables',
            images: ['prep.jpg'],
            ingredients: [
                { name: 'Black pepper', amount: null, unit: null, amountText: 'to taste', recipeId: null, isAvailable: true },
                { name: 'Carrot', amount: SCHEMA_INGREDIENT_GRAMS, unit: 'g', amountText: null, recipeId: null, isAvailable: true },
                { name: 'Unavailable', amount: null, unit: null, amountText: null, recipeId: null, isAvailable: false },
            ],
        };

        const schema = publicRecipeSeo(recipe).recipeStructuredData;

        expect(schema?.['recipeIngredient']).toEqual(['Black pepper — to taste', 'Carrot — 100 g']);
        expect(schema?.['recipeInstructions']).toEqual([
            { '@type': 'HowToStep', name: 'Prepare the vegetables', text: 'Boil', image: ['prep.jpg'] },
        ]);
    });
});

function completeRecipe(): PublicRecipe {
    const recipe = publicRecipeFixture();
    requiredItem(recipe.steps, 0).ingredients = [
        { name: 'Rice', amount: SCHEMA_INGREDIENT_GRAMS, unit: 'g', amountText: null, recipeId: null, isAvailable: true },
    ];
    return { ...recipe, missingIngredientCount: 0, unknownNutrients: [], authorName: 'Анна', language: 'ru' };
}

describe('public recipe structured data', () => {
    it.each([
        { language: 'ru', units: ['40 г', '1,5 мл', '2 шт.', '1 порция', '2 порции', '5 порций'] },
        { language: 'en', units: ['40 g', '1.5 ml', '2 pcs', '1 serving', '2 servings', '5 servings'] },
    ])('formats ingredient quantities in the published recipe language ($language)', ({ language, units }) => {
        const recipe = { ...completeRecipe(), language };
        const step = requiredItem(recipe.steps, 0);
        const item = requiredItem(step.ingredients, 0);
        step.ingredients = [
            { ...item, amount: 40, unit: 'G' },
            { ...item, amount: 1.5, unit: 'Ml' },
            { ...item, amount: 2, unit: 'Pcs' },
            { ...item, amount: 1, unit: 'serving' },
            { ...item, amount: 2, unit: 'serving' },
            { ...item, amount: 5, unit: 'serving' },
            { ...item, amount: 1, unit: 'custom' },
            { ...item, amount: 1, unit: 'Gram', amountText: 'to taste' },
        ];
        expect(publicRecipeSeo(recipe).recipeStructuredData?.['recipeIngredient']).toEqual(
            [...units, '1 custom', 'to taste'].map(value => `Rice — ${value}`),
        );
    });

    it('publishes the visible author and rounded nutrients per serving', () => {
        const recipe = { ...completeRecipe(), totalCalories: 231.5, totalCarbs: 0 };
        expect(publicRecipeSeo(recipe).recipeStructuredData).toMatchObject({
            author: { '@type': 'Person', name: 'Анна' },
            inLanguage: 'ru',
            recipeYield: '2',
            nutrition: {
                '@type': 'NutritionInformation',
                calories: '115.8 kcal',
                proteinContent: '5 g',
                fatContent: '2.5 g',
                carbohydrateContent: '0 g',
                fiberContent: '1 g',
            },
        });
    });

    it.each([
        { totalFats: null },
        { totalCalories: Number.NaN },
        { totalFiber: -1 },
        { servings: 0 },
        { missingIngredientCount: 1 },
        { missingIngredientNames: ['Mint'] },
        { unknownNutrients: ['Protein'] },
        { steps: [] },
    ])('omits partial or unreliable nutrition for %j', fields => {
        const recipe = { ...completeRecipe(), ...fields };
        expect(publicRecipeSeo(recipe).recipeStructuredData).not.toHaveProperty('nutrition');
    });

    it('skips empty media, missing names and hidden ingredients, preserving named ingredients without amounts', () => {
        const recipe = { ...completeRecipe(), authorName: ' ', imageUrl: null, images: [' '] };
        const step = requiredItem(recipe.steps, 0);
        step.images = [' '];
        const item = requiredItem(step.ingredients, 0);
        step.ingredients = [
            { ...item, name: 'Salt', amount: null, unit: null },
            { ...item, name: 'Private', isAvailable: false },
            { ...item, name: ' ' },
        ];
        const schema = publicRecipeSeo(recipe).recipeStructuredData;
        expect(schema?.['recipeIngredient']).toEqual(['Salt']);
        expect(schema).not.toHaveProperty('author');
        expect(schema).not.toHaveProperty('image');
        expect(schema).not.toHaveProperty('nutrition');
        expect(JSON.stringify(schema)).not.toContain('Private');
    });
});
