import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FavoriteMeal } from '../../../shared/models/meal.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FavoriteMealService } from './favorite-meal.service';

const PAGE_SIZE = 10;
const BASE_URL = 'http://localhost:5300/api/v1/favorite-meals';

const favoriteMeal: FavoriteMeal = {
    id: entityId<'favorite-meal'>('favorite-1'),
    mealId: entityId<'meal'>('meal-1'),
    name: 'Lunch',
    createdAtUtc: utcInstant('2026-05-14T10:00:00Z'),
    mealDate: utcInstant('2026-05-14T09:00:00Z'),
    mealType: 'Lunch',
    totalCalories: 500,
    totalProteins: 30,
    totalFats: 20,
    totalCarbs: 50,
    itemCount: 2,
};

let service: FavoriteMealService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [FavoriteMealService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FavoriteMealService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('FavoriteMealService', () => {
    it('restores the original favorite by ID without creating a replacement', async () => {
        const pending = firstValueFrom(service.restore(favoriteMeal.id));
        const request = httpMock.expectOne(`${BASE_URL}/${favoriteMeal.id}/restore`);
        expect(request.request.method).toBe('POST');
        request.flush(favoriteMeal);
        await expect(pending).resolves.toEqual(favoriteMeal);
    });
    it('requests a bounded server page and passes a trimmed search', () => {
        service.getPage(2, PAGE_SIZE, ' rice ').subscribe();
        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/page`);
        expect(req.request.params.get('page')).toBe('2');
        expect(req.request.params.get('limit')).toBe('10');
        expect(req.request.params.get('search')).toBe('rice');
        req.flush({ data: [favoriteMeal], page: 2, limit: 10, totalPages: 2, totalItems: 11 });
    });
    it('propagates page errors instead of disguising them as an empty favorite list', () => {
        let failed = false;
        service.getPage(1).subscribe({
            error: () => {
                failed = true;
            },
        });
        httpMock.expectOne(request => request.url === `${BASE_URL}/page`).flush('offline', { status: 500, statusText: 'Error' });
        expect(failed).toBe(true);
    });

    it('keeps ordered item names and photos and fills missing favorite titles and meal types', async () => {
        const pending = firstValueFrom(service.getPage(1, PAGE_SIZE));
        const stored = {
            ...favoriteMeal,
            itemNames: ['Roasted peppers', 'Brown rice'],
            itemImageUrls: ['https://cdn.example.test/peppers.jpg', 'https://cdn.example.test/rice.jpg'],
        };
        const unnamed = {
            ...favoriteMeal,
            id: entityId<'favorite-meal'>('favorite-2'),
            mealId: entityId<'meal'>('meal-2'),
            name: undefined,
            mealType: undefined,
        };
        const page = { data: [stored, unnamed], page: 1, limit: PAGE_SIZE, totalPages: 1, totalItems: 2 };
        httpMock.expectOne(request => request.url === `${BASE_URL}/page` && request.method === 'GET').flush(page);

        await expect(pending).resolves.toEqual({ ...page, data: [stored, { ...unnamed, name: null, mealType: null }] });
    });
});

describe('FavoriteMealService mutations and legacy reads', () => {
    it('should get all favorite meals', async () => {
        const pending = firstValueFrom(service.getLookupPage());
        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('limit') === '100');
        expect(req.request.method).toBe('GET');
        req.flush({ data: [favoriteMeal], page: 1, limit: 100, totalPages: 1, totalItems: 1 });
        await expect(pending).resolves.toEqual([favoriteMeal]);
    });

    it('loads every bounded page for lookup consumers', async () => {
        const secondFavorite = { ...favoriteMeal, id: entityId<'favorite-meal'>('favorite-2'), mealId: entityId<'meal'>('meal-2') };
        const pending = firstValueFrom(service.getLookupPage());

        httpMock
            .expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('page') === '1')
            .flush({ data: [favoriteMeal], page: 1, limit: 100, totalPages: 2, totalItems: 2 });
        httpMock
            .expectOne(request => request.url === `${BASE_URL}/page` && request.params.get('page') === '2')
            .flush({ data: [secondFavorite], page: 2, limit: 100, totalPages: 2, totalItems: 2 });
        await expect(pending).resolves.toEqual([favoriteMeal, secondFavorite]);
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

    it('should check favorite state by meal id', async () => {
        const pending = firstValueFrom(service.isFavorite(entityId<'meal'>('meal-1')));

        const req = httpMock.expectOne(`${BASE_URL}/check/meal-1`);
        expect(req.request.method).toBe('GET');
        req.flush(true);
        await expect(pending).resolves.toBe(true);
    });

    it('propagates favorite check failures', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.isFavorite(entityId<'meal'>('meal-1')).subscribe({ next, error });

        const req = httpMock.expectOne(`${BASE_URL}/check/meal-1`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: HttpStatusCode.InternalServerError }));
    });

    it('should add favorite meal with optional name', async () => {
        const pending = firstValueFrom(service.add(entityId<'meal'>('meal-1'), 'Lunch'));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ mealId: 'meal-1', name: 'Lunch' });
        req.flush(favoriteMeal);
        await expect(pending).resolves.toEqual(favoriteMeal);
    });

    it('should rethrow add favorite errors', async () => {
        const pending = firstValueFrom(service.add(entityId<'meal'>('meal-1')));

        const req = httpMock.expectOne(BASE_URL);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });

    it('should remove favorite meal by favorite id', () => {
        service.remove(entityId<'favorite-meal'>('favorite-1')).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/favorite-1`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });

    it('should rethrow remove favorite errors', async () => {
        const pending = firstValueFrom(service.remove(entityId<'favorite-meal'>('favorite-1')));

        const req = httpMock.expectOne(`${BASE_URL}/favorite-1`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

describe('FavoriteMealService restore failures', () => {
    it.each([HttpStatusCode.Forbidden, HttpStatusCode.NotFound, HttpStatusCode.Conflict, HttpStatusCode.InternalServerError])(
        'propagates HTTP %s without inventing a restored favorite',
        async status => {
            const pending = firstValueFrom(service.restore(entityId<'favorite-meal'>('removed')));
            httpMock.expectOne(`${BASE_URL}/removed/restore`).flush({}, { status, statusText: 'failure' });
            await expect(pending).rejects.toMatchObject({ status });
        },
    );
});
