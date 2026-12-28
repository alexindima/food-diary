import {
    ALCOHOL_CALORIES_PER_GRAM,
    CARB_CALORIES_PER_GRAM,
    DEFAULT_CALORIE_MISMATCH_THRESHOLD,
    FAT_CALORIES_PER_GRAM,
    NUTRIENT_ROUNDING_FACTOR,
    PERCENT_MULTIPLIER,
    PROTEIN_CALORIES_PER_GRAM,
} from './nutrition.constants';

export type MacroKey = 'proteins' | 'fats' | 'carbs';

export type MacroBarSegment = {
    key: MacroKey;
    percent: number;
};

export type MacroBarState = {
    isEmpty: boolean;
    segments: MacroBarSegment[];
};

export type CalorieMismatchWarning = {
    expectedCalories: number;
    actualCalories: number;
};

export type CalorieMismatchWarningInput = {
    calories: number;
    proteins: number;
    fats: number;
    carbs: number;
    alcohol?: number;
    threshold?: number;
};

export type NutritionMode = 'auto' | 'manual';

const NUTRIENT_CONVERSION_EPSILON_MULTIPLIER = 8;
const ROUNDING_MIDPOINT = 0.5;
const EVEN_INTEGER_MODULUS = 2;

/** Preserve input precision across display-basis changes; round totals only for presentation or submission. */
export function scaleNutrientInput(value: number, factor: number): number {
    const converted = value * factor;
    const rounded = roundNutrient(converted);
    const tolerance = Number.EPSILON * Math.max(1, Math.abs(converted)) * NUTRIENT_CONVERSION_EPSILON_MULTIPLIER;
    return Math.abs(converted - rounded) <= tolerance ? rounded : converted;
}

/**
 * Calculate expected calories from macronutrient grams.
 * Proteins: 4 kcal/g, Fats: 9 kcal/g, Carbs: 4 kcal/g, Alcohol: 7 kcal/g.
 *
 * null / undefined / NaN / Infinity / negative values are treated as 0.
 */
export function calculateCaloriesFromMacros(
    proteins: number | null | undefined,
    fats: number | null | undefined,
    carbs: number | null | undefined,
    alcohol: number | null | undefined = 0,
): number {
    return (
        normalizeMacroValue(proteins) * PROTEIN_CALORIES_PER_GRAM +
        normalizeMacroValue(fats) * FAT_CALORIES_PER_GRAM +
        normalizeMacroValue(carbs) * CARB_CALORIES_PER_GRAM +
        normalizeMacroValue(alcohol) * ALCOHOL_CALORIES_PER_GRAM
    );
}

/**
 * Calculate a calorie-mismatch warning when stated calories deviate from the
 * expected value (derived from macros) by more than `threshold` (default 20 %).
 *
 * Returns `null` when no warning should be shown (values are zero, missing, or
 * within the acceptable range).
 */
export function calculateCalorieMismatchWarning(input: CalorieMismatchWarningInput): CalorieMismatchWarning | null {
    const { calories, proteins, fats, carbs, alcohol = 0, threshold = DEFAULT_CALORIE_MISMATCH_THRESHOLD } = input;
    const expectedCalories = calculateCaloriesFromMacros(proteins, fats, carbs, alcohol);

    if (expectedCalories <= 0 || calories <= 0) {
        return null;
    }

    const deviation = Math.abs(calories - expectedCalories) / expectedCalories;
    if (deviation <= threshold) {
        return null;
    }

    return {
        expectedCalories: Math.round(expectedCalories),
        actualCalories: Math.round(calories),
    };
}

/**
 * Build the macro-distribution bar state from protein / fat / carb gram values.
 *
 * Only macros with a positive value produce a segment. When every value is zero
 * (or negative) the returned state is `{ isEmpty: true, segments: [] }`.
 */
export function calculateMacroBarState(proteins: number, fats: number, carbs: number): MacroBarState {
    const entries: Array<{ key: MacroKey; value: number }> = [
        { key: 'proteins', value: proteins },
        { key: 'fats', value: fats },
        { key: 'carbs', value: carbs },
    ];

    const positive = entries.filter(entry => entry.value > 0);
    if (positive.length === 0) {
        return { isEmpty: true, segments: [] };
    }

    const total = positive.reduce((sum, entry) => sum + entry.value, 0);
    return {
        isEmpty: false,
        segments: positive.map(entry => ({
            key: entry.key,
            percent: (entry.value / total) * PERCENT_MULTIPLIER,
        })),
    };
}

function normalizeMacroValue(value: number | null | undefined): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 0;
    }
    return Math.max(0, value);
}

/**
 * Extract a non-negative numeric value from a form control.
 * Handles null, undefined, NaN, and negative values gracefully.
 */
export function getControlNumericValue(control: { value: number | string | null | undefined }): number {
    const raw = control.value;
    if (raw === null || raw === undefined || raw === '') {
        return 0;
    }
    const value = typeof raw === 'string' ? Number(raw.replace(',', '.').replaceAll(/[^\d.-]/g, '')) : raw;
    return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Round nutrient totals to 2 decimals using the owning API's midpoint-to-even rule.
 */
export function roundNutrient(value: number): number {
    return roundToEven(value * NUTRIENT_ROUNDING_FACTOR) / NUTRIENT_ROUNDING_FACTOR;
}

export function roundToEven(value: number): number {
    const lower = Math.floor(value);
    return value - lower === ROUNDING_MIDPOINT && lower % EVEN_INTEGER_MODULUS === 0 ? lower : Math.round(value);
}

/**
 * Check whether a manual calories error should be shown.
 * Returns a translation key or null.
 */
export function checkCaloriesError(control: { value: number | null; touched: boolean; dirty: boolean }): boolean {
    if (!control.touched && !control.dirty) {
        return false;
    }

    const value = Number(control.value);
    return control.value === null || !Number.isFinite(value) || value < 0;
}

/**
 * Check whether a manual macros error should be shown (every value is missing or invalid).
 */
export function checkMacrosError(controls: Array<{ value: number | null; touched: boolean; dirty: boolean }>): boolean {
    const shouldShow = controls.some(c => c.touched || c.dirty);
    if (!shouldShow) {
        return false;
    }

    return controls.every(control => isMissingOrInvalidMacroValue(control.value));
}

export function isMissingOrInvalidMacroValue(value: number | null): boolean {
    const numeric = Number(value);
    return value === null || !Number.isFinite(numeric) || numeric < 0;
}
