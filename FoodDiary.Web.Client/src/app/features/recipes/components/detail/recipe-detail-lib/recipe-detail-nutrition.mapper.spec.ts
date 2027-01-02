import { describe, expect, it } from 'vitest';

import { MeasurementUnit } from '../../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { recipeIngredientFromStored } from '../../../../../shared/models/recipe-ingredient';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
const RECIPE_DETAIL_INGREDIENT_PREVIEW_LIMIT = 5;
const RECIPE_DETAIL_MACRO_SUMMARY_LIMIT = 4;
import { requiredItem } from '../../../../../../testing/required-item';
import { buildRecipeDetailViewModel } from './recipe-detail-nutrition.mapper';

const TOTAL_CALORIES = 500;
const TOTAL_PROTEINS = 30;
const TOTAL_FATS = 20;
const TOTAL_CARBS = 60;
const TOTAL_FIBER = 8;
const TOTAL_ALCOHOL = 0;
const SERVINGS = 2;
const QUALITY_SCORE = 80;
const DEFAULT_QUALITY_SCORE = 50;
const MANUAL_CALORIES = 200;
const MANUAL_PROTEINS = 10;
const MANUAL_FATS = 5;
const MANUAL_CARBS = 25;
const COMPUTED_FIBER = 4;
const COMPUTED_ALCOHOL = 1;
const MACRO_BLOCK_COUNT = 5;

describe('buildRecipeDetailViewModel nutrition', () => {
    it('builds nutrition form, macro blocks, and summary values from recipe totals', () => {
        const recipe = createRecipe();

        const viewModel = buildRecipeDetailViewModel(recipe, 'Unknown ingredient');

        expect(viewModel.calories).toBe(TOTAL_CALORIES / SERVINGS);
        expect(viewModel.proteins).toBe(TOTAL_PROTEINS / SERVINGS);
        expect(viewModel.fats).toBe(TOTAL_FATS / SERVINGS);
        expect(viewModel.carbs).toBe(TOTAL_CARBS / SERVINGS);
        expect(viewModel.fiber).toBe(TOTAL_FIBER / SERVINGS);
        expect(viewModel.alcohol).toBe(TOTAL_ALCOHOL);
        expect(viewModel.qualityScore).toBe(QUALITY_SCORE);
        expect(viewModel.qualityGrade).toBe('green');
        expect(viewModel.macroBlocks).toHaveLength(MACRO_BLOCK_COUNT);
        expect(viewModel.macroSummaryBlocks).toHaveLength(RECIPE_DETAIL_MACRO_SUMMARY_LIMIT);
        expect(viewModel.nutritionModel).toEqual({
            calories: TOTAL_CALORIES / SERVINGS,
            proteins: TOTAL_PROTEINS / SERVINGS,
            fats: TOTAL_FATS / SERVINGS,
            carbs: TOTAL_CARBS / SERVINGS,
            fiber: TOTAL_FIBER / SERVINGS,
            alcohol: TOTAL_ALCOHOL,
        });
        expect(viewModel.macroBarState?.isEmpty).toBe(false);
    });

    it('falls back to manual values and computes fiber/alcohol from ingredients when totals are absent', () => {
        const recipe = createRecipe({
            qualityScore: null,
            qualityGrade: null,
            totalCalories: null,
            totalProteins: null,
            totalFats: null,
            totalCarbs: null,
            totalFiber: null,
            totalAlcohol: null,
            manualCalories: MANUAL_CALORIES,
            manualProteins: MANUAL_PROTEINS,
            manualFats: MANUAL_FATS,
            manualCarbs: MANUAL_CARBS,
            manualFiber: null,
            manualAlcohol: null,
        });

        const viewModel = buildRecipeDetailViewModel(recipe, 'Unknown ingredient');

        expect(viewModel.calories).toBe(MANUAL_CALORIES / SERVINGS);
        expect(viewModel.proteins).toBe(MANUAL_PROTEINS / SERVINGS);
        expect(viewModel.fats).toBe(MANUAL_FATS / SERVINGS);
        expect(viewModel.carbs).toBe(MANUAL_CARBS / SERVINGS);
        expect(viewModel.fiber).toBe(COMPUTED_FIBER / SERVINGS);
        expect(viewModel.alcohol).toBe(COMPUTED_ALCOHOL / SERVINGS);
        expect(viewModel.qualityScore).toBe(DEFAULT_QUALITY_SCORE);
        expect(viewModel.qualityGrade).toBe('yellow');
    });

    it('scales all displayed nutrients for five servings without changing stored totals or ingredient quantities', () => {
        const recipe = createRecipe({
            servings: 5,
            totalCalories: 2525,
            totalProteins: 180,
            totalFats: 235,
            totalCarbs: 25,
            totalFiber: 5,
        });
        const snapshot = structuredClone(recipe);
        const viewModel = buildRecipeDetailViewModel(recipe, 'Unknown');
        expect(viewModel.nutritionModel).toEqual({ calories: 505, proteins: 36, fats: 47, carbs: 5, fiber: 1, alcohol: 0 });
        expect(recipe).toEqual(snapshot);
        expect(viewModel.ingredientPreview[0]?.amount).toBe(snapshot.steps[0]?.ingredients[0]?.amount);
    });
});

describe('buildRecipeDetailViewModel preview', () => {
    it('keeps every ingredient for expandable preview with units and unknown fallback', () => {
        const recipe = createRecipe({
            steps: [
                {
                    id: 'step-1',
                    stepNumber: 1,
                    title: null,
                    instruction: 'Mix',
                    imageUrl: null,
                    imageAssetId: null,
                    ingredients: Array.from({ length: RECIPE_DETAIL_INGREDIENT_PREVIEW_LIMIT + 1 }, (_, index) =>
                        recipeIngredientFromStored({
                            id: `ingredient-${index}`,
                            amount: index + 1,
                            productName: index === 0 ? null : `Ingredient ${index}`,
                            nestedRecipeName: index === 0 ? null : undefined,
                            productBaseUnit: index === 1 ? '' : MeasurementUnit.G,
                        }),
                    ),
                },
            ],
        });

        const viewModel = buildRecipeDetailViewModel(recipe, 'Unknown ingredient');

        expect(viewModel.ingredientPreview).toHaveLength(RECIPE_DETAIL_INGREDIENT_PREVIEW_LIMIT + 1);
        expect(viewModel.ingredientPreview[0]).toEqual({
            name: 'Unknown ingredient',
            amount: 1,
            unitKey: `GENERAL.UNITS.${MeasurementUnit.G}`,
        });
        expect(requiredItem(viewModel.ingredientPreview, 1).unitKey).toBeNull();
        expect(viewModel.ingredientCount).toBe(RECIPE_DETAIL_INGREDIENT_PREVIEW_LIMIT + 1);
    });

    it('returns null total time when both prep and cook time are missing', () => {
        const viewModel = buildRecipeDetailViewModel(createRecipe({ prepTime: null, cookTime: null }), 'Unknown ingredient');

        expect(viewModel.totalTime).toBeNull();
    });
});

describe('Recipe detail nutrition for stored drafts and partial recipes', () => {
    it('keeps missing nutrition empty for a draft with no steps', () => {
        const recipe = createRecipe({
            steps: [],
            totalCalories: null,
            totalProteins: null,
            totalFats: null,
            totalCarbs: null,
            totalFiber: null,
            totalAlcohol: null,
        });

        const { nutritionModel, macroBarState, ingredientPreview, ingredientCount } = buildRecipeDetailViewModel(recipe, 'Unknown');

        expect(nutritionModel).toEqual({ calories: null, proteins: null, fats: null, carbs: null, fiber: null, alcohol: null });
        expect(macroBarState).toBeNull();
        expect(ingredientPreview).toEqual([]);
        expect(ingredientCount).toBe(0);
    });

    it('keeps unknown fiber and alcohol empty when any ingredient is unresolved, without losing labels', () => {
        const known = recipeIngredientFromStored({
            id: 'known',
            amount: 150,
            productId: 'oats',
            productName: 'Oats',
            productBaseUnit: MeasurementUnit.G,
            productBaseAmount: 100,
            productFiberPerBase: 4,
            productAlcoholPerBase: null,
        });
        const absentBase = recipeIngredientFromStored({
            id: 'absent-base',
            amount: 50,
            productName: 'Legacy syrup',
            productFiberPerBase: 20,
            productAlcoholPerBase: 10,
        });
        const zeroBase = recipeIngredientFromStored({
            id: 'zero-base',
            amount: 50,
            productName: 'Unresolved product',
            productBaseAmount: 0,
            productFiberPerBase: 10,
            productAlcoholPerBase: 10,
        });
        const storedSteps = createRecipe().steps;
        const recipe = createRecipe({
            servings: 3,
            totalFiber: null,
            totalAlcohol: null,
            steps: [{ ...requiredItem(storedSteps, 0), ingredients: [known, absentBase, zeroBase] }],
        });

        const model = buildRecipeDetailViewModel(recipe, 'Unknown');

        expect(model.fiber).toBeNull();
        expect(model.alcohol).toBeNull();
        expect(model.ingredientPreview.map(item => item.name)).toEqual(['Oats', 'Legacy syrup', 'Unresolved product']);
        expect(model.ingredientPreview.map(item => item.amount)).toEqual([known.amount, absentBase.amount, zeroBase.amount]);
        expect(model.macroSummaryBlocks).toContainEqual(expect.objectContaining({ labelKey: 'GENERAL.NUTRIENTS.ALCOHOL', value: null }));
    });

    it('retains explicit manual zero and applies the legacy single-portion display for stored zero servings', () => {
        const recipe = createRecipe({
            servings: 0,
            manualCalories: 0,
            manualFats: 0,
            totalFiber: null,
            totalAlcohol: null,
            manualFiber: 0,
            manualAlcohol: 0,
        });

        const { nutritionModel } = buildRecipeDetailViewModel(recipe, 'Unknown');

        expect(nutritionModel).toEqual({ calories: 0, proteins: TOTAL_PROTEINS, fats: 0, carbs: TOTAL_CARBS, fiber: 0, alcohol: 0 });
    });
});

describe('Recipe detail incomplete nutrients', () => {
    it('excludes partial totals and manual fallbacks only for explicitly unknown fields', () => {
        const model = buildRecipeDetailViewModel(
            createRecipe({
                unknownNutrients: ['calories', 'ProteinPerBase', 'Alcohol'],
                missingIngredientCount: 1,
                manualProteins: MANUAL_PROTEINS,
                totalFats: 0,
            }),
            'Unknown',
        );
        expect(model.nutritionModel).toEqual({
            calories: null,
            proteins: null,
            fats: 0,
            carbs: TOTAL_CARBS / SERVINGS,
            fiber: TOTAL_FIBER / SERVINGS,
            alcohol: null,
        });
        expect(model.macroBarState).toBeNull();
        expect(model.macroBlocks[0]).toMatchObject({ value: null, percent: null });
    });

    it('suppresses all partial sums when the legacy source does not identify which fields are incomplete', () => {
        const model = buildRecipeDetailViewModel(createRecipe({ missingIngredientCount: 1 }), 'Unknown');
        expect(model.nutritionModel).toEqual({ calories: null, proteins: null, fats: null, carbs: null, fiber: null, alcohol: null });
    });
});

describe('Recipe detail ingredient and duration display', () => {
    it('preserves a fractional nested portion and leaves unknown text quantities blank', () => {
        const recipe = createRecipe();
        requiredItem(recipe.steps, 0).ingredients = [
            recipeIngredientFromStored({ id: 'herbs', amount: 0, textName: 'Fresh herbs' }),
            recipeIngredientFromStored({ id: 'salt', amount: 0, textName: 'Salt', amountText: 'To taste' }),
            recipeIngredientFromStored({ id: 'sauce', amount: 0.5, nestedRecipeId: 'sauce-1', nestedRecipeName: 'Tomato sauce' }),
        ];

        const { ingredientPreview } = buildRecipeDetailViewModel(recipe, 'Unknown');

        expect(ingredientPreview).toEqual([
            { name: 'Fresh herbs', amount: '', unitKey: null },
            { name: 'Salt', amount: 'To taste', unitKey: null },
            { name: 'Tomato sauce', amount: 0.5, unitKey: 'RECIPE_DETAIL.SUMMARY.SERVINGS_FEW' },
        ]);
    });

    it.each([
        { prepTime: 0, cookTime: null, expected: 0 },
        { prepTime: null, cookTime: 12, expected: 12 },
    ])('displays $expected minutes when only one recipe duration is provided', ({ prepTime, cookTime, expected }) => {
        const model = buildRecipeDetailViewModel(createRecipe({ prepTime, cookTime }), 'Unknown');

        expect(model.totalTime).toBe(expected);
    });
});

function createRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        description: null,
        comment: null,
        category: null,
        imageUrl: null,
        imageAssetId: null,
        prepTime: 10,
        cookTime: 20,
        servings: 2,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: QUALITY_SCORE,
        qualityGrade: 'green',
        totalCalories: TOTAL_CALORIES,
        totalProteins: TOTAL_PROTEINS,
        totalFats: TOTAL_FATS,
        totalCarbs: TOTAL_CARBS,
        totalFiber: TOTAL_FIBER,
        totalAlcohol: TOTAL_ALCOHOL,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        steps: [
            {
                id: 'step-1',
                stepNumber: 1,
                title: null,
                instruction: 'Mix',
                imageUrl: null,
                imageAssetId: null,
                ingredients: [
                    recipeIngredientFromStored({
                        id: 'ingredient-1',
                        amount: 200,
                        productId: 'product-1',
                        productName: 'Flour',
                        productBaseUnit: MeasurementUnit.G,
                        productBaseAmount: 100,
                        productCaloriesPerBase: 364,
                        productProteinsPerBase: 10,
                        productFatsPerBase: 1,
                        productCarbsPerBase: 76,
                        productFiberPerBase: 2,
                        productAlcoholPerBase: 0.5,
                    }),
                ],
            },
        ],
        ...overrides,
    };
}

it('does not infer zero fiber or alcohol from instruction-only steps', () => {
    const recipe = createRecipe({
        totalFiber: null,
        totalAlcohol: null,
        isNutritionAutoCalculated: true,
        steps: [{ id: 'empty', stepNumber: 1, instruction: 'Serve', ingredients: [] }],
    });
    const result = buildRecipeDetailViewModel(recipe, 'Unknown');
    expect(result.fiber).toBeNull();
    expect(result.alcohol).toBeNull();
});
