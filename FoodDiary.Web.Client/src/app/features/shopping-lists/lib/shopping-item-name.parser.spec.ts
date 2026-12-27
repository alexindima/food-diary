import { describe, expect, it } from 'vitest';

import { MeasurementUnit } from '../../../shared/models/product.data';
import { parseShoppingItemName } from './shopping-item-name.parser';

describe('parseShoppingItemName', () => {
    it.each([
        { text: '  Молоко 3,2%  1,5 л  ', name: 'Молоко 3,2%', amount: 1500, unit: MeasurementUnit.ML },
        { text: 'Сыр 250г', name: 'Сыр', amount: 250, unit: MeasurementUnit.G },
        { text: 'Мука № 2 1.001 КГ', name: 'Мука № 2', amount: 1001, unit: MeasurementUnit.G },
        { text: 'Соль 2 грамма', name: 'Соль', amount: 2, unit: MeasurementUnit.G },
        { text: 'Яйца 10 шт.', name: 'Яйца', amount: 10, unit: MeasurementUnit.PCS },
        { text: 'Яблоки 3 штуки', name: 'Яблоки', amount: 3, unit: MeasurementUnit.PCS },
        { text: 'Сливки 75\u00A0мл', name: 'Сливки', amount: 75, unit: MeasurementUnit.ML },
        { text: 'Water 1000 litres', name: 'Water', amount: 1_000_000, unit: MeasurementUnit.ML },
        { text: 'Cream 0.5L', name: 'Cream', amount: 500, unit: MeasurementUnit.ML },
        { text: 'Eggs 6 pcs', name: 'Eggs', amount: 6, unit: MeasurementUnit.PCS },
        { text: 'Flour 0.25 kg', name: 'Flour', amount: 250, unit: MeasurementUnit.G },
    ])('parses the final quantity in $text', ({ text, ...expected }) => {
        expect(parseShoppingItemName(text)).toEqual(expected);
    });

    it.each([
        '',
        '2 кг',
        'Молоко 3,2%',
        'Мука № 2',
        'Мука № 2 г',
        'Мука 2',
        'Вода 2 бутылки',
        'Яйца 6 шт крупные',
        'Bread 0 g',
        'Milk -2 l',
        'Milk 1,2,3 l',
        'Milk 1000.001 l',
        'Sugar 1000001g',
    ])('leaves ambiguous or invalid input unchanged for %s', text => {
        expect(parseShoppingItemName(text)).toBeNull();
    });
});
