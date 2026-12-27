import { buildProductTypeTranslationKey, normalizeProductType } from '../../../shared/lib/product-type.utils';
import { ProductType } from '../../../shared/models/product.data';
import type { ShoppingListItemViewModel } from './shopping-list-form.types';
import { shoppingListCategoryLabel, type ShoppingListTranslateFn } from './shopping-list-item.mapper';

type Department = {
    key: string;
    label: string;
    icon: string;
    items: ShoppingListItemViewModel[];
};

const DEPARTMENT_ICONS: Record<ProductType, string> = {
    [ProductType.Unknown]: 'category',
    [ProductType.Meat]: 'lunch_dining',
    [ProductType.Fruit]: 'apple',
    [ProductType.Vegetable]: 'eco',
    [ProductType.Cheese]: 'restaurant',
    [ProductType.Dairy]: 'egg',
    [ProductType.Seafood]: 'water',
    [ProductType.Grain]: 'grain',
    [ProductType.Beverage]: 'coffee',
    [ProductType.Dessert]: 'cookie',
    [ProductType.Other]: 'inventory_2',
};

export function groupShoppingItems(items: readonly ShoppingListItemViewModel[], translate: ShoppingListTranslateFn): Department[] {
    const departments = new Map<string, Department>();
    const localizedTypes = new Map(
        Object.values(ProductType).map(type => [translate(buildProductTypeTranslationKey(type)).toLowerCase(), type]),
    );
    for (const item of items) {
        const category = departmentName(item);
        const label = shoppingListCategoryLabel(category, item.productId, translate).replaceAll(/\s+/gu, ' ');
        // Keep a linked department's DOM identity when its translated label changes.
        const type = normalizeProductType(category) ?? localizedTypes.get(label.toLowerCase());
        const key = (type ?? label).toLowerCase();
        let group = departments.get(key);
        if (group === undefined) {
            group = {
                key,
                label: label.length > 0 ? label : translate('SHOPPING_LIST.UNCATEGORIZED'),
                icon: DEPARTMENT_ICONS[type ?? ProductType.Unknown],
                items: [],
            };
            departments.set(key, group);
        }
        group.items.push(item);
    }

    // Keep first appearance order, with uncategorized rows together at the end.
    const other = departments.get('');
    if (other !== undefined) {
        departments.delete('');
        departments.set('', other);
    }
    return [...departments.values()];
}

function departmentName(item: ShoppingListItemViewModel): string {
    const category = item.category?.trim() ?? '';
    return category.length > 0 ? category : (item.aisle?.trim() ?? '');
}
