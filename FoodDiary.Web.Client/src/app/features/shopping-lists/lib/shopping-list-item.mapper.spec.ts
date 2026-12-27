import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../shared/models/shopping-list.data';
import {
    buildShoppingListItemViewModels,
    buildShoppingListUnitOptions,
    formatShoppingListItemMeta,
    mapShoppingListItemToDto,
    normalizeShoppingListAmount,
    normalizeShoppingListUnit,
    rebuildShoppingListSortOrder,
    shoppingListCategoryLabel,
} from './shopping-list-item.mapper';

const ITEM: ShoppingListItem = {
    id: entityId<'shopping-list-item'>('item-1'),
    shoppingListId: entityId<'shopping-list'>('list-1'),
    productId: entityId<'product'>('product-1'),
    name: 'Milk',
    amount: 2,
    unit: MeasurementUnit.ML,
    category: 'Dairy',
    aisle: 'Dairy',
    note: null,
    isChecked: false,
    checkedOnUtc: null,
    sources: [],
    sortOrder: 5,
};
const VALID_DECIMAL_AMOUNT = 1.5;

const translate = (key: string): string => (key === 'GENERAL.UNITS.ML' ? 'ml' : key);

describe('shopping-list-item.mapper', () => {
    it('should build localized unit options', () => {
        const options = buildShoppingListUnitOptions(translate);

        expect(options).toContainEqual({ value: MeasurementUnit.ML, label: 'ml' });
    });

    it('should format item meta with amount, localized unit and category', () => {
        expect(formatShoppingListItemMeta(ITEM, translate)).toBe('2 ml - Dairy');
    });

    it.each([
        ['ru', '2,51234 ml'],
        ['en', '2.51234 ml'],
    ])('formats fractional amounts in %s without discarding their precision', (language, expected) => {
        const item = { ...ITEM, amount: 2.51234, category: null };
        expect(formatShoppingListItemMeta(item, translate, language)).toBe(expected);
        expect(requiredItem(buildShoppingListItemViewModels([item], translate, language), 0).quantity).toBe(expected);
    });

    it('preserves custom and missing units when normalizing persisted values', () => {
        expect(normalizeShoppingListUnit('pack')).toBe('pack');
        expect(normalizeShoppingListUnit(null)).toBeNull();
        expect(normalizeShoppingListUnit(undefined)).toBeNull();
    });

    it('should fall back to raw unit when translation is missing', () => {
        const item: ShoppingListItem = { ...ITEM, unit: 'pack' };

        expect(formatShoppingListItemMeta(item, translate)).toBe('2 pack - Dairy');
    });

    it.each(['Ml', 'ml', ' ML '])('localizes persisted unit %s regardless of casing', unit => {
        const translateRu = (key: string): string => (key === 'GENERAL.UNITS.ML' ? 'мл' : key);
        const item = { ...ITEM, amount: 555, unit, category: null };
        expect(requiredItem(buildShoppingListItemViewModels([item], translateRu), 0).quantity).toBe('555 мл');
        expect(requiredItem(buildShoppingListItemViewModels([item], translate), 0).quantity).toBe('555 ml');
    });

    it('leaves the department out of the item caption', () => {
        expect(buildShoppingListItemViewModels([ITEM], translate)).toEqual([{ ...ITEM, quantity: '2 ml', unitLabel: 'ml', detail: '' }]);
    });

    it('combines a note and the first source with a localized count of further sources', () => {
        const sources = ['Salad', 'Sauce', 'Toast'].map(label => ({ id: label, sourceType: 'Recipe', label, amount: 2 }));
        const [row] = buildShoppingListItemViewModels([{ ...ITEM, note: 'Fresh', sources }], (key, params) =>
            key === 'SHOPPING_LIST.MORE_SOURCES' ? `${params?.count} more` : translate(key),
        );
        expect(row?.detail).toBe('Fresh · Salad · 2 more');
    });

    it('puts known text quantities on the right but retains freeform notes as details', () => {
        const [text, note] = buildShoppingListItemViewModels(
            [
                { ...ITEM, amount: null, category: null, note: 'по вкусу' },
                { ...ITEM, amount: null, category: null, note: 'Купить на рынке' },
            ],
            translate,
        );
        expect(text).toMatchObject({ quantity: 'по вкусу', detail: '' });
        expect(note).toMatchObject({ quantity: '', detail: 'Купить на рынке' });
    });
});

describe('shopping list item DTOs', () => {
    it('should rebuild sort order from item positions', () => {
        expect(
            rebuildShoppingListSortOrder([
                { ...ITEM, id: entityId<'shopping-list-item'>('a') },
                { ...ITEM, id: entityId<'shopping-list-item'>('b') },
            ]).map(item => item.sortOrder),
        ).toEqual([1, 2]);
    });

    it('should normalize non-positive or invalid amounts to null', () => {
        expect(normalizeShoppingListAmount(null)).toBeNull();
        expect(normalizeShoppingListAmount(0)).toBeNull();
        expect(normalizeShoppingListAmount(Number.NaN)).toBeNull();
        expect(normalizeShoppingListAmount(VALID_DECIMAL_AMOUNT)).toBe(VALID_DECIMAL_AMOUNT);
    });

    it('should map item to update dto with rebuilt sort order', () => {
        expect(mapShoppingListItemToDto(ITEM, 0)).toEqual({
            id: 'item-1',
            productId: 'product-1',
            name: 'Milk',
            amount: 2,
            unit: MeasurementUnit.ML,
            category: 'Dairy',
            aisle: 'Dairy',
            note: null,
            isChecked: false,
            checkedOnUtc: null,
            sortOrder: 1,
        });
    });
});

describe('shopping category provenance', () => {
    it('localizes linked category codes but retains freeform category names', () => {
        const translateRu = (): string => 'Прочее';
        expect(shoppingListCategoryLabel('Other', ITEM.productId, translateRu)).toBe('Прочее');
        expect(shoppingListCategoryLabel('Other', null, translateRu)).toBe('Other');
        expect(shoppingListCategoryLabel('На рынке', ITEM.productId, translateRu)).toBe('На рынке');
    });
});
