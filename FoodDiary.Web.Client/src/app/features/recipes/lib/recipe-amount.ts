import { MeasurementUnit } from '../../../shared/models/product.data';

const MAX_AMOUNT = 1_000_000;
const AMOUNT_UNITS = new Map<string, MeasurementUnit>([
    ['g', MeasurementUnit.G],
    ['г', MeasurementUnit.G],
    ['ml', MeasurementUnit.ML],
    ['мл', MeasurementUnit.ML],
    ['pc', MeasurementUnit.PCS],
    ['pcs', MeasurementUnit.PCS],
    ['шт', MeasurementUnit.PCS],
    ['шт.', MeasurementUnit.PCS],
]);

/** Only an unambiguous amount and unit can replace an ingredient's free-text quantity. */
export function parseRecipeAmount(text: string): { amount: number; unit: MeasurementUnit } | null {
    const parts = /^([\d.,]+)\s*([a-zа-я.]+)$/iu.exec(text.trim());
    const amount = Number(parts?.[1]?.replace(',', '.'));
    const unit = AMOUNT_UNITS.get(parts?.[2]?.toLowerCase() ?? '');
    return unit !== undefined && amount > 0 && amount <= MAX_AMOUNT ? { amount, unit } : null;
}
