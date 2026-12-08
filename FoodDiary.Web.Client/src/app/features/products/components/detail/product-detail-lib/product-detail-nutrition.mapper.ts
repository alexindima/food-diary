import type { NutritionFormModel, NutritionMacroState } from '../../../../../components/shared/nutrition-editor/nutrition-editor';
import { CHART_COLORS, type ChartColorPalette } from '../../../../../constants/chart-colors';
import { PERCENT_MULTIPLIER } from '../../../../../shared/lib/nutrition.constants';
import { calculateMacroBarState } from '../../../../../shared/lib/nutrition-form.utils';
import { type Product, readProductNutrient } from '../../../../../shared/models/product.data';

const MACRO_SUMMARY_LIMIT = 3;
const MIN_MACRO_BAR_PERCENT = 4;
const MIN_MACRO_REFERENCE_VALUE = 1;

export type ProductDetailMacroBlock = {
    labelKey: string;
    value: number | null;
    unitKey: string;
    color: string;
    percent: number;
};

export type ProductDetailNutritionViewModel = {
    nutritionModel: NutritionFormModel;
    macroBarState: NutritionMacroState;
    macroBlocks: ProductDetailMacroBlock[];
    macroSummaryBlocks: ProductDetailMacroBlock[];
};

export function buildProductDetailNutritionViewModel(
    product: Product,
    colors: ChartColorPalette = CHART_COLORS,
): ProductDetailNutritionViewModel {
    const macroReferenceValues = [product.proteinsPerBase, product.fatsPerBase, product.carbsPerBase];
    const macroBlocks: ProductDetailMacroBlock[] = [
        buildMacroBlock(
            'GENERAL.NUTRIENTS.PROTEIN',
            readProductNutrient(product, 'proteinsPerBase'),
            colors.proteins,
            macroReferenceValues,
        ),
        buildMacroBlock('GENERAL.NUTRIENTS.FAT', readProductNutrient(product, 'fatsPerBase'), colors.fats, macroReferenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.CARB', readProductNutrient(product, 'carbsPerBase'), colors.carbs, macroReferenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.FIBER', readProductNutrient(product, 'fiberPerBase'), colors.fiber, macroReferenceValues),
        buildMacroBlock('GENERAL.NUTRIENTS.ALCOHOL', readProductNutrient(product, 'alcoholPerBase'), colors.alcohol, macroReferenceValues),
    ];

    return {
        nutritionModel: buildNutritionModel(product),
        macroBarState: calculateMacroBarState(product.proteinsPerBase, product.fatsPerBase, product.carbsPerBase),
        macroBlocks,
        macroSummaryBlocks: macroBlocks.slice(0, MACRO_SUMMARY_LIMIT),
    };
}

function buildNutritionModel(product: Product): NutritionFormModel {
    return {
        calories: readProductNutrient(product, 'caloriesPerBase'),
        proteins: readProductNutrient(product, 'proteinsPerBase'),
        fats: readProductNutrient(product, 'fatsPerBase'),
        carbs: readProductNutrient(product, 'carbsPerBase'),
        fiber: readProductNutrient(product, 'fiberPerBase'),
        alcohol: readProductNutrient(product, 'alcoholPerBase'),
    };
}

function buildMacroBlock(labelKey: string, value: number | null, color: string, referenceValues: number[]): ProductDetailMacroBlock {
    return {
        labelKey,
        value,
        unitKey: 'GENERAL.UNITS.G',
        color,
        percent: value === null ? 0 : resolveMacroPercent(value, referenceValues),
    };
}

function resolveMacroPercent(value: number, values: number[]): number {
    const max = Math.max(...values, value, MIN_MACRO_REFERENCE_VALUE);
    return Math.max(MIN_MACRO_BAR_PERCENT, Math.round((value / max) * PERCENT_MULTIPLIER));
}
