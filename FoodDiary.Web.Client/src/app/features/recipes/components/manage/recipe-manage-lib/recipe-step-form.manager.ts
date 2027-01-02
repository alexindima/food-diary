import { moveItemInArray } from '@angular/cdk/drag-drop';
import { signal } from '@angular/core';

import type { PickedFood } from '../../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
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
        const steps = this.getSteps();
        const removed = steps[index];
        if (removed === undefined || steps.length <= 1) {
            return;
        }
        this.applyStepOrder([...steps.keys()].filter(currentIndex => currentIndex !== index));
        if (removed.ingredients.length > 0) {
            this.updateStep(0, step => ({ ...step, ingredients: [...step.ingredients, ...removed.ingredients] }));
        }
    }

    public assignIngredient({ stepIndex, ingredientIndex }: RecipeStepIngredientIndex, target: number): boolean {
        const steps = this.getSteps();
        const ingredient = steps[stepIndex]?.ingredients[ingredientIndex];
        if (ingredient === undefined || stepIndex === target || steps[target] === undefined) {
            return false;
        }
        this.setSteps(
            steps.map((step, index) => {
                if (index === target) {
                    return { ...step, ingredients: [...step.ingredients, ingredient] };
                }
                if (index === stepIndex) {
                    return { ...step, ingredients: step.ingredients.filter((_, i) => i !== ingredientIndex) };
                }
                return step;
            }),
        );
        return true;
    }

    public moveStep(previousIndex: number, currentIndex: number): void {
        const order = [...this.getSteps().keys()];
        moveItemInArray(order, previousIndex, currentIndex);
        this.applyStepOrder(order);
    }

    public addPickedIngredients(stepIndex: number, items: PickedFood[]): void {
        const ingredients = items.map(item =>
            item.type === 'Product'
                ? createRecipeIngredientValue({ food: item.product, amount: item.amount })
                : createRecipeIngredientValue({
                      nestedRecipe: item.recipe,
                      nestedRecipeId: item.recipe.id,
                      nestedRecipeName: item.recipe.name,
                      amount: item.amount,
                  }),
        );
        this.addIngredientToStep(stepIndex, ingredients);
    }

    public addIngredientToStep(stepIndex: number, added: IngredientFormValues[] = [createRecipeIngredientValue()]): void {
        this.updateStep(stepIndex, step => ({
            ...step,
            ingredients: [...step.ingredients, ...added],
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
        this.expanded.set(new Set());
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
