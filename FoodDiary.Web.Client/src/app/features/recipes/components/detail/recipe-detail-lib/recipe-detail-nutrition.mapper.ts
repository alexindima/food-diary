import type { NutritionMacroState } from '../../../../../components/shared/nutrition-editor/nutrition-editor';
import { CHART_COLORS, type ChartColorPalette } from '../../../../../constants/chart-colors';
import { NUTRIENT_ROUNDING_FACTOR, PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { calculateMacroBarState } from '../../../../../shared/lib/nutrition-form.utils';
import { normalizeQualityScore } from '../../../../../shared/lib/quality-score.utils';
import { recipeNutrientPerServing } from '../../../../../shared/lib/recipe-nutrition-display.utils';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { scaledRecipeNutrition } from '../../../../meals/contracts/quick-meal';
import { cookingMeasurement } from '../../../lib/detail/recipe-cooking-amounts';
import { RECIPE_DETAIL_MIN_MACRO_BAR_PERCENT } from './recipe-detail.config';
import type { IngredientPreviewItem, MacroBlock } from './recipe-detail.types';

const MIN_MACRO_REFERENCE_VALUE = 1;

type RecipeNutrition = ReturnType<typeof scaledRecipeNutrition>;
export type RecipeDetailViewModel = RecipeNutrition & {
    qualityScore: number;
    qualityGrade: string;
    macroBlocks: MacroBlock[];
    macroSummaryBlocks: MacroBlock[];
    ingredientPreview: IngredientPreviewItem[];
    nutritionModel: RecipeNutrition;
    macroBarState: NutritionMacroState | null;
    totalTime: number | null;
    ingredientCount: number;
};

export function buildRecipeDetailViewModel(
    recipe: Recipe,
    unknownIngredientName: string,
    cookingServings = recipe.servings,
): RecipeDetailViewModel {
    const nutritionModel = servingNutrition(recipe);
    const { proteins, fats, carbs } = nutritionModel;
    const macroReferenceValues = [proteins, fats, carbs].filter(value => value !== null);
    const macroBlocks = buildMacroBlocks(nutritionModel, macroReferenceValues, CHART_COLORS);

    return {
        ...nutritionModel,
        qualityScore: normalizeQualityScore(recipe.qualityScore),
        qualityGrade: recipe.qualityGrade ?? 'yellow',
        macroBlocks,
        macroSummaryBlocks: macroBlocks.filter(macro => macro.labelKey !== 'GENERAL.NUTRIENTS.ALCOHOL' || macro.value !== 0),
        ingredientPreview: buildIngredientPreview(recipe, unknownIngredientName, cookingServings),
        nutritionModel,
        macroBarState: proteins === null || fats === null || carbs === null ? null : calculateMacroBarState(proteins, fats, carbs),
        totalTime: calculateTotalPreparationTime(recipe),
        ingredientCount: computeIngredientCount(recipe),
    };
}

function servingNutrition(recipe: Recipe): RecipeNutrition {
    return scaledRecipeNutrition(
        {
            unknownNutrients: recipe.unknownNutrients,
            missingIngredientCount: recipe.missingIngredientCount,
            totalCalories: recipe.manualCalories ?? recipe.totalCalories,
            totalProteins: recipe.manualProteins ?? recipe.totalProteins,
            totalFats: recipe.manualFats ?? recipe.totalFats,
            totalCarbs: recipe.manualCarbs ?? recipe.totalCarbs,
            totalFiber: recipe.totalFiber ?? recipe.manualFiber ?? computeNutrientFromSteps(recipe, 'fiber'),
            totalAlcohol: recipe.totalAlcohol ?? recipe.manualAlcohol ?? computeNutrientFromSteps(recipe, 'alcohol'),
        },
        recipeNutrientPerServing(1, recipe.servings),
    );
}

function buildMacroBlocks(values: RecipeNutrition, referenceValues: number[], colors: ChartColorPalette): MacroBlock[] {
    return [
        buildMacroBlock('GENERAL.NUTRIENTS.PROTEIN', values.proteins, colors.proteins, referenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.FAT', values.fats, colors.fats, referenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.CARB', values.carbs, colors.carbs, referenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.FIBER', values.fiber, colors.fiber, referenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.ALCOHOL', values.alcohol, colors.alcohol, referenceValues),
    ];
}

function buildMacroBlock(labelKey: string, value: number | null, color: string, referenceValues: number[]): MacroBlock {
    return {
        labelKey,
        value,
        unitKey: 'GENERAL.UNITS.G',
        color,
        percent: value === null ? null : resolveMacroPercent(value, referenceValues),
    };
}

function resolveMacroPercent(value: number, values: number[]): number {
    const max = Math.max(...values, value, MIN_MACRO_REFERENCE_VALUE);
    return Math.max(RECIPE_DETAIL_MIN_MACRO_BAR_PERCENT, Math.round((value / max) * PERCENT_MULTIPLIER));
}

function buildIngredientPreview(recipe: Recipe, unknownIngredientName: string, servings: number): IngredientPreviewItem[] {
    return recipe.steps
        .flatMap(step => step.ingredients)
        .map(ingredient => ({
            name: ingredient.textName ?? ingredient.productName ?? ingredient.nestedRecipeName ?? unknownIngredientName,
            ...cookingMeasurement(ingredient, servings, recipe.servings),
        }));
}

function calculateTotalPreparationTime(recipe: Recipe): number | null {
    const hasPrep = recipe.prepTime !== null && recipe.prepTime !== undefined;
    const hasCook = recipe.cookTime !== null && recipe.cookTime !== undefined;

    if (!hasPrep && !hasCook) {
        return null;
    }

    const prep = recipe.prepTime ?? 0;
    const cook = recipe.cookTime ?? 0;
    const total = prep + cook;

    if (hasPrep && hasCook) {
        return total;
    }

    return hasPrep ? prep : cook;
}

// Legacy recipes without a stored total can use ingredient values only when every row is known.
function computeNutrientFromSteps(recipe: Recipe, nutrient: 'fiber' | 'alcohol'): number | null {
    if (!recipe.isNutritionAutoCalculated || recipe.steps.length === 0) {
        return null;
    }

    let total = 0;
    let hasValue = false;

    for (const step of recipe.steps) {
        for (const ingredient of step.ingredients) {
            const baseAmount = ingredient.productBaseAmount;
            if (typeof baseAmount !== 'number' || ingredient.kind !== 'product') {
                return null;
            }
            const contribution = scaledRecipeNutrition(
                {
                    unknownNutrients: ingredient.unknownNutrients,
                    totalFiber: ingredient.productFiberPerBase,
                    totalAlcohol: ingredient.productAlcoholPerBase,
                },
                ingredient.amount / baseAmount,
            )[nutrient];
            if (contribution === null) {
                return null;
            }
            total += contribution;
            hasValue = true;
        }
    }

    return hasValue ? Math.round(total * NUTRIENT_ROUNDING_FACTOR) / NUTRIENT_ROUNDING_FACTOR : null;
}

function computeIngredientCount(recipe: Recipe): number {
    return recipe.steps.reduce((total, step) => total + step.ingredients.length, 0);
}
