import { describe, expect, it, vi } from 'vitest';

import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import type { RecipeNutritionSummary } from '../../../lib/recipe-manage.facade';
import type { RecipeFormValues } from './recipe-manage.types';
import { createRecipeFormValue } from './recipe-manage-form.mapper';
import { RecipeNutritionFormManager, type RecipeNutritionFormOperations } from './recipe-nutrition-form.manager';

const SUMMARY: RecipeNutritionSummary = {
    calories: 300,
    proteins: 20,
    fats: 10,
    carbs: 30,
    fiber: 5,
    alcohol: 1,
};
const SERVINGS_COUNT = 2;
const MANUAL_CALORIES = 100;
const PORTION_CALORIES = 50;
const MANUAL_PROTEINS = 10;
const PORTION_PROTEINS = 5;
const MANUAL_FATS = 4;
const MANUAL_CARBS = 20;
const MANUAL_FIBER = 2;
const MANUAL_ALCOHOL = 0;
const UPDATED_CALORIES = 450;
const ROUNDING_FACTOR = 10;

describe('RecipeNutritionFormManager initialization', () => {
    it('initializes auto mode from form and syncs manual controls with auto summary', () => {
        const form = createRecipeFormState();
        const operations = createOperations({ calculateAutoSummary: vi.fn().mockReturnValue(SUMMARY) });
        const manager = new RecipeNutritionFormManager(form, operations);

        manager.initialize();

        expect(manager.nutritionMode()).toBe('auto');
        expect(manager.totalCalories()).toBe(SUMMARY.calories);
        expect(manager.nutrientChartData()).toEqual({
            proteins: SUMMARY.proteins,
            fats: SUMMARY.fats,
            carbs: SUMMARY.carbs,
        });
        expect(form.controls.manualCalories.value).toBe(SUMMARY.calories);
        expect(form.controls.manualProteins.value).toBe(SUMMARY.proteins);
    });

    it('copies current summary into manual controls when auto calculation is disabled', () => {
        const form = createRecipeFormState();
        const manager = new RecipeNutritionFormManager(form, createOperations());
        manager.recalculateNutrientsFromForm();

        manager.handleAutoCalculationChange(false);

        expect(manager.nutritionMode()).toBe('manual');
        expect(form.controls.manualCalories.value).toBe(SUMMARY.calories);
        expect(form.controls.manualFiber.value).toBe(SUMMARY.fiber);
    });

    it('does not fill a new recipe with zeroes that would count as valid manual entries', () => {
        const form = createRecipeFormState();
        const operations = createOperations({
            calculateAutoSummary: () => ({ calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0, alcohol: 0 }),
        });
        const manager = new RecipeNutritionFormManager(form, operations);
        manager.initialize();
        manager.onNutritionModeChange('manual');
        expect(form.controls.manualCalories.value).toBeNull();
        expect(form.controls.manualProteins.value).toBeNull();
        expect(manager.hasInvalidSubmittedMacros()).toBe(true);
    });
});

describe('RecipeNutritionFormManager manual mode', () => {
    it('restores manual amounts, blanks and scale after automatic totals and a repeated mode selection', () => {
        const form = createRecipeFormState();
        form.patchValue({ servings: SERVINGS_COUNT });
        const manager = new RecipeNutritionFormManager(form, createOperations());
        manager.initialize();
        manager.onNutritionModeChange('manual');
        manager.onNutritionScaleModeChange('portion');
        form.patchValue({ manualCalories: UPDATED_CALORIES, manualProteins: MANUAL_PROTEINS, manualFats: 0, manualCarbs: null });
        manager.onNutritionModeChange('auto');
        manager.updateSummaryFromForm();
        expect(form.controls.manualCalories.value).toBe(SUMMARY.calories);
        expect(manager.totalCalories()).toBe(SUMMARY.calories);

        manager.onNutritionModeChange('manual');
        manager.onNutritionModeChange('manual');

        expect(manager.nutritionScaleMode()).toBe('portion');
        expect(form.controls.manualCalories.value).toBe(UPDATED_CALORIES);
        expect(form.controls.manualProteins.value).toBe(MANUAL_PROTEINS);
        expect(form.controls.manualFats.value).toBe(0);
        expect(form.controls.manualCarbs.value).toBeNull();
        expect(manager.totalCalories()).toBe(UPDATED_CALORIES * SERVINGS_COUNT);
    });

    it('preserves cleared calories even for a recipe opened in manual mode and discards the draft for the next recipe', () => {
        const form = createRecipeFormState();
        form.patchValue({ calculateNutritionAutomatically: false, manualCalories: null, manualProteins: MANUAL_PROTEINS });
        const manager = new RecipeNutritionFormManager(form, createOperations());
        manager.initialize();
        manager.onNutritionModeChange('auto');
        manager.onNutritionModeChange('manual');
        expect(form.controls.manualCalories.value).toBeNull();
        expect(form.controls.manualProteins.value).toBe(MANUAL_PROTEINS);

        manager.onNutritionModeChange('auto');
        manager.initialize();
        manager.onNutritionModeChange('manual');
        expect(form.controls.manualCalories.value).toBe(SUMMARY.calories);
        expect(form.controls.manualProteins.value).toBe(SUMMARY.proteins);
    });

    it('converts manual nutrition between scales without rescaling a repeated portion selection', () => {
        const form = createRecipeFormState();
        form.patchValue({
            calculateNutritionAutomatically: false,
            servings: SERVINGS_COUNT,
            manualCalories: MANUAL_CALORIES,
            manualProteins: MANUAL_PROTEINS,
            manualFats: MANUAL_FATS,
            manualCarbs: MANUAL_CARBS,
            manualFiber: MANUAL_FIBER,
            manualAlcohol: MANUAL_ALCOHOL,
        });
        const operations = createOperations();
        const manager = new RecipeNutritionFormManager(form, operations);

        manager.onNutritionScaleModeChange('portion');
        manager.onNutritionScaleModeChange('portion');

        expect(manager.nutritionScaleMode()).toBe('portion');
        expect(form.controls.manualCalories.value).toBe(PORTION_CALORIES);
        expect(form.controls.manualProteins.value).toBe(PORTION_PROTEINS);
        expect(manager.totalCalories()).toBe(MANUAL_CALORIES);

        manager.onNutritionScaleModeChange('recipe');

        expect(manager.nutritionScaleMode()).toBe('recipe');
        expect(form.controls.manualCalories.value).toBe(MANUAL_CALORIES);
        expect(operations.roundNutritionValue).toHaveBeenCalled();
    });
});

describe('RecipeNutritionFormManager validation', () => {
    it('rejects submitted manual macros only when every value is missing or invalid', () => {
        const form = createRecipeFormState();
        form.patchValue({
            calculateNutritionAutomatically: false,
            manualCalories: MANUAL_CALORIES,
            manualProteins: null,
            manualFats: null,
            manualCarbs: null,
            manualAlcohol: null,
        });
        const manager = new RecipeNutritionFormManager(form, createOperations());

        expect(manager.hasInvalidSubmittedMacros()).toBe(true);

        form.patchValue({ manualProteins: 0, manualFats: 0, manualCarbs: 0, manualAlcohol: 0 });

        expect(manager.hasInvalidSubmittedMacros()).toBe(false);

        form.patchValue({
            calculateNutritionAutomatically: true,
            manualProteins: null,
            manualFats: null,
            manualCarbs: null,
            manualAlcohol: null,
        });
        expect(manager.hasInvalidSubmittedMacros()).toBe(false);
    });

    it('normalizes invalid servings to one', () => {
        const form = createRecipeFormState();
        form.controls.servings.setValue(0);
        const manager = new RecipeNutritionFormManager(form, createOperations());

        expect(manager.getServingsValue()).toBe(1);
    });
});

describe('RecipeNutritionFormManager summary updates', () => {
    it('preserves recipe totals and empty fields through repeated portion conversions', () => {
        const form = createRecipeFormState();
        form.patchValue({
            calculateNutritionAutomatically: false,
            servings: 3,
            manualCalories: 280,
            manualProteins: 10,
            manualFiber: null,
        });
        const manager = new RecipeNutritionFormManager(form, createOperations());
        const conversionCount = 5;
        const recipeCalories = form.controls.manualCalories.value;
        const recipeProteins = form.controls.manualProteins.value;
        for (let index = 0; index < conversionCount; index++) {
            manager.onNutritionScaleModeChange('portion');
            expect(manager.totalCalories()).toBe(recipeCalories);
            expect(form.controls.manualFiber.value).toBeNull();
            manager.onNutritionScaleModeChange('recipe');
            expect(form.controls.manualCalories.value).toBe(recipeCalories);
            expect(form.controls.manualProteins.value).toBe(recipeProteins);
        }
    });

    it('uses recipe summary with current state as fallback', () => {
        const form = createRecipeFormState();
        const getSummaryFromRecipe = vi.fn((_recipe: Recipe | null, fallback: RecipeNutritionSummary) => ({
            ...fallback,
            calories: UPDATED_CALORIES,
        }));
        const manager = new RecipeNutritionFormManager(form, createOperations({ getSummaryFromRecipe }));

        manager.recalculateNutrientsFromForm();
        manager.updateNutrientSummary(createRecipe());

        expect(getSummaryFromRecipe).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({
                calories: SUMMARY.calories,
                proteins: SUMMARY.proteins,
            }),
        );
        expect(manager.totalCalories()).toBe(UPDATED_CALORIES);
        expect(manager.nutrientChartData().proteins).toBe(SUMMARY.proteins);
    });
});

function createOperations(overrides: Partial<RecipeNutritionFormOperations> = {}): RecipeNutritionFormOperations {
    return {
        calculateAutoSummary: vi.fn().mockReturnValue(SUMMARY),
        fromRecipeTotal: vi.fn((value: number | null | undefined, scaleMode, servings) => {
            const normalized = Number(value ?? 0);
            return scaleMode === 'portion' ? normalized / servings : normalized;
        }),
        getSummaryFromRecipe: vi.fn((_recipe: Recipe | null, fallback: RecipeNutritionSummary) => fallback),
        roundNutritionValue: vi.fn((value: number) => Math.round(value * ROUNDING_FACTOR) / ROUNDING_FACTOR),
        toRecipeTotal: vi.fn((value: number | null | undefined, scaleMode, servings) => {
            const normalized = Number(value ?? 0);
            return scaleMode === 'portion' ? normalized * servings : normalized;
        }),
        ...overrides,
    };
}

function createRecipeFormState(): TestRecipeNutritionFormState {
    let value = createRecipeFormValue();
    const createControl = <Field extends keyof RecipeFormValues>(field: Field): TestRecipeNutritionControl<RecipeFormValues[Field]> => {
        return {
            get value(): RecipeFormValues[Field] {
                return value[field];
            },
            setValue(nextValue: RecipeFormValues[Field]): void {
                value = {
                    ...value,
                    [field]: nextValue,
                };
            },
        };
    };

    return {
        controls: {
            calculateNutritionAutomatically: createControl('calculateNutritionAutomatically'),
            manualAlcohol: createControl('manualAlcohol'),
            manualCalories: createControl('manualCalories'),
            manualCarbs: createControl('manualCarbs'),
            manualFats: createControl('manualFats'),
            manualFiber: createControl('manualFiber'),
            manualProteins: createControl('manualProteins'),
            servings: createControl('servings'),
            get steps(): RecipeFormValues['steps'] {
                return value.steps;
            },
        },
        patchValue(patch: Partial<RecipeFormValues>): void {
            value = {
                ...value,
                ...patch,
            };
        },
    };
}

type TestRecipeNutritionControl<T> = {
    readonly value: T;
    setValue: (value: T) => void;
};

type TestRecipeNutritionFormState = {
    controls: {
        calculateNutritionAutomatically: TestRecipeNutritionControl<boolean>;
        manualAlcohol: TestRecipeNutritionControl<number | null>;
        manualCalories: TestRecipeNutritionControl<number | null>;
        manualCarbs: TestRecipeNutritionControl<number | null>;
        manualFats: TestRecipeNutritionControl<number | null>;
        manualFiber: TestRecipeNutritionControl<number | null>;
        manualProteins: TestRecipeNutritionControl<number | null>;
        servings: TestRecipeNutritionControl<number>;
        readonly steps: RecipeFormValues['steps'];
    };
    patchValue: (value: Partial<RecipeFormValues>) => void;
};

function createRecipe(): Recipe {
    return {
        id: entityId<'recipe'>('recipe-1'),
        name: 'Recipe',
        servings: 1,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        steps: [],
    };
}
