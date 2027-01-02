import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FavoriteRecipe } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { FavoriteRecipeService } from './favorite-recipe.service';

const BASE_URL = 'http://localhost:5300/api/v1/favorite-recipes';
const RECIPE_SERVINGS = 2;
const TOTAL_CALORIES = 320;
const TOTAL_TIME_MINUTES = 45;
const INGREDIENT_COUNT = 4;

let service: FavoriteRecipeService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [FavoriteRecipeService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(FavoriteRecipeService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('FavoriteRecipeService', () => {
    it('requests a trimmed search and preserves pagination and nutrition metadata', async () => {
        const data = [
            {
                ...createFavoriteRecipe(),
                totalFiber: 8,
                ingredientNames: ['Rice'],
                preferredServings: 0.5,
                servingRevision: 'r2',
                cookedWeightGrams: 220,
                totalAlcohol: 0,
                unknownNutrients: ['fiber'],
            },
        ];
        const expected = { data, page: 2, limit: 10, totalItems: 12, totalPages: 2 };
        const pending = firstValueFrom(service.getPage(2, undefined, '  Rice  '));
        const request = httpMock.expectOne(req => req.url === `${BASE_URL}/page`);
        expect(request.request.params.get('page')).toBe('2');
        expect(request.request.params.get('limit')).toBe('10');
        expect(request.request.params.get('search')).toBe('Rice');
        request.flush(expected);
        await expect(pending).resolves.toEqual(expected);
    });

    it('propagates errors when loading favorite recipes', async () => {
        const pending = firstValueFrom(service.getPage(1));
        httpMock
            .expectOne(req => req.url === `${BASE_URL}/page`)
            .flush('Unavailable', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });

    it('looks up only distinct recipe ids on the visible page', async () => {
        const { id, recipeId } = createFavoriteRecipe();
        const other = entityId<'recipe'>('second');
        const pending = firstValueFrom(service.getLookupPage([recipeId, other, recipeId]));
        const req = httpMock.expectOne(request => request.url === `${BASE_URL}/lookup`);
        expect(req.request.method).toBe('GET');
        expect(req.request.params.getAll('recipeIds')).toEqual([recipeId, other]);
        req.flush([{ id, recipeId }]);
        await expect(pending).resolves.toEqual([{ id, recipeId }]);
        await expect(firstValueFrom(service.getLookupPage([]))).resolves.toEqual([]);
    });

    it('propagates lookup failures without clearing stars', async () => {
        const pending = firstValueFrom(service.getLookupPage([createFavoriteRecipe().recipeId]));
        httpMock
            .expectOne(req => req.url === `${BASE_URL}/lookup`)
            .flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });

    it('saves and clears a portion against the reviewed serving revision', async () => {
        const favorite = { ...createFavoriteRecipe(), servingRevision: 'r2', preferredServings: 1.5 };
        const saved = firstValueFrom(service.add(favorite.recipeId, undefined, favorite.preferredServings, favorite.servingRevision));
        const add = httpMock.expectOne(BASE_URL);
        expect(add.request.body).toEqual({ recipeId: favorite.recipeId, preferredServings: 1.5, expectedServingRevision: 'r2' });
        add.flush(favorite);
        await expect(saved).resolves.toEqual(favorite);
        const reset = firstValueFrom(service.update(favorite.id, null, favorite.servingRevision));
        const update = httpMock.expectOne(`${BASE_URL}/${favorite.id}`);
        expect(update.request.method).toBe('PUT');
        expect(update.request.body).toEqual({ preferredServings: null, expectedServingRevision: 'r2' });
        update.flush({ ...favorite, preferredServings: null });
        await expect(reset).resolves.toMatchObject({ preferredServings: null });
    });
});

describe('Favorite recipe stars', () => {
    it('checks favorite state', async () => {
        const pending = firstValueFrom(service.isFavorite(entityId<'recipe'>('recipe-1')));

        const req = httpMock.expectOne(`${BASE_URL}/check/recipe-1`);
        expect(req.request.method).toBe('GET');
        req.flush(true);
        await expect(pending).resolves.toBe(true);
    });

    it('propagates favorite check failures', () => {
        const next = vi.fn();
        const error = vi.fn();
        service.isFavorite(entityId<'recipe'>('recipe-1')).subscribe({ next, error });

        const req = httpMock.expectOne(`${BASE_URL}/check/recipe-1`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        expect(next).not.toHaveBeenCalled();
        expect(error).toHaveBeenCalledWith(expect.objectContaining({ status: HttpStatusCode.InternalServerError }));
    });

    it('adds favorite recipe with optional name', async () => {
        const favorite = createFavoriteRecipe();

        const pending = firstValueFrom(service.add(entityId<'recipe'>('recipe-1'), 'Soup'));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.body).toEqual({ recipeId: 'recipe-1', name: 'Soup' });
        req.flush(favorite);
        await expect(pending).resolves.toEqual(favorite);
    });

    it('removes favorite recipe', () => {
        service.remove(entityId<'favorite-recipe'>('favorite-1')).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/favorite-1`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });
});

function createFavoriteRecipe(): FavoriteRecipe {
    return {
        id: entityId<'favorite-recipe'>('favorite-1'),
        recipeId: entityId<'recipe'>('recipe-1'),
        name: 'Soup',
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        recipeName: 'Soup',
        imageUrl: null,
        totalCalories: TOTAL_CALORIES,
        servings: RECIPE_SERVINGS,
        totalTimeMinutes: TOTAL_TIME_MINUTES,
        ingredientCount: INGREDIENT_COUNT,
    };
}

describe('FavoriteRecipeService mutation failures', () => {
    it.each(['add', 'remove'] as const)('propagates %s failure', async operation => {
        const request: Observable<unknown> =
            operation === 'add' ? service.add(entityId<'recipe'>('recipe-1')) : service.remove(entityId<'favorite-recipe'>('favorite-1'));
        const pending = firstValueFrom(request);
        httpMock
            .expectOne(req => req.method === (operation === 'add' ? 'POST' : 'DELETE'))
            .flush({}, { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' });
        await expect(pending).rejects.toBeInstanceOf(HttpErrorResponse);
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });
});

it('propagates a serving revision conflict without erasing the reviewed portion', async () => {
    const favorite = createFavoriteRecipe();
    const pending = firstValueFrom(service.update(favorite.id, null, 'reviewed'));
    const request = httpMock.expectOne({ method: 'PUT', url: `${BASE_URL}/${favorite.id}` });
    expect(request.request.body).toEqual({ preferredServings: null, expectedServingRevision: 'reviewed' });
    request.flush({}, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
    await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
});
