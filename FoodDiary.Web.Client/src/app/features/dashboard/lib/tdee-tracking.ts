import { parseCalendarDateUtc } from '../../../shared/lib/local-date.utils';
import type { TdeeTracking } from '../../../shared/models/tdee-insight.data';

const SCALE_STEP = 100;
const SCALE_PADDING = 600;
const MAX_TICK_INTERVALS = 16;
export const FULL_SCALE = 100;

export type TrackingProgress = {
    foodLeft: number;
    weightLeft: number;
    needsSpan: boolean;
    rows: ReadonlyArray<{
        id: 'food' | 'weight';
        icon: string;
        label: string;
        count: number;
        required: number;
        days: readonly boolean[];
    }>;
};

export function balanceScale(goal: number, expenditure: number): { min: number; max: number; percent: number; intervals: number } {
    const center = Math.round(expenditure / SCALE_STEP) * SCALE_STEP;
    const low = goal > 0 ? Math.min(center, goal) : center;
    const high = Math.max(center, goal);
    const margin = Math.max(SCALE_PADDING, (high - low) / 2);
    const step = Math.ceil((high - low + 2 * margin) / (SCALE_STEP * MAX_TICK_INTERVALS)) * SCALE_STEP;
    const min = Math.max(0, Math.round((low - margin) / step) * step);
    const max = Math.ceil((high + margin) / step) * step;
    return { min, max, percent: (FULL_SCALE * (Math.round(expenditure) - min)) / (max - min), intervals: (max - min) / step };
}

export function compareEnergy(value: number, expenditure: number): { amount: number; icon: string; goalKey: string; formulaKey: string } {
    const delta = Math.round(value) - Math.round(expenditure);
    const direction = delta > 0 ? 'ABOVE' : delta < 0 ? 'BELOW' : 'EQUAL';
    return {
        amount: Math.abs(delta),
        icon: delta > 0 ? 'north_east' : delta < 0 ? 'south_west' : 'drag_handle',
        goalKey: `TDEE_CARD.GOAL_${direction}`,
        formulaKey: `TDEE_CARD.FORMULA_${direction}`,
    };
}

export function tdeePeriod(tracking: TdeeTracking | null | undefined, locale: string): string {
    if (tracking === null || tracking === undefined || tracking.nutritionDays.length === 0) {
        return '';
    }
    const end = parseCalendarDateUtc(tracking.endDate);
    if (end === null) {
        return '';
    }
    const start = new Date(end);
    start.setUTCDate(end.getUTCDate() - tracking.nutritionDays.length + 1);
    const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    return format.formatRange(start, end);
}

export function trackingProgress(tracking: TdeeTracking | null | undefined): TrackingProgress | null {
    if (
        tracking === null ||
        tracking === undefined ||
        tracking.nutritionDays.length === 0 ||
        tracking.nutritionDays.length !== tracking.weightCounts.length
    ) {
        return null;
    }
    const { nutritionDays, weightCounts, requiredWeightSpanDays, requiredNutritionDays, requiredWeightEntries } = tracking;
    const weightDays = weightCounts.map(count => count > 0);
    const span = weightDays.lastIndexOf(true) - weightDays.indexOf(true);
    const food = nutritionDays.filter(Boolean).length;
    const weight = weightCounts.reduce((sum, count) => sum + count, 0);
    return {
        foodLeft: Math.max(0, requiredNutritionDays - food),
        weightLeft: Math.max(0, requiredWeightEntries - weight),
        needsSpan: span < requiredWeightSpanDays,
        rows: [
            { id: 'food', icon: 'restaurant', label: 'TDEE_CARD.FOOD', count: food, required: requiredNutritionDays, days: nutritionDays },
            {
                id: 'weight',
                icon: 'monitor_weight',
                label: 'TDEE_CARD.WEIGHT',
                count: weight,
                required: requiredWeightEntries,
                days: weightDays,
            },
        ] as const,
    };
}

export function trackingUnit(count: number, locale: string, kind: 'food' | 'weight'): string {
    const plural = new Intl.PluralRules(locale).select(count);
    return `TDEE_CARD.${kind === 'food' ? 'DAYS' : 'ENTRIES'}.${plural.toUpperCase()}`;
}
