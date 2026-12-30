import { CARB_CALORIES_PER_GRAM, FAT_CALORIES_PER_GRAM, PROTEIN_CALORIES_PER_GRAM } from '../../../../../shared/lib/nutrition.constants';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import { getProductMaxAmountForUnit, PRODUCT_MIN_AMOUNT } from '../../../lib/product-manage.constants';
import { getDefaultProductBaseAmount } from '../product-manage-lib/product-manage-form.mapper';
import type { NutritionMode, ProductFormValues } from '../product-manage-lib/product-manage-form.types';

const PORTION_STEP = 5;
const AMOUNT_PRECISION = 1000;

type PortionPreview = {
    amount: number | null;
    unit: MeasurementUnit;
    calories: number | null;
    macros: Array<{ key: string; label: string; amount: number | null; factor: number }>;
    less: number | null;
    more: number | null;
};

export function productPortionPreview(form: ProductFormValues, mode: NutritionMode): PortionPreview {
    const unit = form.baseUnit;
    const amount = form.defaultPortionAmount;
    const maximum = getProductMaxAmountForUnit(unit);
    const valid = Number.isFinite(amount) && amount >= PRODUCT_MIN_AMOUNT && amount <= maximum;
    const step = unit === MeasurementUnit.PCS ? 1 : PORTION_STEP;
    const factor = valid && mode === 'base' ? amount / getDefaultProductBaseAmount(unit) : 1;
    const scale = (value: number | null): number | null =>
        valid && value !== null && Number.isFinite(value) && value >= 0 ? value * factor : null;
    const shift = (delta: number): number => (valid ? Math.round((amount + delta) * AMOUNT_PRECISION) / AMOUNT_PRECISION : 0);
    const macros = [
        {
            key: 'proteins',
            label: 'NUTRITION_EDITOR.FIELD_LABELS.PROTEINS',
            amount: scale(form.proteinsPerBase),
            factor: PROTEIN_CALORIES_PER_GRAM,
        },
        { key: 'fats', label: 'NUTRITION_EDITOR.FIELD_LABELS.FATS', amount: scale(form.fatsPerBase), factor: FAT_CALORIES_PER_GRAM },
        { key: 'carbs', label: 'NUTRITION_EDITOR.FIELD_LABELS.CARBS', amount: scale(form.carbsPerBase), factor: CARB_CALORIES_PER_GRAM },
    ];
    return {
        amount: valid ? amount : null,
        unit,
        calories: scale(form.caloriesPerBase),
        macros,
        less: shift(-step) >= PRODUCT_MIN_AMOUNT ? shift(-step) : null,
        more: valid && shift(step) <= maximum ? shift(step) : null,
    };
}
