import { computed, inject, type Signal } from '@angular/core';

import type { MealTypeOption } from '../../../../shared/lib/meal-type.util';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { type QuickMealItem, QuickMealService, quickRecipeKey } from './quick-meal.service';
import { hasQuickMealBalanceData, quickMealDisplayNutrition, scaledMealItemNutrition } from './quick-meal-nutrition';
import { injectPortionBalance, type PortionBalance } from './quick-portion-balance';

type RecipeRow = Extract<QuickMealItem, { type: 'recipe' }>;
type Options = { rowKey?: string; enabled?: () => boolean };
type Mode = 'add' | 'replace';
type Nutrients = ReturnType<typeof scaledMealItemNutrition>;
type DraftTotals = ReturnType<typeof quickMealDisplayNutrition>;

export type RecipePortionDraft = PortionBalance & {
    readonly currentAmount: Signal<number>;
    readonly totalAmount: Signal<number | null>;
    readonly nutrition: Signal<Nutrients>;
    readonly totalNutrition: Signal<Nutrients>;
    readonly draftNutrition: Signal<DraftTotals | null>;
    readonly hasItems: Signal<boolean>;
    readonly hasOtherItems: Signal<boolean>;
    readonly mealType: Signal<MealTypeOption | undefined>;
    readonly conflict: Signal<boolean>;
    readonly stale: Signal<boolean>;
    readonly saving: Signal<boolean>;
    readonly valid: Signal<boolean>;
    readonly apply: (fresh: Recipe) => boolean;
    readonly remove: () => boolean;
};

function recipeItem(recipe: Recipe, amount: number): RecipeRow {
    return { key: quickRecipeKey(recipe), type: 'recipe', recipe, amount };
}

type RecipeRows = {
    original: RecipeRow | undefined;
    active: Signal<boolean>;
    conflict: Signal<boolean>;
    stale: Signal<boolean>;
    merge: Signal<RecipeRow | undefined>;
    others: Signal<QuickMealItem[]>;
};

/** A restored draft may contain multiple revisions. Only the selected row can be rebound. */
function captureRows(draft: QuickMealService, recipe: Signal<Recipe>, rowKey: string | undefined): RecipeRows {
    const source = recipe();
    const matching = (): RecipeRow[] =>
        draft.items().filter((row): row is RecipeRow => row.type === 'recipe' && row.recipe.id === source.id);
    const captured = matching();
    const original =
        rowKey === undefined
            ? (captured.find(row => row.key === quickRecipeKey(source)) ?? captured[0])
            : captured.find(row => row.key === rowKey);
    const active = draft.captureDraftSession();
    const conflict = computed(() => {
        const current = matching();
        return (
            !active() ||
            source.id !== recipe().id ||
            (rowKey !== undefined && original === undefined) ||
            current.length !== captured.length ||
            current.some(row => !captured.includes(row))
        );
    });
    const stale = computed(() => original !== undefined && original.key !== quickRecipeKey(recipe()));
    const merge = computed(() => captured.find(row => row !== original && row.key === quickRecipeKey(recipe())));
    const others = computed(() => draft.items().filter(row => row !== original && row !== merge()));
    return { original, active, conflict, stale, merge, others };
}

/** Amounts stay in servings. Convert grams with the measured yield in the portion editor. */
export function injectRecipePortionDraft(
    recipe: Signal<Recipe>,
    amount: Signal<number | null>,
    mode: Signal<Mode>,
    options: Options = {},
): RecipePortionDraft {
    const draft = inject(QuickMealService);
    const { original, active, conflict, stale, merge, others } = captureRows(draft, recipe, options.rowKey);
    const enabled = computed(() => active() && (options.enabled?.() ?? true));
    const currentAmount = computed(() => (conflict() ? 0 : (original?.amount ?? 0)));
    const preserved = computed(() => (mode() === 'add' ? currentAmount() : (merge()?.amount ?? 0)));
    const totalAmount = computed(() => {
        const input = amount();
        if (!isConsumedQuantity(input) || conflict() || (mode() === 'add' ? stale() : original === undefined)) {
            return null;
        }
        const total = preserved() + input;
        return isConsumedQuantity(total) ? total : null;
    });
    const valid = computed(
        () => enabled() && !draft.isSaving() && recipe().id.length > 0 && recipe().servings > 0 && totalAmount() !== null,
    );
    const portion = (quantity: number | null): Nutrients => scaledMealItemNutrition(recipeItem(recipe(), quantity ?? 0));
    const before = computed(() => {
        const base = preserved();
        return quickMealDisplayNutrition(base > 0 ? [...others(), recipeItem(recipe(), base)] : others());
    });
    const after = computed(() => {
        const final = totalAmount();
        return final === null ? null : quickMealDisplayNutrition([...others(), recipeItem(recipe(), final)]);
    });
    // Keep the same diary read while typing or switching between add and replace.
    const complete = computed(() => !conflict() && hasQuickMealBalanceData(portion(1)) && hasQuickMealBalanceData(before()));
    return {
        ...injectPortionBalance(draft, { before, after }, complete, enabled),
        currentAmount,
        totalAmount,
        nutrition: computed(() => portion(amount())),
        totalNutrition: computed(() => portion(totalAmount())),
        draftNutrition: after,
        hasItems: draft.hasItems,
        hasOtherItems: computed(() => others().length > 0),
        mealType: computed(() => draft.details().mealType),
        conflict,
        stale,
        valid,
        saving: draft.isSaving,
        apply(fresh): boolean {
            const final = totalAmount();
            const entered = amount();
            if (
                final === null ||
                entered === null ||
                !valid() ||
                (fresh.servingRevision ?? '').length === 0 ||
                quickRecipeKey(fresh) !== quickRecipeKey(recipe())
            ) {
                return false;
            }
            if (original === undefined) {
                return draft.addRecipe(fresh, final);
            }
            // replaceItem merges an already-present current revision once on its own.
            return draft.setRecipePortionWithUndo(original, fresh, merge() === undefined ? final : entered, mode());
        },
        remove(): boolean {
            if (original === undefined || conflict() || draft.isSaving()) {
                return false;
            }
            draft.removeItem(original.key);
            return true;
        },
    };
}
