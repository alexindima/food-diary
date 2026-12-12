import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FavoriteProduct } from '../../../shared/models/product.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FavoriteProductService } from './favorite-product.service';

const BASE_URL = 'http://localhost:5300/api/v1/favorite-products';
const PRODUCT_CALORIES = 52;
const PRODUCT_PROTEINS = 1;
const PRODUCT_FATS = 2;
const PRODUCT_CARBS = 3;
const PRODUCT_FIBER = 4;
const PRODUCT_ALCOHOL = 0;
const PRODUCT_QUALITY_SCORE = 72;
const DEFAULT_PORTION_AMOUNT = 100;
const CREATED_PORTION_AMOUNT = 125;
const UPDATED_PORTION_AMOUNT = 150;

let service: FavoriteProductService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [
            FavoriteProductService,
            { provide: TranslateService, useValue: { getCurrentLang: (): string => 'en' } },
            provideHttpClient(),
            provideHttpClientTesting(),
        ],
    });
    service = TestBed.inject(FavoriteProductService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('FavoriteProductService', () => {
    it('requests a bounded page with normalized search and retains server totals', async () => {
        const page = { data: [createFavoriteProduct()], page: 2, limit: 10, totalItems: 21, totalPages: 3 };
        const pending = firstValueFrom(service.getPage(2, page.limit, ' yogurt '));
        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/page`);
        expect(req.request.params.get('page')).toBe('2');
        expect(req.request.params.get('limit')).toBe('10');
        expect(req.request.params.get('search')).toBe('yogurt');
        req.flush(page);
        await expect(pending).resolves.toEqual(page);
    });
    it('propagates paging errors instead of showing an empty favorites list', () => {
        let failed = false;
        service.getPage(1).subscribe({
            error: () => {
                failed = true;
            },
        });
        httpMock.expectOne(request => request.url === `${BASE_URL}/page`).flush({}, { status: 500, statusText: 'Failure' });
        expect(failed).toBe(true);
    });
    it('should get all favorite products', async () => {
        const favorites = [createFavoriteProduct()];

        const pending = firstValueFrom(service.getLookupPage());

        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('limit') === '100');
        expect(req.request.method).toBe('GET');
        req.flush({ data: favorites, page: 1, limit: 100, totalPages: 1, totalItems: 1 });
        await expect(pending).resolves.toEqual(favorites);
    });

    it('propagates lookup failures', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.getLookupPage().subscribe({ next, error });

        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('limit') === '100');
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: HttpStatusCode.InternalServerError }));
    });

    it('should check favorite state', async () => {
        const pending = firstValueFrom(service.isFavorite(entityId<'product'>('product-1')));

        const req = httpMock.expectOne(`${BASE_URL}/check/product-1`);
        expect(req.request.method).toBe('GET');
        req.flush(true);
        await expect(pending).resolves.toBe(true);
    });

    it('propagates favorite check failures', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.isFavorite(entityId<'product'>('product-1')).subscribe({ next, error });

        const req = httpMock.expectOne(`${BASE_URL}/check/product-1`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: HttpStatusCode.InternalServerError }));
    });
});

describe('FavoriteProductService writes', () => {
    it('should add favorite product', async () => {
        const favorite = createFavoriteProduct();

        const pending = firstValueFrom(service.add(entityId<'product'>('product-1'), 'Apple', CREATED_PORTION_AMOUNT));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ productId: 'product-1', name: 'Apple', preferredPortionAmount: CREATED_PORTION_AMOUNT });
        req.flush(favorite);
        await expect(pending).resolves.toEqual(favorite);
    });

    it('should update favorite product', async () => {
        const favorite = createFavoriteProduct();

        const pending = firstValueFrom(service.update(entityId<'favorite-product'>('favorite-1'), 'Apple', UPDATED_PORTION_AMOUNT));

        const req = httpMock.expectOne(`${BASE_URL}/favorite-1`);
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual({ name: 'Apple', preferredPortionAmount: UPDATED_PORTION_AMOUNT });
        req.flush(favorite);
        await expect(pending).resolves.toEqual(favorite);
    });

    it('should remove favorite product', () => {
        service.remove(entityId<'favorite-product'>('favorite-1')).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/favorite-1`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });
});

describe('FavoriteProductService multi-page selection', () => {
    it('fails the entire lookup when a later page errors and retries from the first page', async () => {
        const batchSize = 100;
        const totalItems = batchSize + 1;
        const makeFavorite = (number: number): FavoriteProduct => ({
            ...createFavoriteProduct(),
            id: entityId<'favorite-product'>(`favorite-${number}`),
            productId: entityId<'product'>(`product-${number}`),
        });
        const first = Array.from({ length: batchSize }, (_, index) => makeFavorite(index + 1));
        const [previousLabel, ...unchanged] = first;
        const fresh = [{ ...previousLabel, name: 'New label' }, ...unchanged];
        const last = { ...makeFavorite(totalItems), productName: 'Pear' };
        const page = { limit: batchSize, totalPages: 2, totalItems };
        const getPageRequest = (number: number): TestRequest =>
            httpMock.expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('page') === String(number));

        const failedLookup = firstValueFrom(service.getLookupPage());
        getPageRequest(1).flush({ ...page, data: first, page: 1 });
        const failedPage = getPageRequest(2);
        expect(failedPage.request.params.get('limit')).toBe(String(batchSize));
        failedPage.flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await expect(failedLookup).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });

        const retry = firstValueFrom(service.getLookupPage());
        getPageRequest(1).flush({ ...page, data: fresh, page: 1 });
        getPageRequest(2).flush({ ...page, data: [last], page: 2 });
        await expect(retry).resolves.toEqual([...fresh, last]);
    });
});

function createFavoriteProduct(): FavoriteProduct {
    return {
        id: entityId<'favorite-product'>('favorite-1'),
        productId: entityId<'product'>('product-1'),
        name: 'Apple',
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        productName: 'Apple',
        brand: 'Garden',
        barcode: '1234567890123',
        comment: 'Fresh',
        imageUrl: null,
        caloriesPerBase: PRODUCT_CALORIES,
        proteinsPerBase: PRODUCT_PROTEINS,
        fatsPerBase: PRODUCT_FATS,
        carbsPerBase: PRODUCT_CARBS,
        fiberPerBase: PRODUCT_FIBER,
        alcoholPerBase: PRODUCT_ALCOHOL,
        qualityScore: PRODUCT_QUALITY_SCORE,
        qualityGrade: 'green',
        isOwnedByCurrentUser: true,
        baseUnit: 'G',
        preferredPortionAmount: DEFAULT_PORTION_AMOUNT,
        defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
    };
}

describe('Favorite product mutation errors', () => {
    it.each(['add', 'update', 'remove'] as const)('propagates %s failure without emitting success', action => {
        const result: Observable<unknown> =
            action === 'add'
                ? service.add(entityId<'product'>('p1'))
                : action === 'update'
                  ? service.update(entityId<'favorite-product'>('f1'), null, DEFAULT_PORTION_AMOUNT)
                  : service.remove(entityId<'favorite-product'>('f1'));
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
        httpMock.expectOne(r => r.url.startsWith(BASE_URL)).flush({ message: 'offline' }, { status: 503, statusText: 'Unavailable' });
        expect(emitted).toBe(false);
        expect(received).toMatchObject({ status: 503 });
    });
});

describe('FavoriteProductService API measurement units', () => {
    it.each([
        { wireUnit: 'Ml', expectedUnit: 'ML' },
        { wireUnit: 'Pcs', expectedUnit: 'PCS' },
        { wireUnit: 'Cup', expectedUnit: 'Cup' },
    ])('maps the displayed unit $wireUnit to $expectedUnit without changing favorite portions', ({ wireUnit, expectedUnit }) => {
        let page: unknown;
        let all: unknown;
        const item = { ...createFavoriteProduct(), baseUnit: wireUnit, preferredPortionAmount: CREATED_PORTION_AMOUNT };
        service.getPage(1).subscribe(value => {
            page = value;
        });
        httpMock
            .expectOne(request => request.url === `${BASE_URL}/page`)
            .flush({
                data: [item],
                page: 1,
                limit: 10,
                totalItems: 1,
                totalPages: 1,
            });
        service.getLookupPage().subscribe(value => {
            all = value;
        });
        httpMock
            .expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('limit') === '100')
            .flush({ data: [item], page: 1, limit: 100, totalItems: 1, totalPages: 1 });
        const expected = {
            id: item.id,
            baseUnit: expectedUnit,
            preferredPortionAmount: CREATED_PORTION_AMOUNT,
            defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
        };
        expect(page).toMatchObject({ data: [expected] });
        expect(all).toMatchObject([expected]);
    });
});
