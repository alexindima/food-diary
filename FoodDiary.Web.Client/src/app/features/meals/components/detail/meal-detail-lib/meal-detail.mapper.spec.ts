/* eslint-disable @typescript-eslint/no-magic-numbers -- Independent regression examples for portions and calorie basis. */
import { describe, expect, it } from 'vitest';

import { createEmptyRecipeSnapshot, type Meal, MealSourceType } from '../../../../../shared/models/meal.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../../shared/models/product.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { productQuantityFromStored, recipeServingsFromStored } from '../../../../../shared/models/semantics/meal-quantity';
import { buildMealDetailViewModel } from './meal-detail.mapper';

const BASE_AMOUNT = 100;
const TOTAL_CALORIES = 420;
const TOTAL_PROTEINS = 20;
const TOTAL_FATS = 10;
const TOTAL_CARBS = 40;
const TOTAL_FIBER = 7;
const TOTAL_ALCOHOL = 2;
const QUALITY_SCORE = 75;
const EXPECTED_PERCENT_TOTAL = 100;
const EXPECTED_ITEM_PREVIEW_COUNT = 4;
const AI_ITEM_AMOUNT = 200;
const UNKNOWN_UNIT_AI_ITEM_AMOUNT = 1;

const translate = (key: string): string => `translated:${key}`;

function createProduct(name: string, baseUnit: MeasurementUnit = MeasurementUnit.G): Product {
    return {
        id: entityId<'product'>(`product-${name}`),
        name,
        baseUnit,
        baseAmount: BASE_AMOUNT,
        defaultPortionAmount: BASE_AMOUNT,
        caloriesPerBase: 0,
        proteinsPerBase: 0,
        fatsPerBase: 0,
        carbsPerBase: 0,
        fiberPerBase: 0,
        alcoholPerBase: 0,
        usageCount: 0,
        visibility: ProductVisibility.Private,
        createdAt: new Date('2026-05-14T00:00:00Z'),
        isOwnedByCurrentUser: true,
        qualityScore: 0,
        qualityGrade: 'green',
    };
}

function createMeal(overrides: Partial<Meal> = {}): Meal {
    return {
        id: entityId<'meal'>('meal-1'),
        date: utcInstant('2026-05-14T08:00:00Z'),
        mealType: 'breakfast',
        comment: null,
        imageUrl: null,
        imageAssetId: null,
        totalCalories: TOTAL_CALORIES,
        totalProteins: TOTAL_PROTEINS,
        totalFats: TOTAL_FATS,
        totalCarbs: TOTAL_CARBS,
        totalFiber: TOTAL_FIBER,
        totalAlcohol: TOTAL_ALCOHOL,
        isNutritionAutoCalculated: true,
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
        qualityScore: QUALITY_SCORE,
        qualityGrade: 'green',
        items: [],
        aiSessions: [],
        ...overrides,
    };
}

function createMealWithItemPreview(): Meal {
    return createMeal({
        items: [
            {
                id: entityId<'meal-item'>('item-product'),
                mealId: entityId<'meal'>('meal-1'),
                amount: productQuantityFromStored(BASE_AMOUNT),
                sourceType: MealSourceType.Product,
                product: createProduct('Oatmeal'),
                recipe: null,
            },
            {
                id: entityId<'meal-item'>('item-unknown'),
                mealId: entityId<'meal'>('meal-1'),
                amount: productQuantityFromStored(BASE_AMOUNT),
                sourceType: MealSourceType.Product,
                product: null,
                recipe: null,
            },
        ],
        aiSessions: [
            {
                id: 'session-1',
                mealId: 'meal-1',
                recognizedAtUtc: '2026-05-14T08:05:00Z',
                items: [
                    {
                        id: 'ai-1',
                        sessionId: 'session-1',
                        nameEn: 'Coffee',
                        nameLocal: 'Local coffee',
                        amount: AI_ITEM_AMOUNT,
                        unit: 'ml',
                        calories: 0,
                        proteins: 0,
                        fats: 0,
                        carbs: 0,
                        fiber: 0,
                        alcohol: 0,
                    },
                    {
                        id: 'ai-2',
                        sessionId: 'session-1',
                        nameEn: '',
                        nameLocal: '   ',
                        amount: UNKNOWN_UNIT_AI_ITEM_AMOUNT,
                        unit: 'bowl',
                        calories: 0,
                        proteins: 0,
                        fats: 0,
                        carbs: 0,
                        fiber: 0,
                        alcohol: 0,
                    },
                ],
            },
        ],
    });
}

describe('buildMealDetailViewModel nutrition state', () => {
    it('maps nutrition, quality, meal type and form values', () => {
        const viewModel = buildMealDetailViewModel(createMeal(), translate);

        expect(viewModel.calories).toBe(TOTAL_CALORIES);
        expect(viewModel.proteins).toBe(TOTAL_PROTEINS);
        expect(viewModel.fats).toBe(TOTAL_FATS);
        expect(viewModel.carbs).toBe(TOTAL_CARBS);
        expect(viewModel.fiber).toBe(TOTAL_FIBER);
        expect(viewModel.alcohol).toBe(TOTAL_ALCOHOL);
        expect(viewModel.mealTypeLabel).toBe('translated:MEAL_TYPES.BREAKFAST');
        expect(viewModel.nutritionModel.calories).toBe(TOTAL_CALORIES);
    });

    it('normalizes mixed-case meal type labels', () => {
        const viewModel = buildMealDetailViewModel(createMeal({ mealType: 'Dinner' }), translate);

        expect(viewModel.mealTypeLabel).toBe('translated:MEAL_TYPES.DINNER');
    });

    it('builds macro blocks and macro bar state from core macros', () => {
        const viewModel = buildMealDetailViewModel(createMeal(), translate);

        expect(viewModel.macroBlocks.map(block => block.value)).toEqual([
            TOTAL_PROTEINS,
            TOTAL_FATS,
            TOTAL_CARBS,
            TOTAL_FIBER,
            TOTAL_ALCOHOL,
        ]);
        expect(viewModel.macroBarState.isEmpty).toBe(false);
        expect(viewModel.macroBarState.segments.map(segment => segment.key)).toEqual(['proteins', 'fats', 'carbs']);
        expect(viewModel.macroBarState.segments.reduce((sum, segment) => sum + segment.percent, 0)).toBeCloseTo(EXPECTED_PERCENT_TOTAL);
    });

    it('uses empty macro state when proteins, fats and carbs are zero', () => {
        const viewModel = buildMealDetailViewModel(
            createMeal({
                totalProteins: 0,
                totalFats: 0,
                totalCarbs: 0,
            }),
            translate,
        );

        expect(viewModel.macroBarState.isEmpty).toBe(true);
        expect(viewModel.macroBarState.segments.every(segment => segment.percent === 0)).toBe(true);
    });
});

describe('buildMealDetailViewModel item preview state', () => {
    it.each([
        [1, 'ONE'],
        [2, 'FEW'],
        [5, 'MANY'],
        [1.5, 'OTHER'],
        [21, 'ONE'],
    ])('uses the Russian portion form for %s servings', (amount, category) => {
        const meal = createMeal({
            items: [
                {
                    id: entityId<'meal-item'>('recipe-item'),
                    mealId: entityId<'meal'>('meal-1'),
                    sourceType: MealSourceType.Recipe,
                    product: null,
                    recipe: null,
                    amount: recipeServingsFromStored(Number(amount)),
                },
            ],
        });
        const view = buildMealDetailViewModel(meal, translate, undefined, 'ru');
        expect(view.itemPreview[0]?.unitKey).toBe(`MEAL_DETAIL.SERVINGS_${category}`);
    });
    it('keeps rejected estimates in recognition history only, even when accepted items have zero calories', () => {
        const item = {
            sessionId: 'session',
            amount: 100,
            unit: 'ml',
            calories: 0,
            proteins: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
        };
        const items = [
            { ...item, id: 'soup', nameEn: 'Soup', calories: 333, resolution: 'Rejected' },
            { ...item, id: 'water', nameEn: 'Water', resolution: 'Accepted' },
        ];
        const meal = createMeal({
            totalCalories: 0,
            aiSessions: [{ id: 'session', mealId: 'meal-1', recognizedAtUtc: '2026-05-14T08:05:00Z', items }],
        });

        expect(buildMealDetailViewModel(meal, translate).itemPreview.map(entry => entry.name)).toEqual(['Water']);
        expect(items).toHaveLength(2);
    });

    it('combines manual and AI item previews with translated fallback names and known units', () => {
        const viewModel = buildMealDetailViewModel(createMealWithItemPreview(), translate);

        expect(viewModel.itemPreview).toHaveLength(EXPECTED_ITEM_PREVIEW_COUNT);
        expect(viewModel.itemPreview).toEqual([
            { name: 'Oatmeal', amount: BASE_AMOUNT, unitKey: 'GENERAL.UNITS.G', unitText: null },
            {
                name: 'translated:MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM',
                amount: BASE_AMOUNT,
                unitKey: 'MEAL_DETAIL.SERVINGS_OTHER',
                unitText: null,
            },
            { name: 'Local coffee', amount: AI_ITEM_AMOUNT, unitKey: 'GENERAL.UNITS.ML', unitText: null },
            {
                name: 'translated:MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM',
                amount: UNKNOWN_UNIT_AI_ITEM_AMOUNT,
                unitKey: null,
                unitText: 'bowl',
            },
        ]);
    });

    it('builds fallback satiety metadata when levels are absent', () => {
        const viewModel = buildMealDetailViewModel(createMeal(), translate);

        expect(viewModel.preMealSatietyMeta.title).toBe('translated:HUNGER_SCALE.LEVEL_0.TITLE');
        expect(viewModel.preMealSatietyMeta.description).toBe('translated:HUNGER_SCALE.LEVEL_0.DESCRIPTION');
        expect(viewModel.postMealSatietyMeta.title).toBe('translated:HUNGER_SCALE.LEVEL_0.TITLE');
    });
});

describe('buildMealDetailViewModel historical fields', () => {
    it('keeps the recipe snapshot name and fractional servings when recognition history is absent', () => {
        const meal = createMeal({
            mealType: null,
            aiSessions: undefined,
            items: [
                {
                    id: entityId<'meal-item'>('saved-recipe-item'),
                    mealId: entityId<'meal'>('meal-1'),
                    sourceType: MealSourceType.Recipe,
                    product: null,
                    recipe: { ...createEmptyRecipeSnapshot(), id: entityId<'recipe'>('saved-recipe'), name: 'Tomato soup' },
                    amount: recipeServingsFromStored(1.5),
                },
            ],
        });

        const view = buildMealDetailViewModel(meal, translate);

        expect(view.mealTypeLabel).toBeNull();
        expect(view.itemPreview).toEqual([{ name: 'Tomato soup', amount: 1.5, unitKey: 'MEAL_DETAIL.SERVINGS_OTHER', unitText: null }]);
    });

    it('uses the recognized English label when a historical AI item has no localized name', () => {
        const meal = createMeal({
            aiSessions: [
                {
                    id: 'session-1',
                    mealId: 'meal-1',
                    recognizedAtUtc: '2026-05-14T08:05:00Z',
                    items: [
                        {
                            id: 'ai-1',
                            sessionId: 'session-1',
                            nameEn: '  Baked apple  ',
                            amount: 125,
                            unit: 'g',
                            calories: 65,
                            proteins: 0.3,
                            fats: 0.2,
                            carbs: 17,
                            fiber: 3,
                            alcohol: 0,
                        },
                    ],
                },
            ],
        });

        const view = buildMealDetailViewModel(meal, translate);

        expect(view.itemPreview).toEqual([{ name: 'Baked apple', amount: 125, unitKey: 'GENERAL.UNITS.G', unitText: null }]);
    });
});

describe('buildMealDetailViewModel satiety text', () => {
    it.each([
        { level: 1, emoji: '😌' },
        { level: 5, emoji: '😫' },
    ])('shows the correct hunger intensity for level $level without reversing satiety', ({ level, emoji }) => {
        const view = buildMealDetailViewModel(createMeal({ preMealSatietyLevel: level, postMealSatietyLevel: 4 }), translate);

        expect(view.preMealSatietyMeta).toMatchObject({ emoji, title: `translated:HUNGER_BEFORE_SCALE.LEVEL_${level}.TITLE` });
        expect(view.postMealSatietyMeta).toMatchObject({ emoji: '😋', title: 'translated:SATIETY_AFTER_SCALE.LEVEL_4.TITLE' });
    });

    it.each([
        {
            title: 'shows the separate recorded levels for hunger before and satiety after the meal',
            preMealSatietyLevel: 2,
            postMealSatietyLevel: 4,
            hungerKey: 'HUNGER_BEFORE_SCALE.LEVEL_2',
        },
        {
            title: 'normalizes a historical ten-point level and keeps the missing hunger label',
            preMealSatietyLevel: 0,
            postMealSatietyLevel: 8,
            hungerKey: 'HUNGER_SCALE.LEVEL_0',
        },
    ])('$title', ({ preMealSatietyLevel, postMealSatietyLevel, hungerKey }) => {
        const view = buildMealDetailViewModel(createMeal({ preMealSatietyLevel, postMealSatietyLevel }), translate);

        expect(view.preMealSatietyMeta).toMatchObject({
            title: `translated:${hungerKey}.TITLE`,
            description: `translated:${hungerKey}.DESCRIPTION`,
        });
        expect(view.postMealSatietyMeta).toMatchObject({
            title: 'translated:SATIETY_AFTER_SCALE.LEVEL_4.TITLE',
            description: 'translated:SATIETY_AFTER_SCALE.LEVEL_4.DESCRIPTION',
        });
    });
});
