import { type GoalsDraft, gramsForCalories, isGoalsDraftValid, macroEnergy, macrosForCalories } from './goals-editor.models';

type EnergyMacro = Exclude<keyof GoalsDraft['macros'], 'fiber'>;
export type RecalculationAction = 'fit' | 'target' | EnergyMacro;
export type RecalculationCommand = RecalculationAction | 'undo' | 'day';

/** Preview and apply the same one-off correction, keeping unrelated targets untouched. */
export function recalculateGoals(draft: GoalsDraft, action: RecalculationAction): GoalsDraft | null {
    if (draft.cyclingEnabled || !isGoalsDraftValid(draft)) {
        return null;
    }
    const allocated = Math.round(macroEnergy(draft.macros));
    if (!Number.isFinite(allocated) || allocated === Math.round(draft.calories)) {
        return null;
    }
    const next = action === 'target' ? { ...draft, calories: allocated } : recalculateMacros(draft, action);
    return next !== null && next.calories > 0 && isGoalsDraftValid(next) ? next : null;
}

function recalculateMacros(draft: GoalsDraft, action: 'fit' | EnergyMacro): GoalsDraft | null {
    const macros = action === 'fit' ? macrosForCalories(draft.macros, draft.calories) : adjustOneMacro(draft, action);
    return macros === null ? null : { ...draft, macros, preset: 'custom' };
}

function adjustOneMacro({ calories, macros }: GoalsDraft, key: EnergyMacro): GoalsDraft['macros'] | null {
    // Subtract the exact energy of the fixed nutrients, not the rounded balance shown in the footer.
    const remaining = calories - macroEnergy({ ...macros, [key]: 0 });
    if (remaining < -Number.EPSILON * calories) {
        return null;
    }
    return { ...macros, [key]: gramsForCalories(key, Math.max(0, remaining)) };
}
