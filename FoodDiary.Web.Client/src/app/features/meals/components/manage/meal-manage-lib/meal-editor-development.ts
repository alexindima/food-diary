import { DestroyRef, inject, type Signal } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';

import type { Meal } from '../../../../../shared/models/meal.data';
import { MEAL_DEVELOPMENT_TOOLS, type MealDevelopmentDraft } from '../../../contracts/meal-development-tools';
import { MealManageFacade } from '../../../lib/manage/meal-manage.facade';
import { recipeServingsFromInput } from '../../../lib/recipe-serving/recipe-display-amount';
import type { CommittedMealFormValues, CommittedMealItemFormValues } from './meal-manage.types';
import { createMealItemValue } from './meal-manage-form.mapper';

type MealEditor = {
    meal: Signal<Meal | null>;
    form: FieldTree<CommittedMealFormValues>;
    busy: Signal<boolean>;
    calories: () => number | null;
    valid: () => boolean;
    error: Signal<string | null>;
    clearDraft: () => void;
};

export function attachMealEditorDevelopmentTools(editor: MealEditor): void {
    const tools = inject(MEAL_DEVELOPMENT_TOOLS, { optional: true });
    if (tools === null) {
        return;
    }

    const destroyRef = inject(DestroyRef);
    const facade = inject(MealManageFacade);
    const { form } = editor;
    const canFill = (): boolean => editor.meal() === null && !form().dirty() && !editor.busy();
    const resolveItemAsync = async (item: MealDevelopmentDraft['items'][number]): Promise<CommittedMealItemFormValues> =>
        item.recipe === undefined
            ? createMealItemValue(item.product, null, item.amount)
            : facade.prepareRecipeItemAsync(item.recipe, item.servings);

    const fillDraftAsync = async (draft: MealDevelopmentDraft, requireSession: () => void): Promise<void> => {
        if (!canFill()) {
            throw new Error('A clean new meal editor is required.');
        }
        const original = form().value();
        const items = await Promise.all(draft.items.map(resolveItemAsync));
        requireSession();
        if (destroyRef.destroyed || form().value() !== original || !canFill()) {
            throw new Error('Meal editor changed while resolving serving quantities.');
        }
        form.mealType().markAsDirty();
        form().value.set({ ...original, ...draft, items });
    };

    destroyRef.onDestroy(
        tools.attach({
            isDirty: () => form().dirty(),
            read: () => readEditor(editor),
            fillDraft: fillDraftAsync,
            clearDraft: () => {
                if (editor.meal() !== null || editor.busy()) {
                    throw new Error('A ready new meal editor is required.');
                }
                editor.clearDraft();
            },
        }),
    );
}

function readEditor(editor: MealEditor): unknown {
    const form = editor.form();
    const { date, time, mealType, comment, items } = form.value();
    return {
        kind: editor.meal() === null ? 'new-meal-editor' : 'edit-meal-editor',
        date,
        time,
        mealType,
        comment,
        items: items.map(readDevelopmentItem).filter(item => item !== null),
        calories: editor.calories(),
        dirty: form.dirty(),
        valid: form.valid() && editor.valid(),
        error: editor.error(),
    };
}

function readDevelopmentItem(item: CommittedMealItemFormValues): unknown {
    if (item.product !== null) {
        return {
            name: item.product.name,
            productId: item.product.id,
            recipeId: null,
            servings: null,
            amount: item.amount,
            unit: item.product.baseUnit,
        };
    }
    if (item.recipe === null) {
        return null;
    }
    return {
        name: item.recipe.name,
        productId: null,
        recipeId: item.recipe.id,
        servings: recipeServingsFromInput(item.amount, item.recipeMass, item.originalRecipeServings),
        amount: item.amount,
        unit: item.recipeMass.kind === 'known' ? 'grams' : 'servings',
    };
}
