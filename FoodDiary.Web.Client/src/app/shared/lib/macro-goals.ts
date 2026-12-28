import { CARB_CALORIES_PER_GRAM, FAT_CALORIES_PER_GRAM, PROTEIN_CALORIES_PER_GRAM } from './nutrition.constants';

export const CLASSIC_MACRO_SHARES = { protein: 0.3, fats: 0.3, carbs: 0.4 } as const;

export const MACRO_CALORIES_PER_GRAM = {
    protein: PROTEIN_CALORIES_PER_GRAM,
    fats: FAT_CALORIES_PER_GRAM,
    carbs: CARB_CALORIES_PER_GRAM,
    fiber: 0,
} as const;

// Whole grams can overshoot the calorie target. Round only newly calculated grams.
export function gramsForShare(key: keyof typeof CLASSIC_MACRO_SHARES, share: number, calories: number): number {
    return Number(((calories * share) / MACRO_CALORIES_PER_GRAM[key]).toFixed(2));
}
