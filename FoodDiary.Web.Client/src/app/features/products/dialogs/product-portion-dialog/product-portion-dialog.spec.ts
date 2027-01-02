import { describe, expect, it } from 'vitest';

import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { portionPresets } from './product-portion-dialog';
const product: Product = {
    id: entityId<'product'>('product'),
    name: 'Milk',
    baseAmount: 250,
    baseUnit: MeasurementUnit.ML,
    defaultPortionAmount: 125,
    caloriesPerBase: 100,
    proteinsPerBase: 8,
    fatsPerBase: 4,
    carbsPerBase: 0,
    fiberPerBase: 0,
    unknownNutrients: ['fiberPerBase'],
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 90,
    qualityGrade: 'green',
};

const preferred = 150;
const last = 170;
const fallback = 100;
const tiny = 0.005;
const half = 0.5;

describe('Product portion choices', () => {
    it('orders favorite, recent and standard portions, even for a product outside recent results', () => {
        expect(portionPresets({ ...product, preferredPortionAmount: 150, lastPortionAmount: 170 }).map(p => p.value)).toEqual([
            preferred,
            last,
            product.defaultPortionAmount,
        ]);
    });
    it('avoids duplicate choices and rejects invalid stored quantities', () => {
        const choices = portionPresets({ ...product, lastPortionAmount: 125, preferredPortionAmount: 125 });
        expect(choices.map(p => p.value)).toEqual([product.defaultPortionAmount, product.baseAmount, fallback]);
        expect(choices[0]?.label).toBe('PRODUCT_PORTION.MINE');
        expect(portionPresets({ ...product, lastPortionAmount: NaN, preferredPortionAmount: Infinity })[0]?.value).toBe(
            product.defaultPortionAmount,
        );
    });
    it('uses fractional pieces and preserves amounts below 0.01 without offering gram presets', () => {
        expect(
            portionPresets({
                ...product,
                baseUnit: MeasurementUnit.PCS,
                baseAmount: 1,
                defaultPortionAmount: 1,
                lastPortionAmount: 0.005,
            }).map(p => p.value),
        ).toEqual([tiny, 1, half]);
    });
});
