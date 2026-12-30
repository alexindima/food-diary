import type { Product } from '../../../../shared/models/product.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';

export const QUICK_MEAL_DEFAULT_ITEM_AMOUNT = 1;

export function resolveQuickProductAmount(product: Product, explicitAmount?: number | null): number {
    if (explicitAmount !== undefined && explicitAmount !== null) {
        return explicitAmount;
    }
    const options = [product.preferredPortionAmount, product.lastPortionAmount, product.defaultPortionAmount, product.baseAmount];
    return (
        options.find(value => typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= MAXIMUM_CONSUMED_QUANTITY) ??
        QUICK_MEAL_DEFAULT_ITEM_AMOUNT
    );
}
