import type { MeasurementUnit, Product } from '../../../models/product.data';
import type { Recipe } from '../../../models/recipe.data';

export type ItemSelection =
    | { type: 'Product'; product: Product; amount?: number }
    | { type: 'Recipe'; recipe: Recipe; amount?: number }
    | { type: 'Text'; name: string };

/** Product amounts use the product's base unit. Recipe amounts are servings. */
export type PickedFood = Exclude<ItemSelection, { type: 'Text' }> & { amount: number };
export type ItemSelectResult = ItemSelection | { type: 'Multiple'; items: PickedFood[] };

export type ItemSelectDialogData = {
    allowText?: boolean;
    initialTab?: 'Product' | 'Recipe';
    lockInitialTab?: boolean;
    excludedRecipeId?: string | null;
    multiple?: boolean;
    contextName?: string;
    initialQuery?: string;
    requiredUnit?: MeasurementUnit;
    initialAmount?: number;
    initialProductUnit?: MeasurementUnit;
    initialRecipeId?: string;
    blockedProductIds?: readonly string[];
    occupiedRecipe?: { id: string; name: string };
    maxItems?: number;
    maxAmount?: number;
    plan?: boolean;
    hideAmount?: boolean;
};
