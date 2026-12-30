import { normalizeProductType } from '../../../../shared/lib/product-type.utils';
import {
    type CreateProductRequest,
    type Product,
    PRODUCT_NUTRIENT_FIELDS,
    ProductType,
    type UpdateProductRequest,
} from '../../../../shared/models/product.data';
import { buildProductFormPatch } from '../../components/manage/product-manage-lib/product-manage-form.mapper';

// A missing field preserves its original value. Only an explicit clear removes it.
export function productUpdate(original: Product, draft: CreateProductRequest): UpdateProductRequest {
    const patch: UpdateProductRequest = { expectedRevision: original.revision ?? undefined };
    if (original.usageCount > 0) {
        return { ...patch, visibility: draft.visibility };
    }
    if (draft.name !== original.name) {
        patch.name = draft.name;
    }
    if (draft.visibility !== original.visibility) {
        patch.visibility = draft.visibility;
    }
    addProductTypeChange(patch, original, draft);
    addTextChanges(patch, original, draft);
    addNutritionChanges(patch, original, draft);
    addPhotoChanges(patch, original, draft);
    return patch;
}

function addProductTypeChange(patch: UpdateProductRequest, original: Product, draft: CreateProductRequest): void {
    const originalType = normalizeProductType(original.productType ?? original.category ?? null) ?? ProductType.Unknown;
    if (draft.productType !== originalType) {
        patch.productType = draft.productType;
        if (draft.category === null) {
            patch.clearCategory = true;
        } else {
            patch.category = draft.category;
        }
    }
}
function addTextChanges(patch: UpdateProductRequest, original: Product, draft: CreateProductRequest): void {
    for (const [key, clear] of [
        ['barcode', 'clearBarcode'],
        ['brand', 'clearBrand'],
        ['description', 'clearDescription'],
        ['comment', 'clearComment'],
    ] as const) {
        const value = draft[key]?.trim() ?? '';
        if (draft[key] === undefined || value === (original[key]?.trim() ?? '')) {
            continue;
        }
        if (value.length === 0) {
            patch[clear] = true;
        } else {
            patch[key] = value;
        }
    }
}

function nutrientAvailability(
    original: Product,
    draft: CreateProductRequest,
): { previous: NonNullable<Product['unknownNutrients']>; unknown: NonNullable<Product['unknownNutrients']> } {
    const previous = original.unknownNutrients ?? [];
    return { previous, unknown: draft.unknownNutrients ?? previous };
}

function addNutritionChanges(patch: UpdateProductRequest, original: Product, draft: CreateProductRequest): void {
    const unitChanged = original.baseUnit !== draft.baseUnit;
    const { previous, unknown } = nutrientAvailability(original, draft);
    const before = buildProductFormPatch(original);
    const changed = PRODUCT_NUTRIENT_FIELDS.filter(key => before[key] !== (unknown.includes(key) ? null : draft[key]));
    const replace = unitChanged || (original.baseAmount !== draft.baseAmount && changed.length > 0);
    if (replace) {
        patch.baseUnit = draft.baseUnit;
        patch.baseAmount = draft.baseAmount;
    }
    if (unitChanged || original.defaultPortionAmount !== draft.defaultPortionAmount) {
        patch.defaultPortionAmount = draft.defaultPortionAmount;
    }
    if (replace || PRODUCT_NUTRIENT_FIELDS.some(key => previous.includes(key) !== unknown.includes(key))) {
        patch.unknownNutrients = unknown;
    }
    const fields = replace ? PRODUCT_NUTRIENT_FIELDS : changed.filter(key => !unknown.includes(key));
    for (const key of fields) {
        patch[key] = draft[key];
    }
}

function addPhotoChanges(patch: UpdateProductRequest, original: Product, draft: CreateProductRequest): void {
    const ids = draft.imageAssetIds;
    if (ids !== undefined && galleryChanged(original, ids)) {
        patch.imageAssetIds = ids;
    }
    addCoverChange(patch, original, draft);
}

function addCoverChange(patch: UpdateProductRequest, original: Product, draft: CreateProductRequest): void {
    if (draft.imageUrl === undefined && draft.imageAssetId === undefined) {
        return;
    }
    const asset = draft.imageAssetId ?? null;
    const oldAsset = original.imageAssetId ?? null;
    const url = draft.imageUrl ?? null;
    if (asset === oldAsset && (asset !== null || url === (original.imageUrl ?? null))) {
        return;
    }
    applyCoverChange(patch, asset, oldAsset, url);
}

function galleryChanged(original: Product, ids: string[]): boolean {
    const cover = original.imageAssetId ?? null;
    const existing = original.images?.map(image => image.imageAssetId) ?? [];
    if (cover !== null && existing.length === 0) {
        existing.push(cover);
    }
    return existing.length !== ids.length || ids.some((id, index) => id !== existing[index]);
}

function applyCoverChange(patch: UpdateProductRequest, asset: string | null, oldAsset: string | null, url: string | null): void {
    if (asset !== null) {
        patch.imageAssetId = asset;
    } else if (oldAsset !== null) {
        patch.clearImageAssetId = true;
    }
    if (url !== null) {
        patch.imageUrl = url;
    } else if (asset === null) {
        patch.clearImageUrl = true;
    }
}
