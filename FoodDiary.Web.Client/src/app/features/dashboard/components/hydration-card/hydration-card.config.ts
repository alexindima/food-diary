export const HYDRATION_DEFAULT_AMOUNT_ML = 250;
export const HYDRATION_MAX_AMOUNT_ML = 10_000;
const SMALL_CUP_ML = 150;
const LARGE_CUP_ML = 350;
const BOTTLE_ML = 500;
export const HYDRATION_CARD_ADD_AMOUNTS_ML = [SMALL_CUP_ML, HYDRATION_DEFAULT_AMOUNT_ML, LARGE_CUP_ML, BOTTLE_ML] as const;
export const HYDRATION_CARD_FEEDBACK_MS = 1600;

export function isHydrationAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= HYDRATION_MAX_AMOUNT_ML;
}
