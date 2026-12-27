import { MeasurementUnit } from '../../../shared/models/product.data';
import { isShoppingListAmountValid } from './shopping-list-amount.validation';

const UNITS = [
    { pattern: /^(?:г|гр|грамм(?:а|ы|ов)?|g|grams?)$/iu, unit: MeasurementUnit.G },
    { pattern: /^(?:кг|килограмм(?:а|ы|ов)?|kg|kilograms?)$/iu, unit: MeasurementUnit.G, scale: true },
    { pattern: /^(?:мл|миллилитр(?:а|ы|ов)?|ml|millilit(?:er|re)s?)$/iu, unit: MeasurementUnit.ML },
    { pattern: /^(?:л|литр(?:а|ы|ов)?|l|lit(?:er|re)s?)$/iu, unit: MeasurementUnit.ML, scale: true },
    { pattern: /^(?:шт|штук[аи]?|pcs?|pieces?)$/iu, unit: MeasurementUnit.PCS },
];

export function parseShoppingItemName(text: string): { name: string; amount: number; unit: MeasurementUnit } | null {
    const trimmed = text.trim();
    const suffix = /\s+([\d.,]+)\s*([a-zа-я]+)\.?$/iu.exec(trimmed);
    if (suffix === null) {
        return null;
    }

    const name = trimmed.slice(0, suffix.index);
    const [, value = '', label = ''] = suffix;
    const match = UNITS.find(entry => entry.pattern.test(label));
    if (match === undefined || /[№#]$/u.test(name) || !/^(?:\d+|\d+[.,]\d+)$/u.test(value)) {
        return null;
    }

    // Shift the decimal before parsing so 1.001 kg becomes exactly 1001 g.
    const decimal = value.replace(',', '.');
    const amount = Number(match.scale === true ? `${decimal}e3` : decimal);
    return isShoppingListAmountValid(amount) ? { name, amount, unit: match.unit } : null;
}
