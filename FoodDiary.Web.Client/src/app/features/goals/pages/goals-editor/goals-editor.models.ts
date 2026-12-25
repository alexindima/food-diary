import {
    CARB_CALORIES_PER_GRAM,
    FAT_CALORIES_PER_GRAM,
    NUTRIENT_ROUNDING_FACTOR,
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
    // Omitted day targets inherit the base on the server. Explicit zeroes must stay zeroes.
    weekUnconfigured: boolean;
    scaleMacros: boolean;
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

const MACRO_CALORIES_PER_GRAM: Record<MacroKey, number> = {
    protein: PROTEIN_CALORIES_PER_GRAM,
    fats: FAT_CALORIES_PER_GRAM,
    carbs: CARB_CALORIES_PER_GRAM,
    fiber: 0,
};

// A whole-gram preset can overshoot its own calorie target (e.g. 67 g of fat at 2,000 kcal).
// Only round newly calculated grams, never the user's stored quantities.
export function gramsForShare(key: Exclude<MacroKey, 'fiber'>, share: number, calories: number): number {
    return Number(((calories * share) / MACRO_CALORIES_PER_GRAM[key]).toFixed(2));
}

export function rescaleMacros(source: GoalsDraft, calories: number): GoalsDraft['macros'] {
    const scaled = (key: Exclude<MacroKey, 'fiber'>): number =>
        calories === source.calories ? source.macros[key] : Number(((source.macros[key] / source.calories) * calories).toFixed(2));
    return { protein: scaled('protein'), fats: scaled('fats'), carbs: scaled('carbs'), fiber: source.macros.fiber };
}

export function isWeekend(key: DayCalorieKey): boolean {
    return key === 'saturdayCalories' || key === 'sundayCalories';
}

export function changeWeek(draft: GoalsDraft, selected: DayCalorieKey, action: 'copy' | 'reset'): GoalsDraft {
    const dayCalories = { ...draft.dayCalories };
    const incompleteNumbers = new Set(draft.incompleteNumbers);
    const target = action === 'reset' ? draft.calories : dayCalories[selected];
    for (const { key } of DAYS_OF_WEEK) {
        if (action === 'reset' || isWeekend(key) === isWeekend(selected)) {
            dayCalories[key] = target;
            incompleteNumbers.delete(key);
        }
    }
    return { ...draft, dayCalories, incompleteNumbers };
}

export function macroEnergy({ protein, fats, carbs }: GoalsDraft['macros']): number {
    return protein * PROTEIN_CALORIES_PER_GRAM + fats * FAT_CALORIES_PER_GRAM + carbs * CARB_CALORIES_PER_GRAM;
}

// The proportions come from the energy of the saved grams, even when the base goal differs.
export function macrosForCalories(macros: GoalsDraft['macros'], calories: number): GoalsDraft['macros'] | null {
    const energy = macroEnergy(macros);
    if (!Number.isFinite(energy) || energy <= 0) {
        return null;
    }
    const scale = (grams: number): number => roundGoalGrams((grams / energy) * calories);
    return { protein: scale(macros.protein), fats: scale(macros.fats), carbs: scale(macros.carbs), fiber: macros.fiber };
}

export function gramsForCalories(key: Exclude<MacroKey, 'fiber'>, calories: number): number {
    return roundGoalGrams(calories / MACRO_CALORIES_PER_GRAM[key]);
}

// UserDailyGoals.ForDate rounds non-negative midpoints up, unlike recipe nutrient totals.
function roundGoalGrams(grams: number): number {
    return Math.round(grams * NUTRIENT_ROUNDING_FACTOR) / NUTRIENT_ROUNDING_FACTOR;
}

// Never feed these rounded display values back into the saved targets.
export function macrosForDay(draft: GoalsDraft, key: DayCalorieKey | null): GoalsDraft['macros'] {
    if (key === null || !draft.cyclingEnabled || !draft.scaleMacros) {
        return draft.macros;
    }
    return macrosForCalories(draft.macros, draft.dayCalories[key]) ?? draft.macros;
}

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
            protein: gramsForShare('protein', preset.percent.protein, draft.calories),
            fats: gramsForShare('fats', preset.percent.fats, draft.calories),
            carbs: gramsForShare('carbs', preset.percent.carbs, draft.calories),
        },
    };
}

export function calculateMacroPercent(key: MacroKey, value: number, calories: number): number {
    if (calories <= 0 || value <= 0) {
        return 0;
    }

    return Number(((value * MACRO_CALORIES_PER_GRAM[key] * PERCENT_MULTIPLIER) / calories).toFixed(2));
}

type MacroDistribution = {
    segments: Array<GoalsMacroDraft & { width: number; energy: number }>;
    allocated: number;
    excess: number;
};

export function calculateMacroDistribution(macros: GoalsMacroDraft[], target: number): MacroDistribution {
    const parts = macros
        .filter(macro => macro.key !== 'fiber')
        .map(macro => ({
            ...macro,
            energy: Math.max(0, macro.value) * MACRO_CALORIES_PER_GRAM[macro.key],
        }));
    const total = parts.reduce((sum, part) => sum + part.energy, 0);
    // Keep the unused portion visible. When over target, fit all three contributions into the track.
    const scale = Math.max(total, target);
    const segments = parts.map(part => ({
        ...part,
        percent: calculateMacroPercent(part.key, part.value, target),
        width: target > 0 && Number.isFinite(scale) ? (part.energy / scale) * PERCENT_MULTIPLIER : 0,
    }));
    return { segments, allocated: Math.round(total), excess: Math.max(0, Math.round(total - target)) };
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
        scaleMacrosWithCalories: draft.scaleMacros && (!draft.cyclingEnabled || macroEnergy(draft.macros) > 0),
        ...(draft.weekUnconfigured ? {} : draft.dayCalories),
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

export function isNutritionValid(draft: GoalsDraft): boolean {
    const weeklyCalories = draft.cyclingEnabled ? calculateWeeklyCalories(draft.dayCalories) : draft.calories * DAYS_OF_WEEK.length;
    return (
        [...draft.incompleteNumbers].every(key => key === 'water') &&
        Number.isFinite(weeklyCalories) &&
        [draft.calories, ...Object.values(draft.macros), ...Object.values(draft.dayCalories)].every(isGoalNumberValid)
    );
}

function waterValid(draft: GoalsDraft): boolean {
    return !draft.incompleteNumbers.has('water') && isGoalNumberValid(draft.water);
}

function bodyValid(draft: GoalsDraft, key: BodyTargetKey): boolean {
    return !draft.invalidBodyTargets[key] && isBodyTargetValid(key, draft.bodyTargets[key]);
}

export function isGoalsDraftValid(draft: GoalsDraft): boolean {
    return isNutritionValid(draft) && waterValid(draft) && bodyValid(draft, 'weight') && bodyValid(draft, 'waist');
}

// Keep linked energy and schedule edits atomic. Never replace the user's invalid text with the confirmed fallback.
export function saveableDraft(draft: GoalsDraft, baseline: GoalsDraft): GoalsDraft {
    if (isGoalsDraftValid(draft)) {
        return draft;
    }
    return {
        ...(isNutritionValid(draft) ? draft : baseline),
        incompleteNumbers: baseline.incompleteNumbers,
        invalidBodyTargets: baseline.invalidBodyTargets,
        water: waterValid(draft) ? draft.water : baseline.water,
        bodyTargets: {
            weight: bodyValid(draft, 'weight') ? draft.bodyTargets.weight : baseline.bodyTargets.weight,
            waist: bodyValid(draft, 'waist') ? draft.bodyTargets.waist : baseline.bodyTargets.waist,
        },
    };
}
