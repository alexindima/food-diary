import {
    CARB_CALORIES_PER_GRAM,
    FAT_CALORIES_PER_GRAM,
    PERCENT_MULTIPLIER,
    PROTEIN_CALORIES_PER_GRAM,
} from '../../../../shared/lib/nutrition.constants';
import { type DayCalorieKey, DAYS_OF_WEEK, type UpdateGoalsRequest } from '../../../../shared/models/goals.data';
import type { BodyTargetKey, MacroKey, MacroPreset, MacroPresetKey } from '../../lib/goals.facade';

export type GoalNumberKey = 'calories' | 'water' | MacroKey | DayCalorieKey;

export type GoalsDraft = {
    calories: number;
    macros: Record<MacroKey, number>;
    preset: MacroPresetKey;
    water: number;
    incompleteNumbers: ReadonlySet<GoalNumberKey>;
    bodyTargets: Record<BodyTargetKey, number>;
    invalidBodyTargets: Record<BodyTargetKey, boolean>;
    cyclingEnabled: boolean;
    dayCalories: Record<DayCalorieKey, number>;
};

export type GoalsDraftChange = Partial<GoalsDraft>;

export type GoalsMacroDraft = {
    key: MacroKey;
    labelKey: string;
    unit: string;
    value: number;
    percent: number;
    accent: string;
    icon: string;
};

const FIBER_CALORIES_PER_GRAM = 2;

const MACRO_CALORIES_PER_GRAM: Record<MacroKey, number> = {
    protein: PROTEIN_CALORIES_PER_GRAM,
    fats: FAT_CALORIES_PER_GRAM,
    carbs: CARB_CALORIES_PER_GRAM,
    fiber: FIBER_CALORIES_PER_GRAM,
};

export function applyMacroPreset(draft: GoalsDraft, preset: MacroPreset): GoalsDraft {
    if (preset.percent === undefined) {
        return { ...draft, preset: preset.key };
    }

    const incompleteNumbers = new Set(draft.incompleteNumbers);
    incompleteNumbers.delete('protein');
    incompleteNumbers.delete('fats');
    incompleteNumbers.delete('carbs');
    return {
        ...draft,
        preset: preset.key,
        incompleteNumbers,
        macros: {
            ...draft.macros,
            protein: Math.round((draft.calories * preset.percent.protein) / PROTEIN_CALORIES_PER_GRAM),
            fats: Math.round((draft.calories * preset.percent.fats) / FAT_CALORIES_PER_GRAM),
            carbs: Math.round((draft.calories * preset.percent.carbs) / CARB_CALORIES_PER_GRAM),
        },
    };
}

export function calculateMacroPercent(key: MacroKey, value: number, calories: number): number {
    if (calories <= 0) {
        return 0;
    }

    return Math.round((value * MACRO_CALORIES_PER_GRAM[key] * PERCENT_MULTIPLIER) / calories);
}

export function buildDraftRequest(draft: GoalsDraft): UpdateGoalsRequest {
    return {
        dailyCalorieTarget: draft.calories,
        proteinTarget: draft.macros.protein,
        fatTarget: draft.macros.fats,
        carbTarget: draft.macros.carbs,
        fiberTarget: draft.macros.fiber,
        waterGoal: draft.water,
        desiredWeightKg: normalizeDesiredBodyTarget(draft.bodyTargets.weight),
        desiredWaistCm: normalizeDesiredBodyTarget(draft.bodyTargets.waist),
        calorieCyclingEnabled: draft.cyclingEnabled,
        ...draft.dayCalories,
    };
}

function normalizeDesiredBodyTarget(value: number): number | null {
    return value > 0 ? value : null;
}

export const BODY_TARGET_MAXIMUMS: Record<BodyTargetKey, number> = { weight: 500, waist: 300 };

export function isBodyTargetValid(key: BodyTargetKey, value: number): boolean {
    return Number.isFinite(value) && value >= 0 && value <= BODY_TARGET_MAXIMUMS[key];
}

export function areBodyTargetsValid(targets: Record<BodyTargetKey, number>): boolean {
    return isBodyTargetValid('weight', targets.weight) && isBodyTargetValid('waist', targets.waist);
}

export function isGoalNumberValid(value: number): boolean {
    return Number.isFinite(value) && value >= 0;
}

export function calculateWeeklyCalories(dayCalories: Record<DayCalorieKey, number>): number {
    return DAYS_OF_WEEK.reduce((sum, day) => sum + dayCalories[day.key], 0);
}

export function isGoalsDraftValid(draft: GoalsDraft): boolean {
    const weeklyCalories = draft.cyclingEnabled ? calculateWeeklyCalories(draft.dayCalories) : draft.calories * DAYS_OF_WEEK.length;
    return (
        draft.incompleteNumbers.size === 0 &&
        !draft.invalidBodyTargets.weight &&
        !draft.invalidBodyTargets.waist &&
        Number.isFinite(weeklyCalories) &&
        [draft.calories, draft.water, ...Object.values(draft.macros), ...Object.values(draft.dayCalories)].every(isGoalNumberValid) &&
        areBodyTargetsValid(draft.bodyTargets)
    );
}
