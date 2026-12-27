import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { isMeasurementUnit } from '../../../shared/lib/measurement-unit.utils';
import { buildProductTypeTranslationKey, normalizeProductType } from '../../../shared/lib/product-type.utils';
import { MeasurementUnit } from '../../../shared/models/product.data';
import type { ShoppingListItem, ShoppingListItemDto } from '../../../shared/models/shopping-list.data';
import type { ShoppingListItemViewModel } from './shopping-list-form.types';
import { isTextQuantity } from './shopping-list-merge';

export type ShoppingListTranslateFn = (key: string, params?: { count: number }) => string;

export const SHOPPING_AMOUNT_FRACTION_DIGITS = 20;

export function shoppingListCategoryLabel(
    category: string | null | undefined,
    productId: string | null | undefined,
    translate: ShoppingListTranslateFn,
): string {
    const rawCategory = category?.trim() ?? '';
    if (productId === null || productId === undefined || productId.length === 0 || normalizeProductType(category) === null) {
        return rawCategory;
    }
    const key = buildProductTypeTranslationKey(category);
    const label = translate(key);
    return label === key ? rawCategory : label;
}

export function buildShoppingListUnitOptions(translate: ShoppingListTranslateFn): Array<FdUiSelectOption<MeasurementUnit>> {
    return Object.values(MeasurementUnit).map(unit => ({
        value: unit,
        label: translate(`GENERAL.UNITS.${unit}`),
    }));
}

export function buildShoppingListItemViewModels(
    items: readonly ShoppingListItem[],
    translate: ShoppingListTranslateFn,
    language: string | null | undefined = 'en',
): ShoppingListItemViewModel[] {
    return items.map(item => {
        const note = item.note?.trim() ?? '';
        const amount = item.amount ?? null;
        const hasTextQuantity = amount === null && isTextQuantity(note);
        const quantity = amount === null ? '' : formatShoppingAmount(amount, item.unit, translate, language);
        return {
            ...item,
            quantity: hasTextQuantity ? note : quantity,
            unitLabel: getUnitLabel(item.unit, translate) ?? undefined,
            detail: [hasTextQuantity ? '' : note, sourceSummary(item, translate)].filter(Boolean).join(' · '),
        };
    });
}

function sourceSummary(item: ShoppingListItem, translate: ShoppingListTranslateFn): string {
    const sources = item.sources ?? [];
    const source = sources[0]?.label.trim() ?? '';
    if (sources.length < 2 || source.length === 0) {
        return source;
    }
    return `${source} · ${translate('SHOPPING_LIST.MORE_SOURCES', { count: sources.length - 1 })}`;
}

export function formatShoppingAmount(
    amount: number,
    unit: string | null | undefined,
    translate: ShoppingListTranslateFn,
    language: string | null | undefined,
): string {
    const unitLabel = getUnitLabel(unit, translate);
    const value = new Intl.NumberFormat(resolveAppLocale(language), { maximumFractionDigits: SHOPPING_AMOUNT_FRACTION_DIGITS }).format(
        amount,
    );
    return unitLabel !== null ? `${value} ${unitLabel}` : value;
}

export function formatShoppingListItemMeta(
    item: ShoppingListItem,
    translate: ShoppingListTranslateFn,
    language: string | null | undefined = 'en',
): string {
    const parts: string[] = [];

    if (item.amount !== null && item.amount !== undefined && !Number.isNaN(item.amount)) {
        parts.push(formatShoppingAmount(item.amount, item.unit, translate, language));
    }

    appendTextPart(parts, item.note);
    appendTextPart(parts, shoppingListCategoryLabel(item.category, item.productId, translate));
    appendTextPart(parts, item.sources?.[0]?.label);

    return parts.join(' - ');
}

export function rebuildShoppingListSortOrder(items: readonly ShoppingListItem[]): ShoppingListItem[] {
    return items.map((item, index) => ({
        ...item,
        sortOrder: index + 1,
    }));
}

export function normalizeShoppingListAmount(value: number | null): number | null {
    if (value === null) {
        return null;
    }

    return Number.isFinite(value) && value > 0 ? value : null;
}

export function normalizeShoppingListUnit(unit: string | null | undefined): string | null {
    if (unit === null || unit === undefined) {
        return null;
    }

    return normalizeUnitName(unit);
}

function normalizeUnitName(unit: string): string {
    const normalized = unit.trim().toUpperCase();
    return isMeasurementUnit(normalized) ? normalized : unit;
}

export function mapShoppingListItemToDto(item: ShoppingListItem, index: number): ShoppingListItemDto {
    return {
        id: isTemporaryId(item.id) ? null : item.id,
        productId: item.productId ?? null,
        name: item.name,
        amount: item.amount ?? null,
        unit: item.unit ?? null,
        category: item.category ?? null,
        aisle: item.aisle ?? item.category ?? null,
        note: item.note ?? null,
        isChecked: item.isChecked,
        checkedOnUtc: item.checkedOnUtc ?? null,
        sortOrder: index + 1,
    };
}

function getUnitLabel(unit: MeasurementUnit | string | null | undefined, translate: ShoppingListTranslateFn): string | null {
    if (unit === null || unit === undefined || unit.length === 0) {
        return null;
    }

    const key = `GENERAL.UNITS.${normalizeUnitName(unit)}`;
    const translated = translate(key);
    return translated === key ? unit : translated;
}

function appendTextPart(parts: string[], value: string | null | undefined): void {
    if (value !== null && value !== undefined && value.length > 0) {
        parts.push(value);
    }
}

function isTemporaryId(id: string): boolean {
    return id.startsWith('temp-');
}
