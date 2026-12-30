import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../../shared/lib/nutrition.constants';
import { getControlNumericValue, scaleNutrientInput } from '../../../../../shared/lib/nutrition-form.utils';
import { normalizeProductType as normalizeProductTypeValue } from '../../../../../shared/lib/product-type.utils';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import {
    type CreateProductRequest,
    MeasurementUnit,
    type Product,
    PRODUCT_NUTRIENT_FIELDS,
    ProductType,
    ProductVisibility,
    readProductNutrient,
} from '../../../../../shared/models/product.data';
import type { ProductAiRecognitionResult } from '../../../dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog.types';
import { PRODUCT_MAX_PHOTOS, PRODUCT_NUTRIENT_ROUNDING_FACTOR } from '../../../lib/product-manage.constants';
import type { NutritionMode, ProductFormValues } from './product-manage-form.types';

export type NutritionValues = {
    caloriesPerBase: number | null;
    proteinsPerBase: number | null;
    fatsPerBase: number | null;
    carbsPerBase: number | null;
    fiberPerBase: number | null;
    alcoholPerBase: number | null;
};

export type ProductNutritionValues = {
    caloriesPerBase: number;
    proteinsPerBase: number;
    fatsPerBase: number;
    carbsPerBase: number;
    fiberPerBase: number;
    alcoholPerBase: number;
};

export type NutritionField = keyof NutritionValues;

export const PRODUCT_NUTRITION_FIELDS: readonly NutritionField[] = PRODUCT_NUTRIENT_FIELDS;

export function createProductForm(): ProductFormValues {
    return {
        name: '',
        barcode: null,
        brand: null,
        productType: ProductType.Other,
        description: null,
        comment: null,
        imageUrl: null,
        baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        defaultPortionAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        baseUnit: MeasurementUnit.G,
        caloriesPerBase: null,
        proteinsPerBase: null,
        fatsPerBase: null,
        carbsPerBase: null,
        fiberPerBase: null,
        alcoholPerBase: null,
        visibility: ProductVisibility.Private,
        usdaFdcId: null,
    };
}

export function getDefaultProductBaseAmount(unit: MeasurementUnit): number {
    return unit === MeasurementUnit.PCS ? 1 : DEFAULT_NUTRITION_BASE_AMOUNT;
}

export function getProductControlNumberValue(value: number | string | null): number {
    return getControlNumericValue({ value });
}

export function buildProductData(values: ProductFormValues, nutritionMode: NutritionMode, original?: Product | null): CreateProductRequest {
    const baseAmount = getDefaultProductBaseAmount(values.baseUnit);
    const defaultPortionAmount = getProductControlNumberValue(values.defaultPortionAmount);
    const normalizeFactor = nutritionMode === 'portion' && defaultPortionAmount > 0 ? baseAmount / defaultPortionAmount : 1;
    const nutritionValues = getNormalizedNutritionValues(values, normalizeFactor, original);
    const selectedImage = values.imageUrl;
    const productType = values.productType;

    return {
        name: values.name,
        barcode: values.barcode,
        brand: values.brand,
        productType,
        category: productType,
        description: values.description,
        comment: values.comment,
        imageUrl: selectedImage?.url ?? null,
        imageAssetId: selectedImage?.assetId ?? null,
        ...buildGalleryPatch(values.images),
        baseAmount,
        defaultPortionAmount,
        baseUnit: values.baseUnit,
        ...nutritionValues,
        unknownNutrients: PRODUCT_NUTRIENT_FIELDS.filter(field => values[field] === null),
        visibility: values.visibility,
    };
}

function buildGalleryPatch(images: ProductFormValues['images']): Pick<CreateProductRequest, 'imageAssetIds'> {
    if (images === undefined) {
        return {};
    }

    const imageAssetIds = images.map(photo => photo.assetId).filter(id => id !== null);
    return images.length === 0 || imageAssetIds.length > 0 ? { imageAssetIds } : {};
}

export function buildConvertedNutritionPatch(values: ProductFormValues, factor: number): Partial<ProductFormValues> {
    const patch: Partial<ProductFormValues> = {};
    PRODUCT_NUTRITION_FIELDS.forEach(field => {
        const rawValue = values[field];
        if (rawValue === null || !Number.isFinite(rawValue) || rawValue < 0) {
            return;
        }

        // Keep conversion precision until submit so switching the display basis does not change the saved nutrients.
        patch[field] = scaleNutrientInput(rawValue, factor);
    });

    return patch;
}

export function buildProductFormPatch(product: Product): Partial<ProductFormValues> {
    const normalizedProductType = normalizeProductTypeValue(product.productType ?? product.category ?? null) ?? ProductType.Unknown;
    const targetBaseAmount = getDefaultProductBaseAmount(product.baseUnit);
    const normalizedNutrition = normalizeProductNutritionValues(
        {
            caloriesPerBase: readProductNutrient(product, 'caloriesPerBase'),
            proteinsPerBase: readProductNutrient(product, 'proteinsPerBase'),
            fatsPerBase: readProductNutrient(product, 'fatsPerBase'),
            carbsPerBase: readProductNutrient(product, 'carbsPerBase'),
            fiberPerBase: readProductNutrient(product, 'fiberPerBase'),
            alcoholPerBase: readProductNutrient(product, 'alcoholPerBase'),
        },
        product.baseAmount,
        targetBaseAmount,
    );

    return {
        name: product.name,
        barcode: product.barcode ?? null,
        brand: product.brand ?? null,
        productType: normalizedProductType,
        description: product.description ?? null,
        comment: product.comment ?? null,
        imageUrl: getProductImageSelection(product),
        images: getProductGallery(product),
        baseAmount: targetBaseAmount,
        defaultPortionAmount: product.defaultPortionAmount,
        baseUnit: product.baseUnit,
        caloriesPerBase: normalizedNutrition.caloriesPerBase,
        proteinsPerBase: normalizedNutrition.proteinsPerBase,
        fatsPerBase: normalizedNutrition.fatsPerBase,
        carbsPerBase: normalizedNutrition.carbsPerBase,
        fiberPerBase: normalizedNutrition.fiberPerBase,
        alcoholPerBase: normalizedNutrition.alcoholPerBase,
        visibility: product.visibility,
        usdaFdcId: product.usdaFdcId ?? null,
    };
}

export function buildAiResultPatch(values: ProductFormValues, result: ProductAiRecognitionResult): Partial<ProductFormValues> {
    const targetBaseAmount = getDefaultProductBaseAmount(result.baseUnit);
    const portionAmount = result.baseAmount > 0 ? result.baseAmount : targetBaseAmount;
    const images = mergeProductPhotos(values, result);

    return {
        name: result.name.length > 0 ? result.name : values.name,
        usdaFdcId: null,
        barcode: null,
        description: result.description ?? values.description,
        brand: result.brand ?? values.brand,
        imageUrl: result.image ?? images?.[0] ?? values.imageUrl,
        images,
        baseAmount: targetBaseAmount,
        baseUnit: result.baseUnit,
        caloriesPerBase: roundNullableProductNutrientValue(result.caloriesPerBase),
        proteinsPerBase: roundNullableProductNutrientValue(result.proteinsPerBase),
        fatsPerBase: roundNullableProductNutrientValue(result.fatsPerBase),
        carbsPerBase: roundNullableProductNutrientValue(result.carbsPerBase),
        fiberPerBase: roundNullableProductNutrientValue(result.fiberPerBase),
        alcoholPerBase: roundNullableProductNutrientValue(result.alcoholPerBase),
        defaultPortionAmount: portionAmount,
    };
}

export function buildResetNutritionPatch(): Partial<ProductFormValues> {
    return {
        caloriesPerBase: null,
        proteinsPerBase: null,
        fatsPerBase: null,
        carbsPerBase: null,
        fiberPerBase: null,
        alcoholPerBase: null,
    };
}

export function normalizeProductNutritionValues(
    values: NutritionValues,
    sourceAmount: number | null,
    targetAmount: number,
): NutritionValues {
    if (sourceAmount === null || sourceAmount <= 0) {
        return roundProductNutritionValues(values, 1);
    }
    if (sourceAmount === targetAmount) {
        return { ...values };
    }
    const normalized = { ...values };
    for (const field of PRODUCT_NUTRITION_FIELDS) {
        const value = values[field];
        if (value !== null) {
            normalized[field] = scaleNutrientInput(value, targetAmount / sourceAmount);
        }
    }
    return normalized;
}

export function roundNullableProductNutrientValue(value: number | null): number | null {
    return value === null ? null : roundProductNutrientValue(value);
}

export function roundProductNutrientValue(value: number): number {
    return Math.round(value * PRODUCT_NUTRIENT_ROUNDING_FACTOR) / PRODUCT_NUTRIENT_ROUNDING_FACTOR;
}

function getNormalizedNutritionValues(
    values: ProductFormValues,
    normalizeFactor: number,
    original?: Product | null,
): ProductNutritionValues {
    const normalized: ProductNutritionValues = {
        caloriesPerBase: 0,
        proteinsPerBase: 0,
        fatsPerBase: 0,
        carbsPerBase: 0,
        fiberPerBase: 0,
        alcoholPerBase: 0,
    };
    const saved = original?.baseUnit === values.baseUnit ? buildProductFormPatch(original) : null;
    for (const field of PRODUCT_NUTRITION_FIELDS) {
        const amount = values[field];
        if (amount === null) {
            continue;
        }
        const value = amount * normalizeFactor;
        const previous = saved?.[field];
        // Repeated basis switches add floating-point noise. Preserve the exact server value on unrelated edits.
        normalized[field] =
            previous !== undefined && previous !== null && sameNutrientAmount(value, previous)
                ? previous
                : roundProductNutrientValue(value);
    }
    return normalized;
}

const NUTRIENT_COMPARISON_ULPS = 32;

export function sameNutrientAmount(value: number, expected: number): boolean {
    return Math.abs(value - expected) <= Number.EPSILON * Math.max(1, Math.abs(expected)) * NUTRIENT_COMPARISON_ULPS;
}

function roundProductNutritionValues(values: NutritionValues, factor: number): NutritionValues {
    return {
        caloriesPerBase: roundOptionalProductNutrientValue(values.caloriesPerBase, factor),
        proteinsPerBase: roundOptionalProductNutrientValue(values.proteinsPerBase, factor),
        fatsPerBase: roundOptionalProductNutrientValue(values.fatsPerBase, factor),
        carbsPerBase: roundOptionalProductNutrientValue(values.carbsPerBase, factor),
        fiberPerBase: roundOptionalProductNutrientValue(values.fiberPerBase, factor),
        alcoholPerBase: roundOptionalProductNutrientValue(values.alcoholPerBase, factor),
    };
}

function roundOptionalProductNutrientValue(value: number | null, factor: number): number | null {
    return value === null ? null : roundProductNutrientValue(value * factor);
}

function getProductImageSelection(product: Product): ImageSelection {
    return imageSelection(product.imageUrl ?? null, product.imageAssetId ?? null);
}

function getProductGallery(product: Product): ImageSelection[] | undefined {
    return product.images?.some(image => image.imageAssetId !== null) === true
        ? product.images.map(image => imageSelection(image.imageUrl, image.imageAssetId))
        : undefined;
}

function mergeProductPhotos(values: ProductFormValues, result: ProductAiRecognitionResult): ImageSelection[] | undefined {
    const recognizedPhotos = result.images;
    if (recognizedPhotos === undefined || recognizedPhotos.length === 0) {
        return values.images;
    }
    const existing = getExistingPhotos(values);
    const combined = [...(result.image !== null ? [result.image] : []), ...existing, ...recognizedPhotos];
    return combined
        .filter((photo, index) => combined.findIndex(other => (other.assetId ?? other.url) === (photo.assetId ?? photo.url)) === index)
        .slice(0, PRODUCT_MAX_PHOTOS);
}

function getExistingPhotos(values: ProductFormValues): ImageSelection[] {
    const cover = values.imageUrl;
    return values.images ?? (cover !== null && (cover.assetId !== null || (cover.url?.length ?? 0) > 0) ? [cover] : []);
}
