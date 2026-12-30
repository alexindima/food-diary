import { DEFAULT_NUTRITION_BASE_AMOUNT, KJ_TO_KCAL_FACTOR } from '../../../../shared/lib/nutrition.constants';
import { scaleNutrientInput } from '../../../../shared/lib/nutrition-form.utils';
import { USDA_NUTRIENT_IDS } from '../../../../shared/lib/usda-nutrient.constants';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import { MeasurementUnit, type ProductSearchSuggestion } from '../../../../shared/models/product.data';
import type { Micronutrient, UsdaFoodDetail } from '../../../../shared/models/usda.data';
import {
    buildResetNutritionPatch,
    getDefaultProductBaseAmount,
    PRODUCT_NUTRITION_FIELDS,
    roundProductNutrientValue,
    sameNutrientAmount,
} from '../../components/manage/product-manage-lib/product-manage-form.mapper';
import type { ProductFormValues } from '../../components/manage/product-manage-lib/product-manage-form.types';
import type { OpenFoodFactsProduct } from '../../models/open-food-facts.data';

type NutritionSourceProduct = OpenFoodFactsProduct | ProductSearchSuggestion;
type ProductNutritionPatchField = keyof Pick<
    ProductFormValues,
    'caloriesPerBase' | 'proteinsPerBase' | 'fatsPerBase' | 'carbsPerBase' | 'fiberPerBase' | 'alcoholPerBase'
>;
type UsdaFoodDetailPrefillPatch = Pick<ProductFormValues, 'name' | 'usdaFdcId' | 'baseUnit' | 'baseAmount'> &
    Partial<Record<ProductNutritionPatchField, number>>;

export function buildOpenFoodFactsLookupPatch(values: ProductFormValues, offProduct: OpenFoodFactsProduct): Partial<ProductFormValues> {
    const patch: Partial<ProductFormValues> = {};

    if (values.name.length === 0) {
        patch.name = offProduct.name;
    }
    if (isEmpty(values.brand) && hasText(offProduct.brand)) {
        patch.brand = offProduct.brand;
    }
    if (values.imageUrl === null && hasText(offProduct.imageUrl)) {
        patch.imageUrl = imageSelection(offProduct.imageUrl, null);
    }

    // A delayed barcode lookup must not interpret a per-100-g label as a volume or piece.
    if (values.baseUnit === MeasurementUnit.G) {
        applyNutritionSourcePatch(patch, values, offProduct, false);
    }
    return patch;
}

export function buildSourceProductPrefillPatch(product: NutritionSourceProduct): Partial<ProductFormValues> {
    const patch: Partial<ProductFormValues> = {};

    if (hasText(product.barcode)) {
        patch.barcode = product.barcode;
    }
    if (product.name.length > 0) {
        patch.name = product.name;
    }
    if (hasText(product.brand)) {
        patch.brand = product.brand;
    }
    if (hasText(product.imageUrl)) {
        patch.imageUrl = imageSelection(product.imageUrl, null);
    }

    applyNutritionSourcePatch(patch, null, product, true);
    return patch;
}

export function buildUsdaFoodDetailPrefillPatch(detail: UsdaFoodDetail): UsdaFoodDetailPrefillPatch {
    const nutrients = detail.nutrients;
    const calories = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.energy], [/^energy$/i]);
    const proteins = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.protein], [/^protein$/i]);
    const fats = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.fat], [/total lipid/i, /^fat$/i]);
    const carbs = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.carbs], [/carbohydrate/i]);
    const fiber = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.fiber], [/fiber/i]);
    const alcohol = getUsdaNutrientAmount(nutrients, [USDA_NUTRIENT_IDS.alcohol], [/alcohol/i]);

    return {
        name: detail.description,
        usdaFdcId: detail.fdcId,
        baseUnit: MeasurementUnit.G,
        baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        ...(!(calories === null) && { caloriesPerBase: Math.round(calories) }),
        ...(!(proteins === null) && { proteinsPerBase: roundProductNutrientValue(proteins) }),
        ...(!(fats === null) && { fatsPerBase: roundProductNutrientValue(fats) }),
        ...(!(carbs === null) && { carbsPerBase: roundProductNutrientValue(carbs) }),
        ...(!(fiber === null) && { fiberPerBase: roundProductNutrientValue(fiber) }),
        ...(!(alcohol === null) && { alcoholPerBase: roundProductNutrientValue(alcohol) }),
    };
}

export { buildResetNutritionPatch };

// A catalog value is per 100 g. A recognized label or an existing product may use a different basis.
export function scaleImportedNutrition(patch: Partial<ProductFormValues>, portionBasis: number | null): Partial<ProductFormValues> {
    const sourceBasis = patch.baseAmount ?? DEFAULT_NUTRITION_BASE_AMOUNT;
    const targetBasis = portionBasis ?? getDefaultProductBaseAmount(patch.baseUnit ?? MeasurementUnit.G);
    if (sourceBasis === targetBasis) {
        return patch;
    }
    const scaled = { ...patch };
    for (const field of PRODUCT_NUTRITION_FIELDS) {
        const amount = patch[field];
        if (amount !== undefined && amount !== null) {
            scaled[field] = scaleNutrientInput(amount, targetBasis / sourceBasis);
        }
    }
    return scaled;
}

export function clearImportedFields(
    draft: ProductFormValues,
    source: Partial<ProductFormValues>,
    portionBasis: number | null,
): Partial<ProductFormValues> {
    const previous = scaleImportedNutrition(source, portionBasis);
    const patch: Partial<ProductFormValues> = { usdaFdcId: null };
    if (previous.name === draft.name) {
        patch.name = '';
    }
    if (previous.brand === draft.brand) {
        patch.brand = null;
    }
    if (previous.imageUrl?.kind === 'remote' && previous.imageUrl.url === draft.imageUrl?.url && draft.images === undefined) {
        patch.imageUrl = null;
    }
    clearUneditedNutrients(draft, previous, patch);
    return patch;
}

function clearUneditedNutrients(draft: ProductFormValues, previous: Partial<ProductFormValues>, patch: Partial<ProductFormValues>): void {
    if (draft.baseUnit !== (previous.baseUnit ?? MeasurementUnit.G)) {
        return;
    }
    for (const field of PRODUCT_NUTRITION_FIELDS) {
        const current = draft[field];
        const imported = previous[field];
        if (imported !== undefined && imported !== null && current !== null && sameNutrientAmount(current, imported)) {
            patch[field] = null;
        }
    }
}

function applyNutritionSourcePatch(
    patch: Partial<ProductFormValues>,
    values: ProductFormValues | null,
    product: NutritionSourceProduct,
    overwrite: boolean,
): void {
    const context = { patch, values, overwrite };
    setNutritionPatchValue(context, 'caloriesPerBase', product.caloriesPer100G, true);
    setNutritionPatchValue(context, 'proteinsPerBase', product.proteinsPer100G);
    setNutritionPatchValue(context, 'fatsPerBase', product.fatsPer100G);
    setNutritionPatchValue(context, 'carbsPerBase', product.carbsPer100G);
    setNutritionPatchValue(context, 'fiberPerBase', product.fiberPer100G);
}

function setNutritionPatchValue(
    context: {
        patch: Partial<ProductFormValues>;
        values: ProductFormValues | null;
        overwrite: boolean;
    },
    field: ProductNutritionPatchField,
    value: number | null | undefined,
    whole = false,
): void {
    if (value === null || value === undefined) {
        return;
    }

    if (!context.overwrite && context.values?.[field] !== null) {
        return;
    }

    context.patch[field] = whole ? Math.round(value) : roundProductNutrientValue(value);
}

function getUsdaNutrientAmount(nutrients: Micronutrient[], nutrientIds: number[], namePatterns: RegExp[]): number | null {
    const nutrient =
        nutrients.find(item => nutrientIds.includes(item.nutrientId)) ??
        nutrients.find(item => namePatterns.some(pattern => pattern.test(item.name)));

    if (nutrient === undefined) {
        return null;
    }

    return nutrient.unit.toLowerCase() === 'kj' ? nutrient.amountPer100g * KJ_TO_KCAL_FACTOR : nutrient.amountPer100g;
}

function hasText(value: string | null | undefined): value is string {
    return value !== null && value !== undefined && value.length > 0;
}

function isEmpty(value: string | null): boolean {
    return value === null || value.length === 0;
}
