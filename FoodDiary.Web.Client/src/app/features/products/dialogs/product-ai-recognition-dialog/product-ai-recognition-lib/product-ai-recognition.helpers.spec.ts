import { HttpStatusCode } from '@angular/common/http';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../../../shared/lib/nutrition.constants';
import type { FoodNutritionResponse, FoodVisionItem } from '../../../../../shared/models/ai.data';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import {
    buildProductAiRecognitionModelFromNutrition,
    buildProductAiRecognitionResult,
    createProductAiRecognitionFormModel,
    getRecognizedAmount,
    isProductAiRecognitionModelValid,
    mapAiNutritionErrorKey,
    mapAiRecognitionErrorKey,
    normalizeItemsForNutrition,
    resolveAiMeasurementUnit,
} from './product-ai-recognition.helpers';

const HALF_LITER_ML = 500;
const RECOGNIZED_GRAMS = 120;
const RECOGNIZED_MILLILITERS = 200;

const ITEMS: FoodVisionItem[] = [
    {
        nameEn: 'apple',
        nameLocal: 'apple local',
        amount: RECOGNIZED_GRAMS,
        unit: 'g',
        confidence: 0.9,
    },
    {
        nameEn: 'milk',
        amount: RECOGNIZED_MILLILITERS,
        unit: 'ml',
        confidence: 0.8,
    },
];

const NUTRITION: FoodNutritionResponse = {
    calories: 150,
    protein: 4,
    fat: 2,
    carbs: 25,
    fiber: 3,
    alcohol: 0,
    items: [],
};

describe('product AI recognition helpers', () => {
    it('should resolve common AI units', () => {
        expect(resolveAiMeasurementUnit('grams')).toBe(MeasurementUnit.G);
        expect(resolveAiMeasurementUnit('liter')).toBe(MeasurementUnit.ML);
        expect(resolveAiMeasurementUnit('piece')).toBe(MeasurementUnit.PCS);
        expect(resolveAiMeasurementUnit('unknown')).toBe(MeasurementUnit.G);
    });

    it('should normalize items for nutrition request', () => {
        const normalized = normalizeItemsForNutrition([
            ...ITEMS,
            {
                nameEn: 'egg',
                amount: 0,
                unit: 'piece',
                confidence: 0.7,
            },
        ]);

        expect(requiredItem(normalized, 0).unit).toBe('g');
        expect(requiredItem(normalized, 1).unit).toBe('ml');
        expect(requiredItem(normalized, 2).unit).toBe('pcs');
        expect(requiredItem(normalized, 2).amount).toBe(1);
    });

    it('should calculate recognized amount for compatible units', () => {
        expect(getRecognizedAmount(ITEMS, MeasurementUnit.G)).toBe(RECOGNIZED_GRAMS);
        expect(getRecognizedAmount(ITEMS, MeasurementUnit.ML)).toBe(RECOGNIZED_MILLILITERS);
        expect(getRecognizedAmount([], MeasurementUnit.PCS)).toBe(1);
    });

    it('should apply nutrition response to result form', () => {
        const model = buildProductAiRecognitionModelFromNutrition(ITEMS, NUTRITION);

        expect(model.name).toBe('Apple local');
        expect(model.portionAmount).toBe(RECOGNIZED_GRAMS);
        expect(model.baseUnit).toBe(MeasurementUnit.G);
        expect(model.caloriesPerBase).toBe(NUTRITION.calories);
    });

    it('preserves reviewed quantities and zero calories alongside a trimmed product name and copied image', () => {
        const model = {
            ...createProductAiRecognitionFormModel(),
            name: '  Still water  ',
            portionAmount: HALF_LITER_ML,
            baseUnit: MeasurementUnit.ML,
            caloriesPerBase: 0,
            fiberPerBase: null,
        };
        const image = imageSelection('https://example.test/image.jpg', 'asset-1');

        const result = buildProductAiRecognitionResult({
            model,
            selection: image,
            description: 'fresh',
        });

        expect(result.name).toBe('Still water');
        expect(result).not.toHaveProperty('brand');
        expect(result.description).toBe('fresh');
        expect(result.image).toEqual(image);
        expect(result.image).not.toBe(image);
        expect(result.baseAmount).toBe(HALF_LITER_ML);
        expect(result.baseUnit).toBe(MeasurementUnit.ML);
        expect(result.caloriesPerBase).toBe(0);
        expect(result.fiberPerBase).toBeNull();
    });

    it('should map API errors to translation keys', () => {
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.Forbidden })).toBe('PRODUCT_AI_DIALOG.ERROR_PREMIUM');
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.TooManyRequests })).toBe('PRODUCT_AI_DIALOG.ERROR_QUOTA');
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.InternalServerError })).toBe('PRODUCT_AI_DIALOG.ERROR_GENERIC');
        expect(mapAiNutritionErrorKey({ status: HttpStatusCode.TooManyRequests })).toBe('PRODUCT_AI_DIALOG.ERROR_QUOTA');
        expect(mapAiNutritionErrorKey({ status: HttpStatusCode.InternalServerError })).toBe('PRODUCT_AI_DIALOG.NUTRITION_ERROR');
    });
});

describe('product recognition consent failures', () => {
    it('distinguishes a queued label consent failure from ordinary paid-access403', () => {
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.Forbidden, error: { code: 'Ai.ConsentRequired', terminal: true } })).toBe(
            'AI_RECOGNITION.ERROR_CONSENT',
        );
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.Forbidden, error: { error: 'Ai.ConsentRequired' } })).toBe(
            'AI_RECOGNITION.ERROR_CONSENT',
        );
        expect(mapAiRecognitionErrorKey({ status: HttpStatusCode.Forbidden, error: { error: 'Other.Forbidden' } })).toBe(
            'PRODUCT_AI_DIALOG.ERROR_PREMIUM',
        );
    });
});

describe('product recognition quantities and review validation', () => {
    it('converts liters to milliliters consistently for provider input and reviewed quantity', () => {
        const items = [{ ...requiredItem(ITEMS, 1), amount: 0.5, unit: 'liter' }];
        expect(requiredItem(normalizeItemsForNutrition(items), 0)).toEqual(expect.objectContaining({ amount: HALF_LITER_ML, unit: 'ml' }));
        expect(getRecognizedAmount(items, MeasurementUnit.ML)).toBe(HALF_LITER_ML);
        expect(buildProductAiRecognitionModelFromNutrition(items, NUTRITION).portionAmount).toBe(HALF_LITER_ML);
    });

    it('permits genuine zero nutrients but rejects missing values rather than replacing them with zero', () => {
        const model = { ...createProductAiRecognitionFormModel(), name: 'Water' };
        expect(isProductAiRecognitionModelValid(model)).toBe(true);
        const missing = buildProductAiRecognitionModelFromNutrition(ITEMS, {
            ...NUTRITION,
            calories: null,
        } as unknown as FoodNutritionResponse);
        expect(missing.caloriesPerBase).toBeNull();
        expect(isProductAiRecognitionModelValid(missing)).toBe(false);
    });

    it.each([0, -1, NaN, Infinity])('rejects invalid quantity %s', portionAmount => {
        expect(isProductAiRecognitionModelValid({ ...createProductAiRecognitionFormModel(), name: 'Water', portionAmount })).toBe(false);
    });
});

it('keeps returned nutrition editable when recognition has no named items', () => {
    const model = buildProductAiRecognitionModelFromNutrition([], NUTRITION);

    expect(model).toMatchObject({
        name: '',
        baseUnit: MeasurementUnit.G,
        portionAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        caloriesPerBase: NUTRITION.calories,
        proteinsPerBase: NUTRITION.protein,
    });
    expect(isProductAiRecognitionModelValid(model)).toBe(false);
    expect(isProductAiRecognitionModelValid({ ...model, name: 'Apple' })).toBe(true);
});
