import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../testing/required-item';
import type { FoodNutritionResponse, FoodVisionItem } from '../models/ai.data';
import {
    type AiEditableFoodItem,
    aiEditableItemError,
    buildAiEditableItems,
    createEmptyAiEditableItem,
    normalizeAiEditableItems,
    reconcileAiNutrition,
    requiresAiNutritionRecalculation,
    resolveAiPhotoUnitKey,
    updateAiEditableItem,
} from './ai-photo-edit.utils';

const SOURCE_AMOUNT = 100;
const UPDATED_AMOUNT = '125';
const UPDATED_AMOUNT_VALUE = 125;

const resultItem: FoodVisionItem = {
    nameEn: ' Apple ',
    nameLocal: ' Яблоко ',
    amount: SOURCE_AMOUNT,
    unit: 'g',
    confidence: 1,
};

const nutrition: FoodNutritionResponse = {
    calories: 100,
    protein: 1,
    fat: 0,
    carbs: 20,
    fiber: 2,
    alcohol: 0,
    items: [
        {
            name: 'Banana',
            amount: SOURCE_AMOUNT,
            unit: 'g',
            calories: 100,
            protein: 1,
            fat: 0,
            carbs: 20,
            fiber: 2,
            alcohol: 0,
        },
    ],
};

function createEditableItem(overrides: Partial<AiEditableFoodItem> = {}): AiEditableFoodItem {
    return {
        id: 'item-1',
        name: 'Apple',
        nameEn: 'Apple',
        nameLocal: null,
        amount: SOURCE_AMOUNT,
        unit: 'g',
        confidence: 1,
        resolution: 'Accepted',
        ...overrides,
    };
}

describe('reviewed serving alignment', () => {
    it('refuses invalid macros and leaves an empty result empty without estimates', () => {
        const invalid = { ...requiredItem(nutrition.items, 0), name: 'Apple', calories: -1 };
        expect(reconcileAiNutrition([resultItem], { ...nutrition, items: [invalid] })).toBeNull();
        expect(buildAiEditableItems([], null, () => 'unused')).toEqual([]);
    });
    it('reserves the exact portion before rescaling the remaining same-named estimate', () => {
        const apple = { ...requiredItem(nutrition.items, 0), name: 'Apple' };
        const adjusted = reconcileAiNutrition([resultItem, { ...resultItem, amount: 120 }], {
            ...nutrition,
            items: [{ ...apple, amount: 60, calories: 30 }, apple],
        });
        expect(adjusted).toMatchObject({
            calories: 160,
            items: [
                { amount: 120, calories: 60 },
                { amount: 100, calories: 100 },
            ],
        });
    });
    it('rejects ambiguous estimates instead of assigning calories to the wrong serving', () => {
        const apple = { ...requiredItem(nutrition.items, 0), name: 'Apple' };
        expect(
            reconcileAiNutrition([resultItem, { ...resultItem, amount: 120 }], {
                ...nutrition,
                items: [
                    { ...apple, amount: 60 },
                    { ...apple, amount: 70 },
                ],
            }),
        ).toBeNull();
    });
});

describe('ai photo edit utils', () => {
    it.each(['pcs', 'item', 'items', 'piece', 'шт', 'шт.'])('opens %s as pieces without invalidating unchanged nutrition', unit => {
        const items = buildAiEditableItems([{ ...resultItem, unit, amount: 2 }], null, () => 'eggs');
        expect(items[0]?.unit).toBe('pcs');
        expect(resolveAiPhotoUnitKey(unit)).toBe('GENERAL.UNITS.PCS');
        expect(requiresAiNutritionRecalculation(items, items)).toBe(false);
    });
    it('preserves unsupported units and does not equate litres with millilitres', () => {
        const items = buildAiEditableItems([{ ...resultItem, unit: 'bowl' }], null, () => 'soup');
        expect(items[0]?.unit).toBe('bowl');
        expect(resolveAiPhotoUnitKey('l')).toBeNull();
        expect(
            requiresAiNutritionRecalculation(
                items,
                items.map(item => ({ ...item, unit: 'g' })),
            ),
        ).toBe(true);
    });
    it('builds trimmed editable items from vision results', () => {
        const items = buildAiEditableItems([resultItem], null, () => 'item-1');

        expect(items).toEqual([
            {
                id: 'item-1',
                name: 'Яблоко',
                nameEn: 'Apple',
                nameLocal: 'Яблоко',
                amount: SOURCE_AMOUNT,
                unit: 'g',
                confidence: 1,
                resolution: 'Accepted',
            },
        ]);
    });

    it('falls back to nutrition items when vision results are empty', () => {
        const items = buildAiEditableItems([], nutrition, () => 'item-1');

        expect(items[0]).toMatchObject({ name: 'Banana', nameEn: 'Banana', amount: SOURCE_AMOUNT });
    });

    it('normalizes editable items to food vision items', () => {
        const items = normalizeAiEditableItems([createEditableItem({ name: 'Pear', nameEn: '', nameLocal: ' Pear ' })]);

        expect(items).toEqual([{ nameEn: 'Pear', nameLocal: 'Pear', amount: SOURCE_AMOUNT, unit: 'g', confidence: 1 }]);
    });

    it('requires AI recalculation for added, renamed, or re-unitized items only', () => {
        const source = [createEditableItem()];

        expect(requiresAiNutritionRecalculation(source, [createEditableItem({ amount: 150 })])).toBe(false);
        expect(requiresAiNutritionRecalculation(source, [createEditableItem({ name: 'Pear' })])).toBe(true);
        expect(requiresAiNutritionRecalculation(source, [createEditableItem({ unit: 'ml' })])).toBe(true);
        expect(requiresAiNutritionRecalculation(source, [createEditableItem(), createEditableItem({ id: 'new' })])).toBe(true);
    });

    it('updates editable item fields immutably', () => {
        const source = [createEditableItem()];

        expect(updateAiEditableItem(source, 0, 'amount', UPDATED_AMOUNT)[0]?.amount).toBe(UPDATED_AMOUNT_VALUE);
        expect(updateAiEditableItem(source, 0, 'unit', 'ml')[0]?.unit).toBe('ml');
        expect(updateAiEditableItem(source, 0, 'resolution', 'Rejected')[0]?.resolution).toBe('Rejected');
        expect(updateAiEditableItem(source, 0, 'name', 'Pear')[0]).toMatchObject({ name: 'Pear', nameEn: 'Pear', nameLocal: 'Pear' });
    });

    it('creates empty editable items with the requested unit', () => {
        expect(createEmptyAiEditableItem(() => 'new-id', 'pcs')).toEqual({
            id: 'new-id',
            name: '',
            nameEn: '',
            nameLocal: '',
            amount: 0,
            unit: 'pcs',
            confidence: 1,
            resolution: 'Accepted',
        });
    });

    it('resolves supported unit translation keys', () => {
        expect(resolveAiPhotoUnitKey(null)).toBeNull();
        expect(resolveAiPhotoUnitKey(' grams ')).toBe('GENERAL.UNITS.G');
        expect(resolveAiPhotoUnitKey('ML')).toBe('GENERAL.UNITS.ML');
        expect(resolveAiPhotoUnitKey('piece')).toBe('GENERAL.UNITS.PCS');
        expect(resolveAiPhotoUnitKey('unknown')).toBeNull();
    });
});

it('keeps the current ingredient resolution when an unsupported value is supplied', () => {
    const ingredient = createEditableItem({ resolution: 'Rejected' });
    const otherIngredient = createEditableItem({ id: 'item-2', name: 'Pear' });

    const items = [ingredient, otherIngredient];

    const updated = updateAiEditableItem(items, 0, 'resolution', 'Archived');

    expect(updated).toEqual(items);
    expect(updated[0]?.resolution).toBe('Rejected');
});

it('requires a nonblank unit before a named and measured draft item can be applied', () => {
    const incomplete = createEditableItem({ unit: ' ' });
    expect(aiEditableItemError(incomplete)).toBe('unit');

    const corrected = requiredItem(updateAiEditableItem([incomplete], 0, 'unit', 'ml'), 0);

    expect(aiEditableItemError(corrected)).toBeNull();
    expect(normalizeAiEditableItems([corrected])).toEqual([
        { nameEn: incomplete.nameEn, nameLocal: null, amount: SOURCE_AMOUNT, unit: 'ml', confidence: 1 },
    ]);
});
