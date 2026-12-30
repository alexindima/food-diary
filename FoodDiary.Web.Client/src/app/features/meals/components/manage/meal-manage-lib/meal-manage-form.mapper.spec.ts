import { describe, expect, it, vi } from 'vitest';

import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import {
    createEmptyProductSnapshot,
    createEmptyRecipeSnapshot,
    type Meal,
    type MealAiSessionManageDto,
    MealSourceType,
} from '../../../../../shared/models/meal.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId, optionalEntityId } from '../../../../../shared/models/semantics/entity-id';
import { productQuantityFromStored, recipeServingsFromStored } from '../../../../../shared/models/semantics/meal-quantity';
import { servingMassFromObservation } from '../../../lib/recipe-serving/recipe-display-amount';
import type { MealFormValues, MealItemFormValues, NutritionTotals } from './meal-manage.types';
import {
    buildMealDateTime,
    buildMealManageDto,
    buildMealManageFormPatchValue,
    createMealItemValue,
    createMealManageFormValue,
    findReusableEmptyMealItemIndex,
    getMealItemInitialAmount,
    hasSelectedMealItems,
} from './meal-manage-form.mapper';

const PRODUCT_AMOUNT = 150;
const RECIPE_AMOUNT_GRAMS = 200;
const RECIPE_AMOUNT_SERVINGS = 2;
const FIXED_DATE = new Date('2026-04-05T09:07:00');
const SUBMIT_DATE = new Date('2026-04-05T10:30:00');
const MANUAL_TOTALS: NutritionTotals = {
    calories: 500,
    proteins: 40,
    fats: 20,
    carbs: 60,
    fiber: 8,
    alcohol: 1,
};
const AI_SESSIONS: MealAiSessionManageDto[] = [
    {
        notes: 'recognized',
        items: [],
    },
];

const product = {
    ...createEmptyProductSnapshot(),
    id: entityId<'product'>('product-1'),
    measurementRevision: 7,
};
const recipe = {
    ...createEmptyRecipeSnapshot(),
    id: entityId<'recipe'>('recipe-1'),
    servingRevision: 'selected-revision',
};
const image: ImageSelection = imageSelection('https://example.test/meal.jpg', 'asset-1');

describe('meal manage form creation', () => {
    it('should create signal form value with fixed date, time and one item', () => {
        const value = createMealManageFormValue(FIXED_DATE);

        expect(value.date).toBe('2026-04-05');
        expect(value.time).toBe('09:07');
        expect(value.items).toEqual([createMealItemValue()]);
        expect(value.isNutritionAutoCalculated).toBe(true);
    });

    it('should combine local date and time and use an explicit fallback for invalid input', () => {
        expect(buildMealDateTime('2026-04-05', '10:30', FIXED_DATE)).toEqual(SUBMIT_DATE);
        expect(buildMealDateTime('invalid', 'value', FIXED_DATE)).toBe(FIXED_DATE);
    });

    it('should find reusable empty items and detect product, recipe or AI selections', () => {
        const emptyItem = createMealItemValue();
        const productItem = createProductItem();

        expect(findReusableEmptyMealItemIndex([productItem, emptyItem])).toBe(1);
        expect(findReusableEmptyMealItemIndex([productItem])).toBe(-1);
        expect(hasSelectedMealItems([emptyItem], [])).toBe(false);
        expect(hasSelectedMealItems([productItem], [])).toBe(true);
        expect(hasSelectedMealItems([emptyItem], AI_SESSIONS)).toBe(false);
        const item = { nameEn: 'Pear', unit: 'g', amount: 100, calories: 50, proteins: 1, fats: 0, carbs: 11, fiber: 1, alcohol: 0 };
        expect(hasSelectedMealItems([emptyItem], [{ items: [item] }])).toBe(true);
        expect(hasSelectedMealItems([emptyItem], [{ items: [{ ...item, resolution: 'Rejected' }] }])).toBe(false);
    });
});

describe('meal manage DTO mapping', () => {
    it('should clear empty metadata explicitly on edit and omit it on create', () => {
        const form = { ...createBaseFormValue(), mealType: null, comment: null, imageUrl: null, items: [createProductItem()] };

        const update = buildMealManageDto(form, { ...createDtoCallbacks(), mode: 'update' });
        expect(update).toMatchObject({ mealType: null, comment: null, imageUrl: null, imageAssetId: null });

        const create = buildMealManageDto(form, createDtoCallbacks());
        expect(create.mealType).toBeUndefined();
        expect(create.comment).toBeUndefined();
        expect(create.imageUrl).toBeUndefined();
        expect(create.imageAssetId).toBeUndefined();
    });

    it('should clear the previous asset when editing a meal to use a remote photo', () => {
        const form = { ...createBaseFormValue(), imageUrl: imageSelection(image.url, null), items: [createProductItem()] };

        const update = buildMealManageDto(form, { ...createDtoCallbacks(), mode: 'update' });

        expect(update).toMatchObject({ mealType: form.mealType, comment: form.comment, imageUrl: image.url, imageAssetId: null });
    });

    it('should build auto nutrition DTO with product item, image and ai sessions', () => {
        const formValue = {
            ...createBaseFormValue(),
            imageUrl: image,
            items: [createProductItem()],
        };

        expect(buildMealManageDto(formValue, createDtoCallbacks())).toEqual({
            date: SUBMIT_DATE,
            mealType: 'Breakfast',
            comment: 'Comment',
            imageUrl: image.url,
            imageAssetId: image.assetId,
            items: [
                {
                    productId: product.id,
                    recipeId: null,
                    expectedProductRevision: 7,
                    expectedProductUnit: 'G',
                    amount: PRODUCT_AMOUNT,
                    origin: 'Manual',
                },
            ],
            aiSessions: AI_SESSIONS,
            isNutritionAutoCalculated: true,
            manualCalories: undefined,
            manualProteins: undefined,
            manualFats: undefined,
            manualCarbs: undefined,
            manualFiber: undefined,
            manualAlcohol: undefined,
            preMealSatietyLevel: 4,
            postMealSatietyLevel: 3,
        });
    });

    it('should build manual nutrition DTO and convert recipe grams to servings', () => {
        const recipeMass = servingMassFromObservation(RECIPE_AMOUNT_GRAMS / RECIPE_AMOUNT_SERVINGS);
        const formValue = {
            ...createBaseFormValue(),
            isNutritionAutoCalculated: false,
            items: [
                {
                    sourceType: MealSourceType.Recipe,
                    product: null,
                    recipe,
                    amount: RECIPE_AMOUNT_GRAMS,
                    recipeMass,
                },
            ],
        };

        const dto = buildMealManageDto(formValue, createDtoCallbacks());

        expect(dto.items).toEqual([
            {
                recipeId: recipe.id,
                expectedRecipeRevision: 'selected-revision',
                productId: null,
                amount: RECIPE_AMOUNT_SERVINGS,
                origin: 'Manual',
            },
        ]);
        expect(dto.manualCalories).toBe(MANUAL_TOTALS.calories);
        expect(dto.manualAlcohol).toBe(MANUAL_TOTALS.alcohol);
    });
});

describe('meal manage edit mapping', () => {
    it('should build form patch and prefer manual nutrition over totals', () => {
        const meal: Meal = {
            id: entityId<'meal'>('meal-1'),
            date: utcInstant('2026-04-05T09:07:00'),
            mealType: 'breakfast',
            comment: 'Comment',
            imageUrl: image.url,
            imageAssetId: optionalEntityId<'image-asset'>(image.assetId),
            totalCalories: 600,
            totalProteins: 50,
            totalFats: 25,
            totalCarbs: 70,
            totalFiber: 10,
            totalAlcohol: 2,
            isNutritionAutoCalculated: false,
            manualCalories: null,
            manualProteins: 42,
            manualFats: null,
            manualCarbs: null,
            manualFiber: null,
            manualAlcohol: 0,
            preMealSatietyLevel: 3,
            postMealSatietyLevel: 7,
            items: [],
        };

        expect(
            buildMealManageFormPatchValue({ ...meal, totalCalories: 0, unknownNutrients: ['caloriesPerBase', 'fiberPerBase'] }),
        ).toMatchObject({
            manualCalories: null,
            manualFiber: null,
            manualProteins: 42,
            manualAlcohol: 0,
        });
        expect(buildMealManageFormPatchValue(meal)).toEqual({
            date: '2026-04-05',
            time: '09:07',
            mealType: 'BREAKFAST',
            comment: meal.comment,
            imageUrl: image,
            isNutritionAutoCalculated: false,
            manualCalories: meal.totalCalories,
            manualProteins: meal.manualProteins,
            manualFats: meal.totalFats,
            manualCarbs: meal.totalCarbs,
            manualFiber: meal.totalFiber,
            manualAlcohol: meal.manualAlcohol,
            preMealSatietyLevel: meal.preMealSatietyLevel,
            postMealSatietyLevel: 4,
        });
    });
});

describe('meal manage portion mapping', () => {
    it('should convert initial amount only for recipe items', () => {
        const recipeDisplayValueFromStoredServings = vi.fn().mockReturnValue(RECIPE_AMOUNT_GRAMS);

        expect(
            getMealItemInitialAmount(
                {
                    id: entityId<'meal-item'>('item-1'),
                    mealId: entityId<'meal'>('meal-1'),
                    amount: recipeServingsFromStored(RECIPE_AMOUNT_SERVINGS),
                    sourceType: MealSourceType.Recipe,
                    recipe,
                    product: null,
                },
                recipeDisplayValueFromStoredServings,
            ),
        ).toBe(RECIPE_AMOUNT_GRAMS);
        expect(recipeDisplayValueFromStoredServings).toHaveBeenCalled();
        expect(
            getMealItemInitialAmount(
                {
                    id: entityId<'meal-item'>('item-2'),
                    mealId: entityId<'meal'>('meal-1'),
                    amount: productQuantityFromStored(PRODUCT_AMOUNT),
                    sourceType: MealSourceType.Product,
                    product,
                    recipe: null,
                },
                recipeDisplayValueFromStoredServings,
            ),
        ).toBe(PRODUCT_AMOUNT);
    });
});

function createBaseFormValue(): MealFormValues {
    return {
        date: '2026-04-05',
        time: '10:30',
        mealType: 'Breakfast',
        items: [],
        comment: 'Comment',
        imageUrl: null,
        isNutritionAutoCalculated: true,
        manualCalories: null,
        manualProteins: null,
        manualFats: null,
        manualCarbs: null,
        manualFiber: null,
        manualAlcohol: null,
        preMealSatietyLevel: 4,
        postMealSatietyLevel: 6,
    };
}

function createProductItem(): MealItemFormValues {
    return createMealItemValue(product, null, PRODUCT_AMOUNT);
}

function createDtoCallbacks(): Parameters<typeof buildMealManageDto>[1] {
    return {
        aiSessions: AI_SESSIONS,
        mode: 'create',
        buildDateTime: () => SUBMIT_DATE,
        manualTotals: MANUAL_TOTALS,
    };
}
