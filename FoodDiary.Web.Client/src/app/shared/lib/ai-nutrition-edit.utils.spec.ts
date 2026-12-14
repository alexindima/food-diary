import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../testing/required-item';
import type { FoodNutritionResponse } from '../models/ai.data';
import { normalizeAiNutritionItemName, recalculateEditedAiNutrition } from './ai-nutrition-edit.utils';

const SOURCE_AMOUNT = 100;
const EDITED_AMOUNT = 150;

const nutrition: FoodNutritionResponse = {
    calories: 100,
    protein: 10,
    fat: 5,
    carbs: 20,
    fiber: 2,
    alcohol: 0,
    notes: 'base',
    items: [
        {
            name: 'Apple',
            amount: SOURCE_AMOUNT,
            unit: 'g',
            calories: 100,
            protein: 10,
            fat: 5,
            carbs: 20,
            fiber: 2,
            alcohol: 0,
        },
    ],
};

describe('ai nutrition edit utils', () => {
    it('should normalize item names for matching', () => {
        expect(normalizeAiNutritionItemName(' Apple ')).toBe('apple');
        expect(normalizeAiNutritionItemName(null)).toBe('');
    });

    it('should recalculate nutrition proportionally after amount changes', () => {
        const result = recalculateEditedAiNutrition(
            nutrition,
            [{ id: '1', name: 'Apple', nameEn: 'Apple', amount: SOURCE_AMOUNT, unit: 'g' }],
            [{ id: '1', name: 'Apple', nameEn: 'Apple', amount: EDITED_AMOUNT, unit: 'g' }],
        );

        expect(result).toEqual({
            calories: 150,
            protein: 15,
            fat: 7.5,
            carbs: 30,
            fiber: 3,
            alcohol: 0,
            notes: 'base',
            items: [
                {
                    name: 'Apple',
                    amount: EDITED_AMOUNT,
                    unit: 'g',
                    calories: 150,
                    protein: 15,
                    fat: 7.5,
                    carbs: 30,
                    fiber: 3,
                    alcohol: 0,
                },
            ],
        });
    });

    it('should return null when edited item cannot be matched to original nutrition', () => {
        const result = recalculateEditedAiNutrition(
            nutrition,
            [{ id: '1', name: 'Unknown', amount: SOURCE_AMOUNT, unit: 'g' }],
            [{ id: '1', name: 'Unknown', amount: EDITED_AMOUNT, unit: 'g' }],
        );

        expect(result).toBeNull();
    });
});

describe('localized AI nutrition edits', () => {
    it.each(['Apple', 'Яблоко', ' ЯБЛОКО '])('matches stored nutrition under %s and preserves all macros', name => {
        const source = { id: '1', name: 'Яблоко', nameEn: 'Apple', amount: SOURCE_AMOUNT, unit: 'g' };
        const result = recalculateEditedAiNutrition(
            { ...nutrition, items: [{ ...requiredItem(nutrition.items, 0), name }] },
            [source],
            [{ ...source, amount: EDITED_AMOUNT }],
        );
        expect(result).toEqual(expect.objectContaining({ calories: 150, protein: 15, fat: 7.5, carbs: 30, fiber: 3, alcohol: 0 }));
    });
    it('returns null before nutrition is available', () => {
        expect(recalculateEditedAiNutrition(null, [], [])).toBeNull();
    });
    it('clears totals when all recognized items were removed', () => {
        expect(recalculateEditedAiNutrition(nutrition, [], [])).toEqual({
            calories: 0,
            protein: 0,
            fat: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
            items: [],
            notes: 'base',
        });
    });

    it('scales the remaining portion using its own baseline after another same-named row is removed', () => {
        const portion = { id: 'remaining', name: 'Яблоко', nameEn: 'Apple', amount: EDITED_AMOUNT, unit: 'g' };
        const removed = { ...portion, id: 'removed', amount: SOURCE_AMOUNT };
        const ratio = EDITED_AMOUNT / SOURCE_AMOUNT;
        const original = requiredItem(nutrition.items, 0);
        const larger = {
            ...original,
            name: 'Яблоко',
            amount: EDITED_AMOUNT,
            unit: 'grams',
            calories: original.calories * ratio,
            protein: original.protein * ratio,
            fat: original.fat * ratio,
            carbs: original.carbs * ratio,
            fiber: original.fiber * ratio,
        };
        const updated = recalculateEditedAiNutrition(
            { ...nutrition, items: [larger, original] },
            [removed, portion],
            [{ ...portion, amount: SOURCE_AMOUNT }],
        );

        expect(updated).toEqual({
            ...nutrition,
            items: [{ ...original, name: portion.name }],
        });
    });

    it('keeps a saved rejected row from claiming an accepted portion with the same name and amount', () => {
        const accepted = { id: 'accepted', name: 'Apple', amount: SOURCE_AMOUNT, unit: 'g' };
        const rejected = { ...accepted, id: 'rejected', resolution: 'Rejected' as const };

        const result = recalculateEditedAiNutrition(nutrition, [rejected, accepted], [{ ...accepted, amount: EDITED_AMOUNT }]);

        expect(result?.items).toEqual([expect.objectContaining({ amount: EDITED_AMOUNT, calories: EDITED_AMOUNT, protein: 15 })]);
    });

    it('uses the resolved nutrition for an added portion with no previous amount', () => {
        const original = { id: 'original', name: 'Apple', amount: SOURCE_AMOUNT, unit: 'g' };
        const addedAmount = 40;
        const added = { id: 'added', name: 'Banana', amount: addedAmount, unit: 'g' };
        const resolved = { ...requiredItem(nutrition.items, 0), name: added.name, amount: addedAmount, calories: 35, protein: 0.4 };
        const result = recalculateEditedAiNutrition(
            { ...nutrition, items: [requiredItem(nutrition.items, 0), resolved] },
            [original],
            [{ ...original, amount: EDITED_AMOUNT }, added],
        );

        expect(result?.items).toEqual([expect.objectContaining({ name: 'Apple', amount: EDITED_AMOUNT, calories: 150 }), resolved]);
        expect(result).toMatchObject({ calories: 185 });
    });
});
