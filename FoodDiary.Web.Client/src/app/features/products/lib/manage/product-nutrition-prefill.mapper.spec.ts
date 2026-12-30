import { describe, expect, it } from 'vitest';

import { KJ_TO_KCAL_FACTOR } from '../../../../shared/lib/nutrition.constants';
import { USDA_NUTRIENT_IDS } from '../../../../shared/lib/usda-nutrient.constants';
import { imageSelection } from '../../../../shared/models/image-upload.data';
import { MeasurementUnit, type ProductSearchSuggestion, ProductType, ProductVisibility } from '../../../../shared/models/product.data';
import { usdaFoodId } from '../../../../shared/models/semantics/usda-food-id';
import type { UsdaFoodDetail } from '../../../../shared/models/usda.data';
import type { ProductFormValues } from '../../components/manage/product-manage-lib/product-manage-form.types';
import type { OpenFoodFactsProduct } from '../../models/open-food-facts.data';
import {
    buildOpenFoodFactsLookupPatch,
    buildResetNutritionPatch,
    buildSourceProductPrefillPatch,
    buildUsdaFoodDetailPrefillPatch,
} from './product-nutrition-prefill.mapper';

const USDA_FOOD_KEY = 123;

const DEFAULT_BASE_AMOUNT = 100;
const EMPTY_FORM_VALUES: ProductFormValues = {
    name: '',
    barcode: null,
    brand: null,
    productType: ProductType.Unknown,
    description: null,
    comment: null,
    imageUrl: null,
    baseAmount: DEFAULT_BASE_AMOUNT,
    defaultPortionAmount: DEFAULT_BASE_AMOUNT,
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

const OFF_PRODUCT: OpenFoodFactsProduct = {
    barcode: '4600000000000',
    name: 'Open Food Facts product',
    brand: 'OFF brand',
    category: 'Category',
    imageUrl: 'https://example.test/off-product.jpg',
    caloriesPer100G: 310.49,
    proteinsPer100G: 9.94,
    fatsPer100G: 7.15,
    carbsPer100G: 42.24,
    fiberPer100G: 3.04,
};

describe('Open Food Facts nutrition prefill mapper', () => {
    it.each([MeasurementUnit.PCS, MeasurementUnit.ML])('keeps barcode metadata without assigning per-100-g nutrients to %s', baseUnit => {
        expect(buildOpenFoodFactsLookupPatch({ ...EMPTY_FORM_VALUES, baseUnit }, OFF_PRODUCT)).toEqual({
            name: OFF_PRODUCT.name,
            brand: OFF_PRODUCT.brand,
            imageUrl: imageSelection(OFF_PRODUCT.imageUrl, null),
        });
    });

    it('keeps an explicitly cleared gallery empty on lookup', () => {
        const patch = buildOpenFoodFactsLookupPatch({ ...EMPTY_FORM_VALUES, images: [] }, OFF_PRODUCT);
        expect(patch).not.toHaveProperty('imageUrl');
    });

    it('should build Open Food Facts lookup patch for empty add form', () => {
        expect(buildOpenFoodFactsLookupPatch(EMPTY_FORM_VALUES, OFF_PRODUCT)).toEqual({
            name: OFF_PRODUCT.name,
            brand: OFF_PRODUCT.brand,
            imageUrl: imageSelection(OFF_PRODUCT.imageUrl, null),
            caloriesPerBase: 310.49,
            proteinsPerBase: 9.94,
            fatsPerBase: 7.15,
            carbsPerBase: 42.24,
            fiberPerBase: 3.04,
        });
    });

    it('should not overwrite user-entered values during barcode lookup', () => {
        const values: ProductFormValues = {
            ...EMPTY_FORM_VALUES,
            name: 'Typed name',
            brand: 'Typed brand',
            caloriesPerBase: 100,
            proteinsPerBase: 10,
            fatsPerBase: 5,
            carbsPerBase: 20,
            fiberPerBase: 2,
            imageUrl: imageSelection('https://example.test/user-image.jpg', null),
        };

        expect(buildOpenFoodFactsLookupPatch(values, OFF_PRODUCT)).toEqual({});
    });

    it('leaves the name out of the patch when restored source data only has a barcode and nutrition', () => {
        const source = { barcode: OFF_PRODUCT.barcode, name: '', caloriesPer100G: 0 };

        expect(buildSourceProductPrefillPatch(source)).toEqual({ barcode: OFF_PRODUCT.barcode, caloriesPerBase: 0 });
    });

    it('should build selected source product patch and overwrite nutrition values', () => {
        const suggestion: ProductSearchSuggestion = {
            source: 'openFoodFacts',
            barcode: OFF_PRODUCT.barcode,
            name: OFF_PRODUCT.name,
            brand: OFF_PRODUCT.brand,
            category: OFF_PRODUCT.category,
            imageUrl: OFF_PRODUCT.imageUrl,
            caloriesPer100G: OFF_PRODUCT.caloriesPer100G,
            proteinsPer100G: OFF_PRODUCT.proteinsPer100G,
            fatsPer100G: OFF_PRODUCT.fatsPer100G,
            carbsPer100G: OFF_PRODUCT.carbsPer100G,
            fiberPer100G: OFF_PRODUCT.fiberPer100G,
        };

        expect(buildSourceProductPrefillPatch(suggestion)).toEqual({
            barcode: OFF_PRODUCT.barcode,
            name: OFF_PRODUCT.name,
            brand: OFF_PRODUCT.brand,
            imageUrl: imageSelection(OFF_PRODUCT.imageUrl, null),
            caloriesPerBase: 310.49,
            proteinsPerBase: 9.94,
            fatsPerBase: 7.15,
            carbsPerBase: 42.24,
            fiberPerBase: 3.04,
        });
    });
});

describe('Open Food Facts sparse entries', () => {
    it('fills a known nutrient zero during a sparse barcode lookup and keeps a manually entered zero', () => {
        const form = {
            ...EMPTY_FORM_VALUES,
            name: 'Unsweetened drink',
            caloriesPerBase: 0,
        } satisfies ProductFormValues;
        const lookup: OpenFoodFactsProduct = {
            barcode: OFF_PRODUCT.barcode,
            name: 'Imported drink',
            brand: null,
            imageUrl: '',
            caloriesPer100G: OFF_PRODUCT.caloriesPer100G,
            proteinsPer100G: 0,
            fatsPer100G: null,
        };

        expect(buildOpenFoodFactsLookupPatch(form, lookup)).toEqual({ proteinsPerBase: 0 });
    });

    it('selects a catalog name and recorded fiber without filling unknown source fields', () => {
        const suggestion: ProductSearchSuggestion = {
            source: 'openFoodFacts',
            name: 'Canned lentils',
            caloriesPer100G: null,
            fiberPer100G: 0,
        };

        expect(buildSourceProductPrefillPatch(suggestion)).toEqual({ name: 'Canned lentils', fiberPerBase: 0 });
    });
});

describe('USDA nutrition prefill mapper', () => {
    it('should build USDA detail patch using nutrient ids, name fallback, and kJ conversion', () => {
        const energyKj = 450;
        const detail: UsdaFoodDetail = {
            fdcId: usdaFoodId(USDA_FOOD_KEY),
            description: 'USDA product',
            foodCategory: 'Dairy',
            nutrients: [
                {
                    nutrientId: USDA_NUTRIENT_IDS.energy,
                    name: 'Energy',
                    unit: 'kJ',
                    amountPer100g: energyKj,
                    dailyValue: null,
                    percentDailyValue: null,
                },
                {
                    nutrientId: USDA_NUTRIENT_IDS.protein,
                    name: 'Protein',
                    unit: 'g',
                    amountPer100g: 12.34,
                    dailyValue: null,
                    percentDailyValue: null,
                },
                {
                    nutrientId: 999_001,
                    name: 'Total lipid (fat)',
                    unit: 'g',
                    amountPer100g: 4.56,
                    dailyValue: null,
                    percentDailyValue: null,
                },
                {
                    nutrientId: USDA_NUTRIENT_IDS.carbs,
                    name: 'Carbohydrate, by difference',
                    unit: 'g',
                    amountPer100g: 20.05,
                    dailyValue: null,
                    percentDailyValue: null,
                },
            ],
            portions: [],
            healthScores: null,
        };

        expect(buildUsdaFoodDetailPrefillPatch(detail)).toEqual({
            name: detail.description,
            usdaFdcId: detail.fdcId,
            baseUnit: MeasurementUnit.G,
            baseAmount: DEFAULT_BASE_AMOUNT,
            caloriesPerBase: energyKj * KJ_TO_KCAL_FACTOR,
            proteinsPerBase: 12.34,
            fatsPerBase: 4.56,
            carbsPerBase: 20.05,
        });
    });
});

describe('USDA sparse nutrient fields', () => {
    it('keeps declared alcohol zero and fiber while converting named energy from kJ', () => {
        const energyKj = 418.4;
        const energyKjNutrientId = 1_062;
        const detail = {
            fdcId: usdaFoodId(USDA_FOOD_KEY),
            description: 'Fruit puree',
            foodCategory: null,
            nutrients: [
                {
                    nutrientId: energyKjNutrientId,
                    name: 'Energy',
                    unit: 'kJ',
                    amountPer100g: energyKj,
                    dailyValue: null,
                    percentDailyValue: null,
                },
                {
                    nutrientId: USDA_NUTRIENT_IDS.fiber,
                    name: 'Fiber, total dietary',
                    unit: 'g',
                    amountPer100g: 2.46,
                    dailyValue: null,
                    percentDailyValue: null,
                },
                {
                    nutrientId: USDA_NUTRIENT_IDS.alcohol,
                    name: 'Alcohol, ethyl',
                    unit: 'g',
                    amountPer100g: 0,
                    dailyValue: null,
                    percentDailyValue: null,
                },
            ],
            portions: [],
            healthScores: null,
        } satisfies UsdaFoodDetail;

        expect(buildUsdaFoodDetailPrefillPatch(detail)).toEqual({
            name: detail.description,
            usdaFdcId: detail.fdcId,
            baseUnit: MeasurementUnit.G,
            baseAmount: DEFAULT_BASE_AMOUNT,
            caloriesPerBase: energyKj * KJ_TO_KCAL_FACTOR,
            fiberPerBase: 2.46,
            alcoholPerBase: 0,
        });
    });

    it('leaves the editable macros unchanged when a provider has only micronutrients', () => {
        const detail = {
            fdcId: usdaFoodId(USDA_FOOD_KEY),
            description: 'Sample with mineral data',
            foodCategory: null,
            nutrients: [
                {
                    nutrientId: USDA_NUTRIENT_IDS.iron,
                    name: 'Iron, Fe',
                    unit: 'mg',
                    amountPer100g: 1.24,
                    dailyValue: null,
                    percentDailyValue: null,
                },
            ],
            portions: [],
            healthScores: null,
        } satisfies UsdaFoodDetail;

        expect(buildUsdaFoodDetailPrefillPatch(detail)).toEqual({
            name: detail.description,
            usdaFdcId: detail.fdcId,
            baseUnit: MeasurementUnit.G,
            baseAmount: DEFAULT_BASE_AMOUNT,
        });
    });
});

describe('nutrition reset prefill mapper', () => {
    it('should build reset nutrition patch', () => {
        expect(buildResetNutritionPatch()).toEqual({
            caloriesPerBase: null,
            proteinsPerBase: null,
            fatsPerBase: null,
            carbsPerBase: null,
            fiberPerBase: null,
            alcoholPerBase: null,
        });
    });
});
