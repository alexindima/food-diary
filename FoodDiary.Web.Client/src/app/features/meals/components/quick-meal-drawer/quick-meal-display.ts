import { resolveProductImageUrl } from '../../../../shared/lib/product-image.util';
import { normalizeProductType } from '../../../../shared/lib/product-type.utils';
import { resolveRecipeImageUrl } from '../../../../shared/lib/recipe-image.util';
import { ProductType } from '../../../../shared/models/product.data';
import type { QuickMealItem } from '../../lib/quick/quick-meal.service';

export function quickMealImage(item: QuickMealItem): string {
    const url =
        item.type === 'product'
            ? resolveProductImageUrl(item.product.imageUrl, normalizeProductType(item.product.productType) ?? ProductType.Unknown)
            : resolveRecipeImageUrl(item.recipe.imageUrl);
    return url ?? 'assets/images/stubs/receipt.png';
}

export const QUICK_MACROS = [
    { key: 'proteins', label: 'MEAL_CARD.PROTEINS', short: 'QUICK_MEAL.PROTEIN', icon: 'fitness_center', factor: 4 },
    { key: 'fats', label: 'MEAL_CARD.FATS', short: 'QUICK_MEAL.FAT', icon: 'water_drop', factor: 9 },
    { key: 'carbs', label: 'MEAL_CARD.CARBS', short: 'QUICK_MEAL.CARB', icon: 'grass', factor: 4 },
] as const;
