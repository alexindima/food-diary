import { moveItemInArray } from '@angular/cdk/drag-drop';
import { signal } from '@angular/core';

import { requiredAt } from '../../../../../shared/lib/required-at';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import type { IngredientFormValues, StepFormValues } from './recipe-manage.types';
import {
    createRecipeIngredientValue,
    createRecipeStepValue,
    mapRecipeStepToFormValue,
    type RecipeIngredientMappingLabels,
} from './recipe-manage-form.mapper';

type RecipeStepsReader = () => readonly StepFormValues[];
type RecipeStepsWriter = (steps: StepFormValues[]) => void;

export type RecipeStepIngredientIndex = {
    stepIndex: number;
    ingredientIndex: number;
};

export class RecipeStepFormManager {
    private readonly expanded = signal<ReadonlySet<number>>(new Set());
    public readonly expandedSteps = this.expanded.asReadonly();

    public constructor(
        private readonly getSteps: RecipeStepsReader,
        private readonly setSteps: RecipeStepsWriter,
        private readonly resolveLabels: () => RecipeIngredientMappingLabels,
    ) {}

    public addStep(step?: StepFormValues): void {
        const steps = [...this.getSteps(), createRecipeStepValue(step)];
        this.setSteps(steps);
        this.expanded.update(current => new Set(current).add(steps.length - 1));
    }

    public removeStep(index: number): void {
        this.applyStepOrder([...this.getSteps().keys()].filter(currentIndex => currentIndex !== index));
    }

    public moveStep(previousIndex: number, currentIndex: number): void {
        const order = [...this.getSteps().keys()];
        moveItemInArray(order, previousIndex, currentIndex);
        this.applyStepOrder(order);
    }

    public addIngredientToStep(stepIndex: number): void {
        this.updateStep(stepIndex, step => ({
            ...step,
            ingredients: [...step.ingredients, createRecipeIngredientValue()],
        }));
    }

    public removeIngredientFromStep({ stepIndex, ingredientIndex }: RecipeStepIngredientIndex): void {
        this.updateStep(stepIndex, step => ({
            ...step,
            ingredients: step.ingredients.filter((_ingredient, currentIndex) => currentIndex !== ingredientIndex),
        }));
    }

    public patchIngredient({ stepIndex, ingredientIndex }: RecipeStepIngredientIndex, patch: Partial<IngredientFormValues>): void {
        this.updateStep(stepIndex, step => ({
            ...step,
            ingredients: step.ingredients.map((ingredient, currentIndex) =>
                currentIndex === ingredientIndex
                    ? {
                          ...ingredient,
                          ...patch,
                      }
                    : ingredient,
            ),
        }));
    }

    public toggleStepExpanded(index: number): void {
        this.expanded.update(current => {
            const next = new Set(current);
            if (!next.delete(index)) {
                next.add(index);
            }
            return next;
        });
    }

    public expandAllSteps(): void {
        this.expanded.set(new Set(this.getSteps().keys()));
    }

    public resetSteps(): void {
        this.setSteps([]);
        this.expanded.set(new Set());
    }

    public populateRecipeSteps(recipe: Recipe): void {
        if (recipe.steps.length === 0) {
            this.addStep();
            return;
        }

        recipe.steps.forEach(step => {
            this.addStep(mapRecipeStepToFormValue(step, this.resolveLabels()));
        });
        this.expanded.set(new Set([0]));
    }

    private applyStepOrder(order: readonly number[]): void {
        const steps = this.getSteps();
        const expanded = this.expandedSteps();
        const next = new Set<number>();
        order.forEach((previousIndex, currentIndex) => {
            if (expanded.has(previousIndex)) {
                next.add(currentIndex);
            }
        });
        this.expanded.set(next);
        this.setSteps(order.map(index => requiredAt(steps, index)));
    }

    private updateStep(index: number, update: (step: StepFormValues) => StepFormValues): void {
        this.setSteps(this.getSteps().map((step, currentIndex) => (currentIndex === index ? update(step) : step)));
    }
}
