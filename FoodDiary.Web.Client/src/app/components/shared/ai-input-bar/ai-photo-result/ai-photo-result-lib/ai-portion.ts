import { alignAiPhotoNutrition, normalizeAiPhotoUnit, scaleAiPortion, sumAiNutrition } from '../../../../../shared/lib/ai-photo-edit.utils';
import type {
    FoodClarificationOption,
    FoodNutritionItem,
    FoodNutritionResponse,
    FoodVisionItem,
} from '../../../../../shared/models/ai.data';
import type { AiPhotoEditApplied } from './ai-photo-result.types';

const precision = 1000;
export const maxPortion = 99_999;
export function portionAmount(value: number): number {
    return Math.max(1 / precision, Math.round(value * precision) / precision);
}

export function resizeMeal(
    items: FoodVisionItem[],
    nutrition: FoodNutritionResponse,
    amount: (item: FoodVisionItem, index: number) => number,
): AiPhotoEditApplied | null {
    const changes = items.map((item, index) => ({ ...item, amount: amount(item, index) }));
    const portions: FoodNutritionItem[] = [];
    for (const row of alignAiPhotoNutrition(items, nutrition)) {
        const next = changes[row.index];
        if (next === undefined || row.nutrition === null || next.amount <= 0 || next.amount > maxPortion || !Number.isFinite(next.amount)) {
            return null;
        }
        portions.push(scaleAiPortion(row.nutrition, next.amount));
    }
    return { items: changes, nutrition: sumAiNutrition(portions, nutrition.notes) };
}

function choiceEstimate(choice: FoodClarificationOption, amount: number): FoodNutritionItem | null {
    const estimate = choice.nutrition;
    if (
        estimate === null ||
        estimate === undefined ||
        estimate.amount <= 0 ||
        normalizeAiPhotoUnit(estimate.unit) !== normalizeAiPhotoUnit(choice.unit)
    ) {
        return null;
    }
    return { ...scaleAiPortion(estimate, amount), name: choice.nameEn, unit: choice.unit };
}

function choiceAmount(original: FoodVisionItem, choice: FoodClarificationOption, portion: number): number {
    return choice.action === 'replace' && normalizeAiPhotoUnit(original.unit) === normalizeAiPhotoUnit(choice.unit)
        ? original.amount
        : portionAmount(choice.amount * portion);
}

export function answerQuestion(
    items: FoodVisionItem[],
    nutrition: FoodNutritionResponse,
    {
        itemIndex,
        choice,
        portion,
        previousAddition,
    }: { itemIndex: number; choice: FoodClarificationOption; portion: number; previousAddition: number | undefined },
): AiPhotoEditApplied | null {
    const original = items[itemIndex];
    if (original === undefined) {
        return null;
    }
    const adding = choice.action === 'add';
    const index = adding ? (previousAddition ?? items.length) : itemIndex;
    const changed = [...items];
    const rows = alignAiPhotoNutrition(items, nutrition).sort((a, b) => a.index - b.index);
    const amounts = rows.flatMap(row => (row.nutrition !== null ? [row.nutrition] : []));
    if (amounts.length !== items.length) {
        return null;
    }
    if (adding && choice.amount === 0) {
        if (previousAddition !== undefined) {
            changed.splice(index, 1);
            amounts.splice(index, 1);
        }
    } else {
        const amount = choiceAmount(original, choice, portion);
        changed[index] = {
            ...(adding ? { confidence: 1 } : original),
            nameEn: choice.nameEn,
            nameLocal: choice.nameLocal,
            amount,
            unit: choice.unit,
        };
        const estimate = choiceEstimate(choice, amount);
        if (estimate === null) {
            return { items: changed, nutrition: null };
        }
        amounts[index] = estimate;
    }
    return { items: changed, nutrition: sumAiNutrition(amounts, nutrition.notes) };
}
