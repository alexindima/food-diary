import { describe, expect, it } from 'vitest';

import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import type { ProductAiRecognitionResult } from '../../../dialogs/product-ai-recognition-dialog/product-ai-recognition-dialog.types';
import {
    buildAiResultPatch,
    buildConvertedNutritionPatch,
    buildProductData,
    buildProductFormPatch,
    createProductForm,
    getDefaultProductBaseAmount,
    normalizeProductNutritionValues,
} from './product-manage-form.mapper';
import type { ProductFormValues } from './product-manage-form.types';

const DEFAULT_BASE_AMOUNT = 100;
const PRODUCT: Product = {
    id: entityId<'product'>('product-1'),
    name: 'Test product',
    barcode: '4600000000000',
    brand: 'Brand',
    productType: ProductType.Dairy,
    category: ProductType.Dairy,
    description: 'Description',
    comment: 'Comment',
    imageUrl: 'https://example.test/product.jpg',
    imageAssetId: entityId<'image-asset'>('asset-1'),
    baseUnit: MeasurementUnit.G,
    baseAmount: 50,
    defaultPortionAmount: 125,
    caloriesPerBase: 120,
    proteinsPerBase: 7.25,
    fatsPerBase: 3.25,
    carbsPerBase: 11.25,
    fiberPerBase: 1.25,
    alcoholPerBase: 0.25,
    usageCount: 0,
    visibility: ProductVisibility.Public,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 80,
    qualityGrade: 'green',
    usdaFdcId: 123,
};

describe('product manage form creation', () => {
    it('should create form with default base values', () => {
        const form = createProductForm();

        expect(form.name).toBe('');
        expect(form.baseAmount).toBe(DEFAULT_BASE_AMOUNT);
        expect(form.defaultPortionAmount).toBe(DEFAULT_BASE_AMOUNT);
        expect(form.baseUnit).toBe(MeasurementUnit.G);
        expect(form.productType).toBe(ProductType.Other);
        expect(form.visibility).toBe(ProductVisibility.Private);
    });

    it('should resolve default base amount by unit', () => {
        expect(getDefaultProductBaseAmount(MeasurementUnit.PCS)).toBe(1);
        expect(getDefaultProductBaseAmount(MeasurementUnit.G)).toBe(DEFAULT_BASE_AMOUNT);
        expect(getDefaultProductBaseAmount(MeasurementUnit.ML)).toBe(DEFAULT_BASE_AMOUNT);
    });
});

describe('product manage request mapping', () => {
    it('should build product request and normalize portion nutrition back to base', () => {
        const image: ImageSelection = imageSelection('https://example.test/image.png', 'asset-42');
        const form = {
            ...createProductForm(),
            name: 'Portion product',
            barcode: '123',
            brand: 'Brand',
            productType: ProductType.Beverage,
            description: 'Description',
            comment: 'Comment',
            imageUrl: image,
            baseUnit: MeasurementUnit.G,
            defaultPortionAmount: 50,
            caloriesPerBase: 150,
            proteinsPerBase: 5,
            fatsPerBase: 2,
            carbsPerBase: 20,
            fiberPerBase: 1,
            alcoholPerBase: 0.5,
            visibility: ProductVisibility.Public,
        };

        expect(buildProductData(form, 'portion')).toEqual({
            name: 'Portion product',
            barcode: '123',
            brand: 'Brand',
            productType: ProductType.Beverage,
            category: ProductType.Beverage,
            description: 'Description',
            comment: 'Comment',
            imageUrl: image.url,
            imageAssetId: image.assetId,
            baseAmount: DEFAULT_BASE_AMOUNT,
            defaultPortionAmount: 50,
            baseUnit: MeasurementUnit.G,
            caloriesPerBase: 300,
            proteinsPerBase: 10,
            fatsPerBase: 4,
            carbsPerBase: 40,
            fiberPerBase: 2,
            alcoholPerBase: 1,
            unknownNutrients: [],
            visibility: ProductVisibility.Public,
        });
    });

    it('keeps unknown fat separate from labeled zero fiber through reopening and saving', () => {
        const saved = { ...PRODUCT, fatsPerBase: 0, fiberPerBase: 0, unknownNutrients: ['fatsPerBase' as const] };
        const reopened = { ...createProductForm(), ...buildProductFormPatch(saved) };

        expect(reopened.fatsPerBase).toBeNull();
        expect(reopened.fiberPerBase).toBe(0);
        expect(buildProductData(reopened, 'base')).toMatchObject({
            fatsPerBase: 0,
            fiberPerBase: 0,
            unknownNutrients: ['fatsPerBase'],
        });
        expect(buildProductData({ ...reopened, fatsPerBase: 0 }, 'base').unknownNutrients).toEqual([]);
    });

    it('should build edit patch and normalize legacy product nutrition to the current base amount', () => {
        expect(buildProductFormPatch(PRODUCT)).toEqual({
            name: PRODUCT.name,
            barcode: PRODUCT.barcode,
            brand: PRODUCT.brand,
            productType: ProductType.Dairy,
            description: PRODUCT.description,
            comment: PRODUCT.comment,
            imageUrl: imageSelection(PRODUCT.imageUrl, PRODUCT.imageAssetId),
            baseAmount: DEFAULT_BASE_AMOUNT,
            defaultPortionAmount: PRODUCT.defaultPortionAmount,
            baseUnit: MeasurementUnit.G,
            caloriesPerBase: 240,
            proteinsPerBase: 14.5,
            fatsPerBase: 6.5,
            carbsPerBase: 22.5,
            fiberPerBase: 2.5,
            alcoholPerBase: 0.5,
            visibility: ProductVisibility.Public,
            usdaFdcId: PRODUCT.usdaFdcId,
        });
    });
});

describe('product manage nutrition mapping', () => {
    it('should convert only filled nutrition controls when nutrition mode changes', () => {
        const form = {
            ...createProductForm(),
            caloriesPerBase: 111.11,
            proteinsPerBase: null,
            fatsPerBase: 3.33,
            carbsPerBase: 4.44,
            fiberPerBase: null,
            alcoholPerBase: 0.55,
        };

        expect(buildConvertedNutritionPatch(form, 2)).toEqual({
            caloriesPerBase: 222.22,
            fatsPerBase: 6.66,
            carbsPerBase: 8.88,
            alcoholPerBase: 1.1,
        });
    });
});

describe('product nutrition precision', () => {
    it('preserves fractional nutrients through repeated basis conversions and submission', () => {
        const original = { ...createProductForm(), defaultPortionAmount: 33, caloriesPerBase: 350, proteinsPerBase: 12.5, fatsPerBase: 7 };
        let converted: ProductFormValues = original;
        const conversionCount = 5;
        const portionFactor = original.defaultPortionAmount / DEFAULT_BASE_AMOUNT;
        for (let index = 0; index < conversionCount; index++) {
            converted = { ...converted, ...buildConvertedNutritionPatch(converted, portionFactor) };
            expect(buildProductData(converted, 'portion').proteinsPerBase).toBe(original.proteinsPerBase);
            converted = { ...converted, ...buildConvertedNutritionPatch(converted, 1 / portionFactor) };
        }

        expect(buildProductData(converted, 'base')).toEqual(buildProductData(original, 'base'));
    });
});

describe('product nutrition prefill mapping', () => {
    it('removes unrelated barcode and USDA identities when recognition replaces a product', () => {
        const draft = { ...createProductForm(), barcode: PRODUCT.barcode ?? null, usdaFdcId: PRODUCT.usdaFdcId ?? null };
        expect(buildAiResultPatch(draft, recognitionWithPhotos(null, []))).toMatchObject({ barcode: null, usdaFdcId: null });
    });

    it('should build AI result patch while preserving existing optional values when AI leaves them empty', () => {
        const image: ImageSelection = imageSelection('https://example.test/current.png', 'current-asset');
        const form = {
            ...createProductForm(),
            name: 'Existing name',
            description: 'Existing description',
            imageUrl: image,
        };
        const aiResult: ProductAiRecognitionResult = {
            name: '',
            description: null,
            image: null,
            baseAmount: 30,
            baseUnit: MeasurementUnit.PCS,
            caloriesPerBase: 123.44,
            proteinsPerBase: 9.96,
            fatsPerBase: 2.04,
            carbsPerBase: 11.05,
            fiberPerBase: 1.01,
            alcoholPerBase: 0,
        };

        expect(buildAiResultPatch(form, aiResult)).toEqual({
            name: 'Existing name',
            barcode: null,
            usdaFdcId: null,
            description: 'Existing description',
            brand: form.brand,
            imageUrl: image,
            baseAmount: 1,
            baseUnit: MeasurementUnit.PCS,
            caloriesPerBase: 123.4,
            proteinsPerBase: 10,
            fatsPerBase: 2,
            carbsPerBase: 11.1,
            fiberPerBase: 1,
            alcoholPerBase: 0,
            defaultPortionAmount: 30,
        });
    });

    it('should normalize nutrition values defensively when source amount is missing or invalid', () => {
        const values = {
            caloriesPerBase: 100.04,
            proteinsPerBase: 10.04,
            fatsPerBase: null,
            carbsPerBase: 20.05,
            fiberPerBase: null,
            alcoholPerBase: 0,
        };

        expect(normalizeProductNutritionValues(values, 0, DEFAULT_BASE_AMOUNT)).toEqual({
            caloriesPerBase: DEFAULT_BASE_AMOUNT,
            proteinsPerBase: 10,
            fatsPerBase: null,
            carbsPerBase: 20.1,
            fiberPerBase: null,
            alcoholPerBase: 0,
        });
    });
});

describe('product gallery mapping', () => {
    it('chooses the first recognition photo when the saved product only had an empty selection', () => {
        const draft = { ...createProductForm(), ...buildProductFormPatch({ ...PRODUCT, imageUrl: null, imageAssetId: null }) };
        const photo = imageSelection('/label.jpg', 'label');
        const patch = buildAiResultPatch(draft, recognitionWithPhotos(null, [photo]));
        expect(patch.imageUrl).toEqual(photo);
        expect(patch.images).toEqual([photo]);
    });

    it('recognizes the same photo by asset ID after a link refresh', () => {
        const old = imageSelection('/old.jpg', 'same');
        const refreshed = imageSelection('/new.jpg', 'same');
        const values = { ...createProductForm(), imageUrl: old, images: [old] };
        const patch = buildAiResultPatch(values, recognitionWithPhotos(refreshed, [refreshed]));
        expect(patch.images).toEqual([refreshed]);
    });

    it('imports every recognition photo while retaining existing photos and selected cover', () => {
        const existing = imageSelection('/existing.jpg', 'existing');
        const cover = imageSelection('/cover.jpg', 'cover');
        const label = imageSelection('/label.jpg', 'label');
        const result: ProductAiRecognitionResult = {
            name: 'Recognized product',
            description: null,
            image: cover,
            images: [label, cover],
            baseAmount: 100,
            baseUnit: MeasurementUnit.G,
            caloriesPerBase: 100,
            proteinsPerBase: 10,
            fatsPerBase: 0,
            carbsPerBase: 15,
            fiberPerBase: null,
            alcoholPerBase: null,
        };
        const patch = buildAiResultPatch({ ...createProductForm(), imageUrl: existing, images: [existing] }, result);
        expect(patch.images).toEqual([cover, existing, label]);
        expect(patch.imageUrl).toEqual(cover);
    });

    it('does not clear an untouched legacy URL-only cover', () => {
        const product = {
            ...PRODUCT,
            imageAssetId: null,
            imageUrl: '/legacy.jpg',
            images: [{ imageAssetId: null, imageUrl: '/legacy.jpg' }],
        };
        const values = { ...createProductForm(), ...buildProductFormPatch(product) };
        const request = buildProductData(values, 'base');
        expect(request.imageAssetIds).toBeUndefined();
        expect(request.imageUrl).toBe('/legacy.jpg');
    });

    it('restores the saved photo order and sends the ordered asset ids', () => {
        const images = [
            { imageAssetId: 'label', imageUrl: '/label.jpg' },
            { imageAssetId: 'front', imageUrl: '/front.jpg' },
        ];
        const values = {
            ...createProductForm(),
            ...buildProductFormPatch({ ...PRODUCT, images, imageAssetId: entityId<'image-asset'>('label'), imageUrl: '/label.jpg' }),
        };
        expect(values.images?.map(image => image.assetId)).toEqual(['label', 'front']);
        expect(buildProductData(values, 'base').imageAssetIds).toEqual(['label', 'front']);
    });
    it('sends an empty gallery explicitly after removing all images', () => {
        expect(buildProductData({ ...createProductForm(), images: [], imageUrl: null }, 'base').imageAssetIds).toEqual([]);
    });
    it('keeps legacy single-image payload semantics when the gallery is untouched', () => {
        expect(buildProductData(createProductForm(), 'base').imageAssetIds).toBeUndefined();
    });
});

describe('editing products saved before gallery and type fields', () => {
    it.each([
        { category: 'Dairy', expected: ProductType.Dairy },
        { category: 'old-catalog-label', expected: ProductType.Unknown },
        { category: null, expected: ProductType.Unknown },
    ])('normalizes legacy category $category when productType is absent', ({ category, expected }) => {
        const product: Product = { ...PRODUCT, productType: undefined, category };

        const values = { ...createProductForm(), ...buildProductFormPatch(product) };

        expect(values.productType).toBe(expected);
        expect(buildProductData(values, 'base')).toMatchObject({ productType: expected, category: expected });
    });

    it('retains a saved asset without a URL when the user adds recognized photos', () => {
        const product: Product = { ...PRODUCT, imageUrl: null };
        const values = { ...createProductForm(), ...buildProductFormPatch(product) };
        const cover = imageSelection('/front.jpg', 'recognized-front');
        const label = imageSelection('/label.jpg', 'recognized-label');
        const patch = buildAiResultPatch(values, recognitionWithPhotos(cover, [cover, label]));

        const request = buildProductData({ ...values, ...patch }, 'base');

        expect(request.imageAssetId).toBe(cover.assetId);
        expect(request.imageAssetIds).toEqual([cover.assetId, product.imageAssetId, label.assetId]);
    });

    it('preserves an existing URL-only cover for review when recognition supplies only additional photos', () => {
        const legacy = imageSelection('/legacy-cover.jpg', null);
        const label = imageSelection('/new-label.jpg', 'label');
        const values = { ...createProductForm(), imageUrl: legacy };
        const patch = buildAiResultPatch(values, recognitionWithPhotos(null, [label]));

        expect(patch.imageUrl).toEqual(legacy);
        expect(patch.images).toEqual([legacy, label]);
        const request = buildProductData({ ...values, ...patch }, 'base');
        expect(request.imageUrl).toBe(legacy.url);
        expect(request.imageAssetIds).toEqual([label.assetId]);
    });
});

describe('adding products from label recognition', () => {
    it('uses the first recognized photo and a one-piece portion when the label omits a portion amount', () => {
        const label = imageSelection('/label.jpg', 'label');
        const values = createProductForm();
        const patch = buildAiResultPatch(values, recognitionWithPhotos(null, [label]));

        expect(patch.imageUrl).toEqual(label);
        expect(patch.images).toEqual([label]);
        expect(patch.defaultPortionAmount).toBe(1);
        expect(buildProductData({ ...values, ...patch }, 'base')).toMatchObject({
            baseUnit: MeasurementUnit.PCS,
            baseAmount: 1,
            defaultPortionAmount: 1,
            caloriesPerBase: 120,
        });
    });
});

function recognitionWithPhotos(image: ImageSelection | null, images: ImageSelection[]): ProductAiRecognitionResult {
    return {
        name: 'Recognized product',
        description: null,
        image,
        images,
        baseAmount: 0,
        baseUnit: MeasurementUnit.PCS,
        caloriesPerBase: 120,
        proteinsPerBase: 10,
        fatsPerBase: null,
        carbsPerBase: null,
        fiberPerBase: null,
        alcoholPerBase: null,
    };
}
