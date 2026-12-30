import { signal, type WritableSignal } from '@angular/core';

import { isMissingOrInvalidMacroValue, scaleNutrientInput } from '../../../../../shared/lib/nutrition-form.utils';
import { patchSignalFormModel } from '../../../../../shared/lib/signal-form-model.utils';
import type { NutrientData } from '../../../../../shared/models/charts.data';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import type { RecipeNutritionSummary, RecipeStepsNutritionState } from '../../../lib/recipe-manage.facade';
import type { NutritionMode, NutritionScaleMode, RecipeFormValues } from './recipe-manage.types';

type RecipeNutritionControl<T> = {
    value: T;
    setValue: (value: T) => void;
};

type RecipeNutritionFormState = {
    controls: {
        calculateNutritionAutomatically: RecipeNutritionControl<boolean>;
        manualAlcohol: RecipeNutritionControl<number | null>;
        manualCalories: RecipeNutritionControl<number | null>;
        manualCarbs: RecipeNutritionControl<number | null>;
        manualFats: RecipeNutritionControl<number | null>;
        manualFiber: RecipeNutritionControl<number | null>;
        manualProteins: RecipeNutritionControl<number | null>;
        servings: RecipeNutritionControl<number>;
        steps: RecipeStepsNutritionState;
    };
    patchValue: (value: Partial<RecipeFormValues>, options?: { emitEvent?: boolean }) => void;
};

type NutritionField = Exclude<keyof RecipeNutritionFormState['controls'], 'steps'>;
const manualFields = ['manualCalories', 'manualProteins', 'manualFats', 'manualCarbs', 'manualFiber', 'manualAlcohol'] as const;
type ManualNutrition = Pick<RecipeFormValues, (typeof manualFields)[number]>;

export function createRecipeNutritionForm(model: WritableSignal<RecipeFormValues>): RecipeNutritionFormState {
    function control<Field extends NutritionField>(field: Field): RecipeNutritionControl<RecipeFormValues[Field]> {
        return {
            get value(): RecipeFormValues[Field] {
                return model()[field];
            },
            setValue(value): void {
                patchSignalFormModel(model, { [field]: value });
            },
        };
    }

    return {
        controls: {
            calculateNutritionAutomatically: control('calculateNutritionAutomatically'),
            manualAlcohol: control('manualAlcohol'),
            manualCalories: control('manualCalories'),
            manualCarbs: control('manualCarbs'),
            manualFats: control('manualFats'),
            manualFiber: control('manualFiber'),
            manualProteins: control('manualProteins'),
            servings: control('servings'),
            get steps(): RecipeStepsNutritionState {
                return model().steps;
            },
        },
        patchValue(value): void {
            patchSignalFormModel(model, value);
        },
    };
}

export type RecipeNutritionFormOperations = {
    calculateAutoSummary: (steps: RecipeStepsNutritionState) => RecipeNutritionSummary;
    fromRecipeTotal: (value: number | null | undefined, scaleMode: NutritionScaleMode, servings: number) => number;
    getSummaryFromRecipe: (recipeData: Recipe | null, fallback: RecipeNutritionSummary) => RecipeNutritionSummary;
    roundNutritionValue: (value: number) => number;
    toRecipeTotal: (value: number | null | undefined, scaleMode: NutritionScaleMode, servings: number) => number;
};

export class RecipeNutritionFormManager {
    private manualDraft: { values: ManualNutrition; scale: NutritionScaleMode } | null = null;
    public readonly totalCalories = signal<number>(0);
    public readonly totalFiber = signal<number>(0);
    public readonly totalAlcohol = signal<number>(0);
    public readonly nutrientChartData = signal<NutrientData>({
        proteins: 0,
        fats: 0,
        carbs: 0,
    });
    public readonly nutritionMode = signal<NutritionMode>('auto');
    public readonly nutritionScaleMode = signal<NutritionScaleMode>('recipe');

    public constructor(
        private readonly form: RecipeNutritionFormState,
        private readonly operations: RecipeNutritionFormOperations,
    ) {}

    public initialize(): void {
        this.manualDraft = null;
        this.nutritionMode.set(this.form.controls.calculateNutritionAutomatically.value ? 'auto' : 'manual');
        this.updateSummaryFromForm();
    }

    public handleAutoCalculationChange(isAuto: boolean): void {
        if (this.nutritionMode() === (isAuto ? 'auto' : 'manual')) {
            return;
        }
        if (isAuto) {
            const controls = this.form.controls;
            this.manualDraft = {
                scale: this.nutritionScaleMode(),
                values: {
                    manualCalories: controls.manualCalories.value,
                    manualProteins: controls.manualProteins.value,
                    manualFats: controls.manualFats.value,
                    manualCarbs: controls.manualCarbs.value,
                    manualFiber: controls.manualFiber.value,
                    manualAlcohol: controls.manualAlcohol.value,
                },
            };
            this.nutritionScaleMode.set('recipe');
        } else if (this.manualDraft !== null) {
            this.nutritionScaleMode.set(this.manualDraft.scale);
            this.form.patchValue(this.manualDraft.values, { emitEvent: false });
            this.manualDraft = null;
        } else {
            this.patchManualNutritionFromCurrentSummary();
        }
        this.form.controls.calculateNutritionAutomatically.setValue(isAuto);
        this.nutritionMode.set(isAuto ? 'auto' : 'manual');
        this.updateSummaryFromForm();
    }

    public onNutritionModeChange(nextMode: string): void {
        this.handleAutoCalculationChange(nextMode !== 'manual');
    }

    public onNutritionScaleModeChange(nextMode: string): void {
        const resolvedMode: NutritionScaleMode = nextMode === 'portion' ? 'portion' : 'recipe';
        if (this.nutritionScaleMode() === resolvedMode) {
            return;
        }

        const servings = this.getServingsValue();
        const factor = resolvedMode === 'portion' ? 1 / servings : servings;
        this.convertManualNutritionControls(factor);
        this.nutritionScaleMode.set(resolvedMode);
        this.updateSummaryFromForm();
    }

    public hasInvalidSubmittedMacros(): boolean {
        const controls = this.form.controls;
        if (controls.calculateNutritionAutomatically.value) {
            return false;
        }

        return [controls.manualProteins.value, controls.manualFats.value, controls.manualCarbs.value, controls.manualAlcohol.value].every(
            isMissingOrInvalidMacroValue,
        );
    }

    public updateNutrientSummary(recipeData: Recipe | null): void {
        const summary = this.operations.getSummaryFromRecipe(recipeData, {
            calories: this.totalCalories(),
            proteins: this.nutrientChartData().proteins,
            fats: this.nutrientChartData().fats,
            carbs: this.nutrientChartData().carbs,
            fiber: this.totalFiber(),
            alcohol: this.totalAlcohol(),
        });

        this.setNutrientSummary(summary);
    }

    public updateSummaryFromForm(): void {
        if (this.form.controls.calculateNutritionAutomatically.value) {
            this.recalculateNutrientsFromForm();
            return;
        }

        this.setNutrientSummary({
            calories: this.toRecipeTotal(this.form.controls.manualCalories.value),
            proteins: this.toRecipeTotal(this.form.controls.manualProteins.value),
            fats: this.toRecipeTotal(this.form.controls.manualFats.value),
            carbs: this.toRecipeTotal(this.form.controls.manualCarbs.value),
            fiber: this.toRecipeTotal(this.form.controls.manualFiber.value),
            alcohol: this.toRecipeTotal(this.form.controls.manualAlcohol.value),
        });
    }

    public recalculateNutrientsFromForm(): void {
        const summary = this.operations.calculateAutoSummary(this.form.controls.steps);
        this.setNutrientSummary(summary);
    }

    public getServingsValue(): number {
        const servings = this.form.controls.servings.value;
        return Number.isFinite(servings) && servings > 0 ? servings : 1;
    }

    public toRecipeTotal(value: number | null | undefined): number {
        return this.operations.toRecipeTotal(value, this.nutritionScaleMode(), this.getServingsValue());
    }

    private patchManualNutritionFromCurrentSummary(): void {
        const ingredients = this.form.controls.steps.flatMap(step => step.ingredients);
        const hasUnknown = ingredients.some(
            item =>
                typeof item.textName === 'string' ||
                (item.food?.unknownNutrients?.length ?? 0) > 0 ||
                (item.nestedRecipe?.missingIngredientCount ?? 0) > 0,
        );
        const hasKnown = ingredients.some(item => item.food !== null || typeof item.nestedRecipe?.totalCalories === 'number');
        const empty =
            this.totalCalories() === 0 &&
            this.totalAlcohol() === 0 &&
            this.totalFiber() === 0 &&
            Object.values(this.nutrientChartData()).every(value => value === 0);
        if (!hasKnown && (hasUnknown || empty)) {
            this.form.patchValue(
                { manualCalories: null, manualProteins: null, manualFats: null, manualCarbs: null, manualFiber: null, manualAlcohol: null },
                { emitEvent: false },
            );
            return;
        }
        this.form.patchValue(
            {
                manualCalories: this.fromRecipeTotal(this.totalCalories()),
                manualProteins: this.fromRecipeTotal(this.nutrientChartData().proteins),
                manualFats: this.fromRecipeTotal(this.nutrientChartData().fats),
                manualCarbs: this.fromRecipeTotal(this.nutrientChartData().carbs),
                manualFiber: this.fromRecipeTotal(this.totalFiber()),
                manualAlcohol: this.fromRecipeTotal(this.totalAlcohol()),
            },
            { emitEvent: false },
        );
    }

    private setNutrientSummary({ calories, proteins, fats, carbs, fiber, alcohol }: RecipeNutritionSummary): void {
        this.totalCalories.set(this.operations.roundNutritionValue(calories));
        this.totalFiber.set(this.operations.roundNutritionValue(fiber));
        this.totalAlcohol.set(this.operations.roundNutritionValue(alcohol));
        this.nutrientChartData.set({
            proteins: this.operations.roundNutritionValue(proteins),
            fats: this.operations.roundNutritionValue(fats),
            carbs: this.operations.roundNutritionValue(carbs),
        });

        if (this.form.controls.calculateNutritionAutomatically.value) {
            this.patchManualNutritionFromCurrentSummary();
        }
    }

    private fromRecipeTotal(value: number | null | undefined): number {
        return this.operations.fromRecipeTotal(value, this.nutritionScaleMode(), this.getServingsValue());
    }

    private convertManualNutritionControls(factor: number): void {
        const patch: Partial<RecipeFormValues> = {};

        manualFields.forEach(field => {
            const value = this.form.controls[field].value;
            if (value === null) {
                return;
            }
            if (!Number.isFinite(value)) {
                return;
            }
            patch[field] = scaleNutrientInput(value, factor);
        });

        this.form.patchValue(patch, { emitEvent: false });
    }
}
