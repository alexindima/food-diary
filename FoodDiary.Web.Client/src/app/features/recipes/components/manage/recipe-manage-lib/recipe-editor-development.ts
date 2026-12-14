import type { Signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';

import { connectDevelopmentScreen, DevelopmentToolError } from '../../../../../shared/development/development-tools';
import type { Recipe } from '../../../../../shared/models/recipe.data';
import { RecipeDevelopmentDraft, type RecipeDevelopmentIngredient } from '../../../contracts/recipe-development-draft';
import { RECIPE_DEVELOPMENT_SCHEMA } from './recipe-development-schema';
import type { IngredientFormValues, RecipeFormValues } from './recipe-manage.types';
import { createRecipeIngredientValue } from './recipe-manage-form.mapper';
import type { RecipeNutritionFormManager } from './recipe-nutrition-form.manager';

type RecipeEditor = {
    recipe: Signal<Recipe | null>;
    form: FieldTree<RecipeFormValues>;
    locked: Signal<boolean>;
    uploading: Signal<boolean>;
    stepsValid: Signal<boolean>;
    nutrition: RecipeNutritionFormManager;
    error: Signal<string | null>;
    clearDraft: () => void;
};

export function attachRecipeEditorDevelopmentTools(editor: RecipeEditor): void {
    const requireNewEditor = (): void => {
        if (editor.recipe() !== null || editor.locked() || editor.uploading()) {
            throw new DevelopmentToolError('A ready NEW recipe editor is required.');
        }
    };
    connectDevelopmentScreen({
        kind: 'recipe-editor',
        read: () => readEditor(editor),
        isDirty: () => editor.form().dirty(),
        draftSchema: RECIPE_DEVELOPMENT_SCHEMA,
        fillDraft: draft => {
            requireNewEditor();
            fillDevelopmentDraft(editor, draft);
        },
        clearDraft: () => {
            requireNewEditor();
            editor.clearDraft();
        },
    });
}

function fillDevelopmentDraft(editor: RecipeEditor, draft: unknown): void {
    const form = editor.form();
    if (form.dirty() || !(draft instanceof RecipeDevelopmentDraft)) {
        throw new DevelopmentToolError('A clean editor and resolved product ingredients are required.');
    }
    form.value.update(value => ({
        ...value,
        name: draft.name,
        servings: draft.servings,
        cookTime: draft.cookTime,
        steps: draft.steps.map(step => ({
            title: null,
            imageUrl: null,
            description: step.description,
            ingredients: step.ingredients.map(developmentIngredientValue),
        })),
    }));
    form.markAsDirty();
    editor.nutrition.updateSummaryFromForm();
}

function developmentIngredientValue(item: RecipeDevelopmentIngredient): IngredientFormValues {
    if (item.product !== undefined) {
        return createRecipeIngredientValue({ food: item.product, productId: item.product.id, amount: item.amount });
    }
    return createRecipeIngredientValue({
        amount: item.amount,
        nestedRecipe: item.recipe,
        nestedRecipeId: item.recipe.id,
        nestedRecipeName: item.recipe.name,
    });
}

function readEditor(editor: RecipeEditor): unknown {
    const { form, nutrition } = editor;
    const { name, servings, steps } = form().value();
    const recipe = editor.recipe();
    const stepsValid = editor.stepsValid();
    return {
        isNew: recipe === null,
        id: recipe?.id ?? null,
        name,
        servings,
        steps: steps.map(step => ({
            description: step.description,
            ingredients: step.ingredients.map(item => ({
                productId: item.productId,
                recipeId: item.nestedRecipeId,
                amount: item.amount,
                unit: item.food?.baseUnit ?? 'servings',
            })),
        })),
        nutrition: {
            mode: nutrition.nutritionMode(),
            calories: nutrition.totalCalories(),
            fiber: nutrition.totalFiber(),
            alcohol: nutrition.totalAlcohol(),
        },
        valid: form().valid() && stepsValid,
        loading: editor.locked(),
        error: editor.error(),
        validation: {
            stepsValid,
            name: form
                .name()
                .errors()
                .map(error => error.kind),
            cookTime: form
                .cookTime()
                .errors()
                .map(error => error.kind),
        },
    };
}
