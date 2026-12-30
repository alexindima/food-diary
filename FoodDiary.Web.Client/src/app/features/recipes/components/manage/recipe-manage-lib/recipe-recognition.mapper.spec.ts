import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import type { RecipeImportResult } from '../../../../../shared/models/recipe-import.data';
import { prepareRecipeImport } from './recipe-import-merge';
import { buildRecipeDto, createRecipeFormValue } from './recipe-manage-form.mapper';
import { mapRecognizedRecipe } from './recipe-recognition.mapper';

const OUT_OF_RANGE_STEP_INDEX = 4;
const FRACTIONAL_STEP_INDEX = 0.5;
const FRACTIONAL_SERVINGS = 1.5;
const NO_COOK_PREP_MINUTES = 10;

const salad: RecipeImportResult = {
    name: 'Салат с огурцом',
    description: null,
    ingredients: [
        { name: 'Греческий йогурт', amount: '180 г' },
        { name: 'Чеснок', amount: '1½ зубчика' },
        { name: 'Укроп', amount: 'щепотка' },
    ],
    steps: ['Смешать соус.', 'Добавить огурец.', 'Подать сразу.'],
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    authorNutrition: '100 ккал; 20 г белка (порция не указана)',
    sourceUrl: 'https://www.instagram.com/reel/example/',
};

it('keeps a no-cook import time empty in the editor and its save payload while preserving prep minutes', () => {
    const draft = mapRecognizedRecipe({ ...salad, prepMinutes: NO_COOK_PREP_MINUTES, cookMinutes: 0 }, 'Источник', 'Со слов автора');
    expect(draft.prepTime).toBe(NO_COOK_PREP_MINUTES);
    expect(draft.cookTime).toBeNull();

    const payload = buildRecipeDto({ ...createRecipeFormValue(), ...draft }, 'recipe', 1, value => value ?? 0);
    expect(payload.prepTime).toBe(NO_COOK_PREP_MINUTES);
    expect(payload.cookTime).toBeNull();
});

describe('recognized recipe mapping', () => {
    it('keeps ingredient names separate from quantity text in the editor and save payload', () => {
        const draft = mapRecognizedRecipe(
            {
                ...salad,
                ingredients: [
                    { name: 'cornflour / cornstarch', amount: '2 tsp', stepIndex: 0 },
                    { name: 'light soy sauce ((Note 2))', amount: '1 tbsp', stepIndex: 0 },
                    { name: 'sesame oil', amount: '1/2 tsp', stepIndex: 0 },
                ],
            },
            'Source',
            'Author',
        );
        const expectedFields = [
            ['cornflour / cornstarch', '2 tsp'],
            ['light soy sauce ((Note 2))', '1 tbsp'],
            ['sesame oil', '1/2 tsp'],
        ];
        expect(draft.steps?.[0]?.ingredients.map(item => [item.textName, item.amountText])).toEqual(expectedFields);
        const payload = buildRecipeDto({ ...createRecipeFormValue(), ...draft }, 'recipe', 1, value => value ?? 0);
        expect(requiredItem(payload.steps, 0).ingredients.map(item => [item.textName, item.amountText])).toEqual(expectedFields);
    });

    it('keeps quantities as text and attaches ingredients once', () => {
        const draft = mapRecognizedRecipe(salad, 'Источник', 'Со слов автора');
        expect(draft.steps?.[0]?.ingredients.map(item => item.amountText)).toEqual(['180 г', '1½ зубчика', 'щепотка']);
        expect(draft.steps?.[0]?.ingredients.every(item => item.productId === null && item.amount === null)).toBe(true);
        expect(draft.steps?.slice(1).every(step => step.ingredients.length === 0)).toBe(true);
        expect(draft).not.toHaveProperty('prepTime');
        expect(draft).not.toHaveProperty('cookTime');
        expect(draft).not.toHaveProperty('servings');
        expect({ ...createRecipeFormValue(), ...draft }).toMatchObject({ servings: 1, calculateNutritionAutomatically: true });
    });
    it('keeps author nutrition as a note without overriding previous manual totals', () => {
        const draft = mapRecognizedRecipe(salad, 'Источник', 'Со слов автора');
        expect(draft.comment).toContain(salad.sourceUrl);
        expect(draft.comment).toContain(salad.authorNutrition);
        expect(draft).not.toHaveProperty('manualCalories');
        expect(draft).not.toHaveProperty('manualProteins');
    });

    it('assigns source rows to their cooking steps without merging the same ingredient used separately', () => {
        const draft = mapRecognizedRecipe(
            {
                ...salad,
                ingredients: [
                    { name: 'Chicken', amount: '1.25 kg', stepIndex: 2 },
                    { name: 'Black pepper', amount: '1/2 tsp', stepIndex: 1 },
                    { name: 'Black pepper', amount: '1/2 tsp', stepIndex: 3 },
                ],
                steps: ['Preheat oven.', 'Mix seasoning.', 'Season chicken.', 'Mix gravy.'],
            },
            'Source',
            'Author',
        );
        expect(draft.steps?.map(step => step.ingredients.map(item => [item.textName, item.amountText]))).toEqual([
            [],
            [['Black pepper', '1/2 tsp']],
            [['Chicken', '1.25 kg']],
            [['Black pepper', '1/2 tsp']],
        ]);
    });

    it.each([null, undefined, -1, OUT_OF_RANGE_STEP_INDEX, FRACTIONAL_STEP_INDEX])(
        'keeps ingredients with unsupported step index %s in the fallback step',
        stepIndex => {
            const draft = mapRecognizedRecipe(
                { ...salad, ingredients: [{ name: 'Salt', amount: 'to taste', stepIndex }] },
                'Source',
                'Author',
            );
            expect(draft.steps?.[0]?.ingredients[0]?.amountText).toBe('to taste');
            expect(draft.steps?.flatMap(step => step.ingredients)).toHaveLength(1);
        },
    );

    it('keeps ingredients when the source has no instructions', () => {
        const draft = mapRecognizedRecipe({ ...salad, steps: [] }, 'Source', 'Author');
        expect(draft.steps).toHaveLength(1);
        expect(draft.steps?.[0]?.description).toBe('');
        expect(draft.steps?.[0]?.ingredients).toHaveLength(salad.ingredients.length);
    });
});

describe('recognized source metadata', () => {
    it('preserves the user title, notes and timing while appending only new details from the source', () => {
        const sourceUrl = 'https://example.test/salad';
        const current = {
            ...createRecipeFormValue(),
            name: 'My salad',
            prepTime: 10,
            cookTime: 20,
            comment: 'Family notes\r\n\r\nSource: https://example.test/salad',
        };
        const draft = mapRecognizedRecipe({ ...salad, sourceUrl, name: sourceUrl, authorNutrition: '200 kcal' }, 'Source', 'Author');
        const merged = { ...current, ...prepareRecipeImport(draft, current).draft };
        const repeated = { ...merged, ...prepareRecipeImport(draft, merged).draft };
        expect(repeated).toMatchObject({
            name: current.name,
            prepTime: current.prepTime,
            cookTime: current.cookTime,
            comment: 'Family notes\r\n\r\nSource: https://example.test/salad\n\nAuthor: 200 kcal',
        });
        expect(buildRecipeDto(repeated, 'recipe', 1, value => value ?? 0)).toMatchObject({
            prepTime: current.prepTime,
            cookTime: current.cookTime,
            comment: repeated.comment,
        });
    });
});

describe('stated recipe nutrition mapping', () => {
    it('imports the reported five-serving nutrition as manual recipe totals without product creation', () => {
        const draft = mapRecognizedRecipe({ ...salad, servings: 5, nutrition: statedNutrition }, 'Source', 'Author');
        expect(draft).toMatchObject({
            calculateNutritionAutomatically: false,
            manualCalories: 2525,
            manualProteins: 180,
            manualFats: 185,
            manualCarbs: 25,
            manualFiber: 5,
            manualAlcohol: null,
        });
        expect(draft.comment).toContain(salad.authorNutrition);
        expect(draft.steps?.flatMap(step => step.ingredients).every(item => item.productId === null)).toBe(true);
    });

    it('does not multiply whole-recipe nutrition and preserves explicit zeroes and missing optional values', () => {
        const draft = mapRecognizedRecipe(
            {
                ...salad,
                servings: null,
                nutrition: { ...statedNutrition, basis: 'recipe', calories: 333.33, proteins: 0, fats: 0, carbs: 0, fiber: null },
            },
            'Source',
            'Author',
        );
        expect(draft).toMatchObject({
            calculateNutritionAutomatically: false,
            manualCalories: 333.33,
            manualProteins: 0,
            manualFiber: null,
        });
    });

    it.each([
        { ...statedNutrition, basis: 'unknown' as const },
        { ...statedNutrition, basis: 'per100g' as const },
        { ...statedNutrition, proteins: null },
        { ...statedNutrition, calories: -1 },
        { ...statedNutrition, fats: Number.NaN },
        { ...statedNutrition, calories: Number.POSITIVE_INFINITY },
        { ...statedNutrition, calories: 100001 },
        { ...statedNutrition, proteins: 10001 },
    ])('leaves unusable nutrition $basis/$calories/$proteins as a note', nutrition => {
        const draft = mapRecognizedRecipe({ ...salad, servings: 1, nutrition }, 'Source', 'Author');
        expect(draft).not.toHaveProperty('calculateNutritionAutomatically');
        expect(draft).not.toHaveProperty('manualCalories');
        expect(draft.comment).toContain(salad.authorNutrition);
    });

    it.each([null, 0, FRACTIONAL_SERVINGS])('does not treat missing or invalid servings %s as a known nutrition basis', servings => {
        const draft = mapRecognizedRecipe({ ...salad, servings, nutrition: statedNutrition }, 'Source', 'Author');
        expect(draft).not.toHaveProperty('servings');
        expect(draft).not.toHaveProperty('calculateNutritionAutomatically');
        expect(draft).not.toHaveProperty('manualCalories');
    });

    it('checks the manual limits after converting per-serving nutrition to recipe totals', () => {
        const draft = mapRecognizedRecipe({ ...salad, servings: 1000, nutrition: statedNutrition }, 'Source', 'Author');
        expect(draft).not.toHaveProperty('manualCalories');
        expect(draft).not.toHaveProperty('calculateNutritionAutomatically');
    });
});

const statedNutrition: NonNullable<RecipeImportResult['nutrition']> = {
    basis: 'serving',
    calories: 505,
    proteins: 36,
    fats: 37,
    carbs: 5,
    fiber: 1,
    alcohol: null,
};
