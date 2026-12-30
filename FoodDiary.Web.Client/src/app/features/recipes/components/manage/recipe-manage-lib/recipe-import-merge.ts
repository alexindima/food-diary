import { parseRecipeAmount } from '../../../lib/recipe-amount';
import type { IngredientFormValues, RecipeFormValues, StepFormValues } from './recipe-manage.types';
import { createRecipeStepValue } from './recipe-manage-form.mapper';

export type RecipeImportPreview = {
    draft: Partial<RecipeFormValues>;
    replacesSteps: boolean;
    keepsIngredients: boolean;
};

export function prepareRecipeImport(draft: Partial<RecipeFormValues>, current: RecipeFormValues): RecipeImportPreview {
    const title = draft.name?.trim() ?? '';
    const imported = draft.steps ?? [];
    const existing = current.steps.flatMap(step => step.ingredients);
    const useNewSteps = imported.some(hasContent);
    const steps = useNewSteps ? replaceInstructions(imported, existing) : appendIngredients(imported, current.steps);

    return {
        draft: {
            ...draft,
            name: title.length > 0 ? title : current.name,
            description: draft.description ?? current.description,
            comment: draft.comment ?? current.comment,
            steps,
        },
        replacesSteps: useNewSteps && current.steps.some(hasContent),
        keepsIngredients: existing.length > 0,
    };
}

function hasContent(step: StepFormValues): boolean {
    return (
        step.description.trim().length > 0 ||
        (step.title?.trim().length ?? 0) > 0 ||
        (step.images?.length ?? 0) > 0 ||
        (step.imageUrl !== null && step.imageUrl.kind !== 'empty')
    );
}

function replaceInstructions(imported: StepFormValues[], existing: IngredientFormValues[]): StepFormValues[] {
    const unmatched = ingredientMatcher(existing);
    const steps = imported.map(step => ({
        ...step,
        ingredients: step.ingredients.map(item => unmatched.take(item) ?? item),
    }));
    const first = steps[0];
    if (first !== undefined) {
        first.ingredients = [...unmatched.remaining(), ...first.ingredients];
    }
    return steps;
}

function appendIngredients(imported: StepFormValues[], current: StepFormValues[]): StepFormValues[] {
    const steps = current.length > 0 ? current : [createRecipeStepValue()];
    const unmatched = ingredientMatcher(steps.flatMap(step => step.ingredients));
    const additions = imported.flatMap(step => step.ingredients).filter(item => unmatched.take(item) === undefined);
    return steps.map((step, i) => ({ ...step, ingredients: i === 0 ? [...step.ingredients, ...additions] : [...step.ingredients] }));
}

// Match occurrences one by one. Two identical portions in different steps are intentional.
function ingredientMatcher(existing: IngredientFormValues[]): {
    take: (item: IngredientFormValues) => IngredientFormValues | undefined;
    remaining: () => IngredientFormValues[];
} {
    const indices = new Map<string, number[]>();
    const used = new Set<number>();
    for (let i = existing.length - 1; i >= 0; i--) {
        const item = existing[i];
        if (item === undefined) {
            continue;
        }
        const key = ingredientKey(item);
        const positions = indices.get(key) ?? [];
        positions.push(i);
        indices.set(key, positions);
    }
    return {
        take: (item): IngredientFormValues | undefined => {
            const index = indices.get(ingredientKey(item))?.pop();
            if (index === undefined) {
                return undefined;
            }
            used.add(index);
            return existing[index];
        },
        remaining: (): IngredientFormValues[] => existing.filter((_, i) => !used.has(i)),
    };
}

function ingredientKey(item: IngredientFormValues): string {
    const name = (item.textName ?? item.foodName ?? '').trim().toLowerCase();
    const text = item.amountText?.trim().toLowerCase() ?? '';
    const amount = parseRecipeAmount(text);
    const quantity = item.food === null ? amount : { amount: item.amount, unit: item.food.baseUnit };
    return JSON.stringify([name, quantity ?? text, item.nestedRecipeId]);
}
