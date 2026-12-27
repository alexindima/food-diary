import type { MeasurementUnit } from '../../../shared/models/product.data';
import type { ShoppingListItemId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../shared/models/shopping-list.data';

export type ShoppingListItemFormModel = {
    name: string;
    amount: number | null;
    unit: MeasurementUnit | null;
    category: string | null;
    note: string | null;
};

// Preserve a new row's identity when the API assigns its permanent item ID.
export type ShoppingListRow = ShoppingListItem & { clientId?: ShoppingListItemId };

export type ShoppingListItemViewModel = {
    quantity: string;
    unitLabel: string | undefined;
    detail: string;
} & ShoppingListRow;
