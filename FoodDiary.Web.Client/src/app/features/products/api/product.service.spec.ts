import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProductHttpResponse } from '../../../shared/api/sdk/generated/model/product-http-response';
import { DEVELOPMENT_REQUEST_SCOPE, developmentRequestContext } from '../../../shared/development/development-request-context';
import { DEFAULT_NUTRITION_BASE_AMOUNT } from '../../../shared/lib/nutrition.constants';
import type { PageOf } from '../../../shared/models/page-of.data';
import {
    type CreateProductRequest,
    MeasurementUnit,
    type Product,
    ProductType,
    ProductVisibility,
    type UpdateProductRequest,
} from '../../../shared/models/product.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ProductService } from './product.service';
import { PRODUCT_API_LIMITS } from './product-api.tokens';

const BASE_URL = 'http://localhost:5300/api/v1/products';
const CHICKEN_CALORIES = 165;
const CHICKEN_PROTEINS = 31;
const CHICKEN_FATS = 3.6;
const QUALITY_SCORE_GREEN = 80;
const DEFAULT_PAGE_LIMIT = 10;
const DEFAULT_RECENT_LIMIT = 10;
const DEFAULT_FAVORITE_LIMIT = 10;
const DEFAULT_SUGGESTIONS_LIMIT = 5;
const FILTERED_PAGE_LIMIT = 20;
const RECENT_PRODUCTS_LIMIT = 5;
const OVERRIDE_RECENT_LIMIT = 7;
const OVERRIDE_FAVORITE_LIMIT = 8;
const OVERRIDE_SUGGESTIONS_LIMIT = 3;
const NEW_PRODUCT_CALORIES = 100;
const NEW_PRODUCT_PROTEINS = 10;
const NEW_PRODUCT_FATS = 2;
const NEW_PRODUCT_CARBS = 12;
const MOCK_PRODUCT: Product = {
    id: entityId<'product'>('p1'),
    name: 'Chicken Breast',
    barcode: null,
    brand: null,
    productType: ProductType.Meat,
    category: null,
    description: null,
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    baseUnit: MeasurementUnit.G,
    baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
    defaultPortionAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
    caloriesPerBase: CHICKEN_CALORIES,
    proteinsPerBase: CHICKEN_PROTEINS,
    fatsPerBase: CHICKEN_FATS,
    carbsPerBase: 0,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-01-01'),
    isOwnedByCurrentUser: true,
    qualityScore: QUALITY_SCORE_GREEN,
    qualityGrade: 'green',
};
const MOCK_PAGE: PageOf<Product> = {
    data: [MOCK_PRODUCT],
    page: 1,
    limit: DEFAULT_PAGE_LIMIT,
    totalPages: 1,
    totalItems: 1,
};

let service: ProductService;
let httpMock: HttpTestingController;
let language: string;

beforeEach(() => {
    language = 'en';
    TestBed.configureTestingModule({
        providers: [
            ProductService,
            { provide: TranslateService, useValue: { getCurrentLang: (): string => language } },
            provideHttpClient(),
            provideHttpClientTesting(),
        ],
    });
    service = TestBed.inject(ProductService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('ProductService query', () => {
    it('looks up an exact barcode across own and public products with the original digits and portions', async () => {
        const barcode = '0012345678905';
        const pending = firstValueFrom(service.queryByBarcode(barcode, 1, DEFAULT_PAGE_LIMIT));
        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('barcode')).toBe(barcode);
        expect(req.request.params.get('includePublic')).toBe('true');
        expect(req.request.params.has('search')).toBe(false);
        const product = { ...MOCK_PRODUCT, barcode, preferredPortionAmount: 80, lastPortionAmount: 65 };
        req.flush({ ...MOCK_PAGE, data: [product] });
        await expect(pending).resolves.toMatchObject({ data: [product] });
    });

    it('should query products with pagination params', async () => {
        const pending = firstValueFrom(service.query(1, DEFAULT_PAGE_LIMIT));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('page')).toBe('1');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_PAGE_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('true');
        expect(req.request.headers.get('Accept-Language')).toBe('en');
        req.flush(MOCK_PAGE);
        await expect(pending).resolves.toEqual(MOCK_PAGE);
    });

    it('uses the current interface language on each request', () => {
        language = 'ru';
        service.query(1, DEFAULT_PAGE_LIMIT).subscribe();
        const req = httpMock.expectOne(request => request.url === BASE_URL);
        expect(req.request.headers.get('Accept-Language')).toBe('ru');
        req.flush(MOCK_PAGE);
    });

    it('should include filters in query params', async () => {
        const filters = { search: 'chicken', productTypes: [ProductType.Meat, ProductType.Dairy] };

        const pending = firstValueFrom(service.query(1, FILTERED_PAGE_LIMIT, filters, false));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('search')).toBe('chicken');
        expect(req.request.params.get('productTypes')).toBe('Meat,Dairy');
        expect(req.request.params.get('includePublic')).toBe('false');
        req.flush(MOCK_PAGE);
        const result = await pending;
        expect(result.data).toHaveLength(1);
    });

    it('should not include empty search filter', () => {
        const filters = { search: '  ' };

        service.query(1, DEFAULT_PAGE_LIMIT, filters).subscribe();

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.has('search')).toBe(false);
        req.flush(MOCK_PAGE);
    });

    it('propagates query failures instead of reporting an empty catalogue', async () => {
        const pending = firstValueFrom(service.query(1, DEFAULT_PAGE_LIMIT));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

describe('ProductService reads', () => {
    it('should get product by id', async () => {
        const pending = firstValueFrom(service.getById(entityId<'product'>('p1')));

        const req = httpMock.expectOne(`${BASE_URL}/p1`);
        expect(req.request.method).toBe('GET');
        req.flush(MOCK_PRODUCT);
        await expect(pending).resolves.toEqual(MOCK_PRODUCT);
    });

    it('preserves missing nutrition fields separately from stored zero values', async () => {
        const result = firstValueFrom(service.getById(MOCK_PRODUCT.id));
        httpMock.expectOne(`${BASE_URL}/p1`).flush({
            ...MOCK_PRODUCT,
            fatsPerBase: 0,
            unknownNutrients: ['fatsPerBase', 'fatsPerBase', 'not-a-nutrient'],
        });

        expect(await result).toMatchObject({ fatsPerBase: 0, fiberPerBase: 0, unknownNutrients: ['fatsPerBase'] });
    });

    it('should return null on getById failure', async () => {
        const pending = firstValueFrom(service.getById(entityId<'product'>('p1')));

        const req = httpMock.expectOne(`${BASE_URL}/p1`);
        req.flush('Not Found', { status: HttpStatusCode.NotFound, statusText: 'Not Found' });
        await expect(pending).resolves.toBeNull();
    });
});

describe('ProductService scoped catalog queries', () => {
    it('carries the catalog request scope and locale through the generated HTTP request', async () => {
        language = 'ru';
        const bindRequest = vi.fn<(id: number) => void>();
        const context = developmentRequestContext(bindRequest);
        const pending = firstValueFrom(service.query(1, DEFAULT_PAGE_LIMIT, { search: '  курица  ' }, { includePublic: false, context }));
        const request = httpMock.expectOne(item => item.url === BASE_URL && item.method === 'GET');

        expect(request.request.context.get(DEVELOPMENT_REQUEST_SCOPE)).toBe(bindRequest);
        expect(request.request.headers.get('Accept-Language')).toBe('ru');
        expect(request.request.params.get('includePublic')).toBe('false');
        expect(request.request.params.get('search')).toBe('курица');
        request.flush(MOCK_PAGE);

        await expect(pending).resolves.toEqual(MOCK_PAGE);
    });
});

describe('ProductService stored photo metadata', () => {
    it('preserves the order of uploaded and older URL-only product photos', async () => {
        const imageAssetId = 'stored-cover';
        const imageUrl = 'https://cdn.example.test/chicken/cover.jpg';
        const legacyUrl = 'https://cdn.example.test/chicken/old-side.jpg';
        const product: ProductHttpResponse = {
            ...MOCK_PRODUCT,
            productType: ProductType.Meat,
            createdAt: MOCK_PRODUCT.createdAt.toISOString(),
            imageAssetId,
            imageUrl,
            images: [{ imageAssetId, imageUrl }, { imageUrl: legacyUrl }],
        };
        const pending = firstValueFrom(service.getById(MOCK_PRODUCT.id));
        httpMock.expectOne({ url: `${BASE_URL}/${MOCK_PRODUCT.id}`, method: 'GET' }).flush(product);

        await expect(pending).resolves.toMatchObject({
            imageAssetId,
            imageUrl,
            images: [
                { imageAssetId, imageUrl },
                { imageAssetId: null, imageUrl: legacyUrl },
            ],
        });
    });
});

describe('ProductService mutations', () => {
    it('should create product', async () => {
        const createData = createProductRequest();

        const pending = firstValueFrom(service.create(createData));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(req.request.body).toEqual(createData);
        req.flush(MOCK_PRODUCT);
        await expect(pending).resolves.toEqual(MOCK_PRODUCT);
    });

    it('should update product via PATCH', async () => {
        const updateData: UpdateProductRequest = { name: 'Updated Product' };

        const pending = firstValueFrom(service.update(entityId<'product'>('p1'), updateData));

        const req = httpMock.expectOne(`${BASE_URL}/p1`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual(updateData);
        req.flush(MOCK_PRODUCT);
        await expect(pending).resolves.toEqual(MOCK_PRODUCT);
    });

    it('should delete product by id', () => {
        service.deleteById(entityId<'product'>('p1')).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/p1`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });

    it('should duplicate product', async () => {
        const pending = firstValueFrom(service.duplicate(entityId<'product'>('p1')));

        const req = httpMock.expectOne(`${BASE_URL}/p1/duplicate`);
        expect(req.request.method).toBe('POST');
        expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(req.request.body).toBeNull();
        req.flush(MOCK_PRODUCT);
        await expect(pending).resolves.toEqual(MOCK_PRODUCT);
    });
});

describe('ProductService recent', () => {
    it('should get recent products with default params', async () => {
        const recentProducts = [MOCK_PRODUCT];

        const pending = firstValueFrom(service.getRecent());

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_RECENT_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('true');
        req.flush(recentProducts);
        await expect(pending).resolves.toEqual(recentProducts);
    });

    it('should get recent products with custom params', () => {
        service.getRecent(RECENT_PRODUCTS_LIMIT, false).subscribe();

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        expect(req.request.params.get('limit')).toBe(String(RECENT_PRODUCTS_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('false');
        req.flush([]);
    });

    it('should return empty array on getRecent failure', async () => {
        const pending = firstValueFrom(service.getRecent());

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toEqual([]);
    });
});

describe('ProductService defaults', () => {
    it('should use injected overview and suggestions limits by default', async () => {
        const overview = firstValueFrom(service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT }));

        const overviewReq = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(overviewReq.request.params.get('recentLimit')).toBe(String(DEFAULT_RECENT_LIMIT));
        expect(overviewReq.request.params.get('favoriteLimit')).toBe(String(DEFAULT_FAVORITE_LIMIT));
        overviewReq.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allProducts: MOCK_PAGE,
        });
        const result = await overview;
        expect(result.recentItems).toEqual([]);

        const suggestions = firstValueFrom(service.searchSuggestions('chi'));

        const suggestionsReq = httpMock.expectOne(r => r.url === `${BASE_URL}/suggestions` && r.method === 'GET');
        expect(suggestionsReq.request.params.get('limit')).toBe(String(DEFAULT_SUGGESTIONS_LIMIT));
        suggestionsReq.flush([]);
        await expect(suggestions).resolves.toEqual([]);
    });

    it('should allow product API limits to be overridden through DI', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                ProductService,
                { provide: TranslateService, useValue: { getCurrentLang: (): string => language } },
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: PRODUCT_API_LIMITS,
                    useValue: {
                        recent: OVERRIDE_RECENT_LIMIT,
                        favorite: OVERRIDE_FAVORITE_LIMIT,
                        suggestions: OVERRIDE_SUGGESTIONS_LIMIT,
                    },
                },
            ],
        });
        service = TestBed.inject(ProductService);
        httpMock = TestBed.inject(HttpTestingController);

        service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT }).subscribe();
        const overviewReq = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(overviewReq.request.params.get('recentLimit')).toBe(String(OVERRIDE_RECENT_LIMIT));
        expect(overviewReq.request.params.get('favoriteLimit')).toBe(String(OVERRIDE_FAVORITE_LIMIT));
        overviewReq.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allProducts: MOCK_PAGE,
        });

        service.searchSuggestions('chi').subscribe();
        const suggestionsReq = httpMock.expectOne(r => r.url === `${BASE_URL}/suggestions` && r.method === 'GET');
        expect(suggestionsReq.request.params.get('limit')).toBe(String(OVERRIDE_SUGGESTIONS_LIMIT));
        suggestionsReq.flush([]);
    });
});

function createProductRequest(): CreateProductRequest {
    return {
        name: 'New Product',
        productType: ProductType.Other,
        baseUnit: MeasurementUnit.G,
        baseAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        defaultPortionAmount: DEFAULT_NUTRITION_BASE_AMOUNT,
        caloriesPerBase: NEW_PRODUCT_CALORIES,
        proteinsPerBase: NEW_PRODUCT_PROTEINS,
        fatsPerBase: NEW_PRODUCT_FATS,
        carbsPerBase: NEW_PRODUCT_CARBS,
        fiberPerBase: 1,
        alcoholPerBase: 0,
        visibility: ProductVisibility.Private,
    };
}

describe('Product mutation failures', () => {
    it('maps generated suggestion DTOs without losing nullable fields or zero nutrition values', () => {
        const suggestion = { source: 'usda', name: 'Rice', barcode: null, imageUrl: null, caloriesPer100G: 0 };
        let received: unknown;
        service.searchSuggestions('rice').subscribe(value => {
            received = value;
        });
        const request = httpMock.expectOne(r => r.url === `${BASE_URL}/suggestions`);
        expect(request.request.withCredentials).toBe(true);
        request.flush([suggestion]);
        expect(received).toEqual([suggestion]);
    });
    it('uses the existing suggestion fallback when the wire response cannot become an application model', () => {
        let received: unknown;
        service.searchSuggestions('rice').subscribe(value => {
            received = value;
        });
        httpMock.expectOne(r => r.url === `${BASE_URL}/suggestions`).flush([{ source: 'unsupported', name: 'Rice' }]);
        expect(received).toEqual([]);
    });
    it.each(['create', 'update', 'delete', 'duplicate'] as const)('propagates %s failure to the caller', action => {
        const payload: CreateProductRequest = { ...MOCK_PRODUCT, productType: ProductType.Meat };
        const result: Observable<unknown> =
            action === 'create'
                ? service.create(payload)
                : action === 'update'
                  ? service.update(entityId<'product'>('p1'), payload)
                  : action === 'delete'
                    ? service.deleteById(entityId<'product'>('p1'))
                    : service.duplicate(entityId<'product'>('p1'));
        let received: unknown;
        let emitted = false;
        result.subscribe({
            next: () => {
                emitted = true;
            },
            error: (error: unknown) => {
                received = error;
            },
        });
        httpMock.expectOne(r => r.url.startsWith(BASE_URL)).flush({ message: 'rejected' }, { status: 409, statusText: 'Conflict' });
        expect(emitted).toBe(false);
        expect(received).toMatchObject({ status: 409, error: { message: 'rejected' } });
    });
    it('returns empty suggestions after a request failure', () => {
        let received: unknown;
        service.searchSuggestions('rice').subscribe(value => {
            received = value;
        });
        httpMock.expectOne(r => r.url === `${BASE_URL}/suggestions`).flush({}, { status: 503, statusText: 'Unavailable' });
        expect(received).toEqual([]);
    });
    it('propagates overview failures instead of reporting an empty catalogue', async () => {
        const pending = firstValueFrom(service.queryOverview({ page: 3, limit: 7, favoriteLimit: 0 }));
        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview`);
        expect(req.request.params.get('favoriteLimit')).toBe('0');
        req.flush({}, { status: 503, statusText: 'Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: 503 });
    });
});

describe('ProductService API measurement units', () => {
    it.each([
        ['G', MeasurementUnit.G],
        ['Ml', MeasurementUnit.ML],
        ['Pcs', MeasurementUnit.PCS],
    ])('normalizes %s when reopening a saved product', (wireUnit, expected) => {
        let received: Product | null = null;
        service.getById(entityId<'product'>('p1')).subscribe(value => {
            received = value;
        });
        httpMock.expectOne(`${BASE_URL}/p1`).flush({ ...MOCK_PRODUCT, baseUnit: wireUnit });
        expect(received).toEqual({ ...MOCK_PRODUCT, baseUnit: expected });
    });

    it('normalizes units in every overview section', () => {
        let received: unknown;
        service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT }).subscribe(value => {
            received = value;
        });
        httpMock
            .expectOne(request => request.url === `${BASE_URL}/overview`)
            .flush({
                recentItems: [{ ...MOCK_PRODUCT, baseUnit: 'Ml' }],
                favoriteItems: [
                    {
                        ...MOCK_PRODUCT,
                        productId: MOCK_PRODUCT.id,
                        productName: MOCK_PRODUCT.name,
                        createdAtUtc: '2026-01-01T00:00:00Z',
                        preferredPortionAmount: 100,
                        baseUnit: 'Pcs',
                    },
                ],
                favoriteTotalCount: 1,
                allProducts: { ...MOCK_PAGE, data: [{ ...MOCK_PRODUCT, baseUnit: 'Ml' }] },
            });
        expect(received).toMatchObject({
            recentItems: [{ baseUnit: MeasurementUnit.ML }],
            favoriteItems: [{ baseUnit: MeasurementUnit.PCS }],
            allProducts: { data: [{ baseUnit: MeasurementUnit.ML }] },
        });
    });

    it('normalizes search results and recent products', () => {
        let page: unknown;
        let recent: unknown;
        service.query(1, DEFAULT_PAGE_LIMIT).subscribe(value => {
            page = value;
        });
        httpMock
            .expectOne(request => request.url === BASE_URL)
            .flush({
                ...MOCK_PAGE,
                data: [{ ...MOCK_PRODUCT, baseUnit: 'Pcs' }],
            });
        service.getRecent().subscribe(value => {
            recent = value;
        });
        httpMock.expectOne(request => request.url === `${BASE_URL}/recent`).flush([{ ...MOCK_PRODUCT, baseUnit: 'Ml' }]);
        expect(page).toMatchObject({ data: [{ baseUnit: MeasurementUnit.PCS }] });
        expect(recent).toMatchObject([{ baseUnit: MeasurementUnit.ML }]);
    });
});
