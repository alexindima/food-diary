import { HttpErrorResponse, HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import type { RecipeHttpResponse } from '../../../shared/api/sdk/generated/model/recipe-http-response';
import type { PageOf } from '../../../shared/models/page-of.data';
import { type Recipe, type RecipeDto, RecipeVisibility } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeSelectFacade } from '../lib/recipe-select.facade';
import { RecipeService } from './recipe.service';
import { RECIPE_API_LIMITS } from './recipe-api.tokens';

const BASE_URL = 'http://localhost:5300/api/v1/recipes';
const RECIPE_SERVINGS = 2;
const RECIPE_TOTAL_CALORIES = 350;
const RECIPE_TOTAL_PROTEINS = 40;
const RECIPE_TOTAL_FATS = 12;
const RECIPE_TOTAL_CARBS = 15;
const RECIPE_TOTAL_FIBER = 4;
const DEFAULT_PAGE_LIMIT = 10;
const DEFAULT_RECENT_LIMIT = 10;
const DEFAULT_OVERVIEW_RECENT_LIMIT = 10;
const DEFAULT_OVERVIEW_FAVORITE_LIMIT = 10;
const RECENT_RECIPES_LIMIT = 5;
const OVERRIDE_RECENT_LIMIT = 7;
const OVERRIDE_OVERVIEW_RECENT_LIMIT = 8;
const OVERRIDE_OVERVIEW_FAVORITE_LIMIT = 9;
const NEW_RECIPE_PREP_MINUTES = 10;
const NEW_RECIPE_COOK_MINUTES = 20;
const NEW_RECIPE_SERVINGS = 4;
const MOCK_RECIPE: Recipe = {
    id: entityId<'recipe'>('r1'),
    name: 'Grilled Chicken Salad',
    description: null,
    comment: null,
    category: null,
    imageUrl: null,
    imageAssetId: null,
    prepTime: null,
    cookTime: null,
    servings: RECIPE_SERVINGS,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-01-01'),
    isOwnedByCurrentUser: true,
    totalCalories: RECIPE_TOTAL_CALORIES,
    totalProteins: RECIPE_TOTAL_PROTEINS,
    totalFats: RECIPE_TOTAL_FATS,
    totalCarbs: RECIPE_TOTAL_CARBS,
    totalFiber: RECIPE_TOTAL_FIBER,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    steps: [],
};
const PUBLICATION_RECIPE_RESPONSE = {
    id: MOCK_RECIPE.id,
    name: MOCK_RECIPE.name,
    servings: MOCK_RECIPE.servings,
    visibility: MOCK_RECIPE.visibility,
    usageCount: MOCK_RECIPE.usageCount,
    createdAt: MOCK_RECIPE.createdAt,
    isOwnedByCurrentUser: MOCK_RECIPE.isOwnedByCurrentUser,
    isNutritionAutoCalculated: MOCK_RECIPE.isNutritionAutoCalculated,
    steps: [],
} satisfies RecipeHttpResponse;
const MOCK_PAGE: PageOf<Recipe> = {
    data: [MOCK_RECIPE],
    page: 1,
    limit: DEFAULT_PAGE_LIMIT,
    totalPages: 1,
    totalItems: 1,
};

let service: RecipeService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [RecipeService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(RecipeService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('RecipeService query', () => {
    it('should query recipes with pagination params', async () => {
        const pending = firstValueFrom(service.query(1, DEFAULT_PAGE_LIMIT));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('page')).toBe('1');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_RECENT_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('true');
        req.flush(MOCK_PAGE);
        await expect(pending).resolves.toEqual(MOCK_PAGE);
    });

    it('should include search filter in query params', () => {
        const filters = { search: 'salad' };

        service.query(1, DEFAULT_PAGE_LIMIT, filters, false).subscribe();

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('search')).toBe('salad');
        expect(req.request.params.get('includePublic')).toBe('false');
        req.flush(MOCK_PAGE);
    });

    it('should return empty PageOf on query failure', async () => {
        const pending = firstValueFrom(service.query(1, DEFAULT_PAGE_LIMIT));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).resolves.toEqual({ data: [], page: 1, limit: DEFAULT_PAGE_LIMIT, totalPages: 0, totalItems: 0 });
    });

    it('propagates HTTP failures to the recipe picker through its facade', async () => {
        const filters = { search: 'salad', category: 'Dinner' };
        const pending = firstValueFrom(TestBed.inject(RecipeSelectFacade).query(1, DEFAULT_PAGE_LIMIT, filters, false));
        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('search')).toBe('salad');
        expect(req.request.params.get('category')).toBe('Dinner');
        expect(req.request.params.get('includePublic')).toBe('false');

        req.flush('Service Unavailable', { status: HttpStatusCode.ServiceUnavailable, statusText: 'Service Unavailable' });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
    });
});

describe('RecipeService reads', () => {
    it('should get recipe by id with includePublic param', async () => {
        const pending = firstValueFrom(service.getById(entityId<'recipe'>('r1')));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/r1` && r.method === 'GET');
        expect(req.request.params.get('includeDraft')).toBe('false');
        expect(req.request.params.get('includePublic')).toBe('true');
        req.flush(MOCK_RECIPE);
        await expect(pending).resolves.toEqual(MOCK_RECIPE);
    });

    it('should get recipe by id with includePublic false', async () => {
        const pending = firstValueFrom(service.getById(entityId<'recipe'>('r1'), false));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/r1` && r.method === 'GET');
        expect(req.request.params.get('includeDraft')).toBe('false');
        expect(req.request.params.get('includePublic')).toBe('false');
        req.flush(MOCK_RECIPE);
        await expect(pending).resolves.toEqual(MOCK_RECIPE);
    });

    it.each(['ChangesRequested', null] as const)(
        'preserves the publication status %s returned by the recipe API',
        async publicationStatus => {
            const result = firstValueFrom(service.getById(MOCK_RECIPE.id, false));
            const request = httpMock.expectOne({
                method: 'GET',
                url: `${BASE_URL}/${MOCK_RECIPE.id}?includePublic=false&includeDraft=false`,
            });
            const response: RecipeHttpResponse = { ...PUBLICATION_RECIPE_RESPONSE, publicationStatus };
            request.flush(response);

            await expect(result).resolves.toMatchObject({ id: MOCK_RECIPE.id, publicationStatus });
        },
    );

    it('returns an unavailable recipe for an unsupported publication status', async () => {
        const result = firstValueFrom(service.getById(MOCK_RECIPE.id, false));
        const request = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${MOCK_RECIPE.id}?includePublic=false&includeDraft=false` });
        const response: RecipeHttpResponse = { ...PUBLICATION_RECIPE_RESPONSE, publicationStatus: 'Unknown' };
        request.flush(response);

        await expect(result).resolves.toBeNull();
    });

    it('should return null on getById failure', async () => {
        const pending = firstValueFrom(service.getById(entityId<'recipe'>('r1')));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/r1` && r.method === 'GET');
        req.flush('Not Found', { status: HttpStatusCode.NotFound, statusText: 'Not Found' });
        await expect(pending).resolves.toBeNull();
    });

    it.each([HttpStatusCode.NotFound, HttpStatusCode.ServiceUnavailable])('preserves the failed editor read status %s', async status => {
        const pending = firstValueFrom(service.getForEdit(MOCK_RECIPE.id));
        const request = httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${MOCK_RECIPE.id}?includePublic=false&includeDraft=true` });
        request.flush('Read failed', { status, statusText: 'Read failed' });
        await expect(pending).rejects.toMatchObject({ status });
    });
});

it('loads a private cooked recipe with ordered galleries and distinct ingredient quantities', async () => {
    const id = entityId<'recipe'>('00000000-0000-4000-8000-000000000100');
    const productId = '00000000-0000-4000-8000-000000000200';
    const nestedRecipeId = '00000000-0000-4000-8000-000000000300';
    const recipePhotos = [
        { imageAssetId: '00000000-0000-4000-8000-000000000401', imageUrl: '/recipes/salad-cover.jpg' },
        { imageAssetId: '00000000-0000-4000-8000-000000000402', imageUrl: '/recipes/salad-served.jpg' },
    ];
    const stepPhotos = [
        { imageAssetId: '00000000-0000-4000-8000-000000000501', imageUrl: '/recipes/chicken-grilling.jpg' },
        { imageAssetId: '00000000-0000-4000-8000-000000000502', imageUrl: '/recipes/chicken-grilled.jpg' },
    ];
    const response: RecipeHttpResponse = {
        ...MOCK_RECIPE,
        id,
        category: 'salads',
        cookTime: NEW_RECIPE_COOK_MINUTES,
        imageUrl: requiredItem(recipePhotos, 0).imageUrl,
        imageAssetId: requiredItem(recipePhotos, 0).imageAssetId,
        images: recipePhotos,
        qualityGrade: 'yellow',
        qualityScore: 62,
        steps: [
            {
                id: '00000000-0000-4000-8000-000000000600',
                stepNumber: 1,
                title: 'Grill the chicken',
                instruction: 'Grill the chicken, then toss with dressing and salt.',
                imageUrl: requiredItem(stepPhotos, 0).imageUrl,
                imageAssetId: requiredItem(stepPhotos, 0).imageAssetId,
                images: stepPhotos,
                ingredients: [
                    {
                        id: '00000000-0000-4000-8000-000000000601',
                        productId,
                        productName: 'Chicken',
                        amount: 180,
                        productBaseUnit: 'G',
                    },
                    {
                        id: '00000000-0000-4000-8000-000000000602',
                        nestedRecipeId,
                        nestedRecipeName: 'Dressing',
                        nestedRecipeServings: 4,
                        amount: 1.5,
                    },
                    { id: '00000000-0000-4000-8000-000000000603', textName: 'Salt', amount: 0, amountText: 'to taste' },
                ],
            },
        ],
    };
    const result = firstValueFrom(service.getById(id, false));
    const request = httpMock.expectOne(req => req.url === `${BASE_URL}/${id}` && req.method === 'GET');
    expect(request.request.params.get('includePublic')).toBe('false');
    request.flush(response);

    await expect(result).resolves.toMatchObject({
        id,
        category: 'salads',
        visibility: RecipeVisibility.Private,
        qualityGrade: 'yellow',
        cookTime: NEW_RECIPE_COOK_MINUTES,
        imageAssetId: requiredItem(recipePhotos, 0).imageAssetId,
        images: recipePhotos,
        steps: [
            {
                imageAssetId: requiredItem(stepPhotos, 0).imageAssetId,
                images: stepPhotos,
                ingredients: [
                    { kind: 'product', productId, amount: 180, productBaseUnit: 'G' },
                    { kind: 'recipe', nestedRecipeId, amount: 1.5, nestedRecipeServings: 4 },
                    { kind: 'text', textName: 'Salt', amount: 0, amountText: 'to taste' },
                ],
            },
        ],
    });
});

describe('RecipeService mutations', () => {
    it('should create recipe', async () => {
        const createData = createRecipeDto('New Recipe');

        const pending = firstValueFrom(service.create(createData));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(req.request.body).toEqual(createData);
        req.flush(MOCK_RECIPE);
        await expect(pending).resolves.toEqual(MOCK_RECIPE);
    });

    it('should update recipe via PATCH', async () => {
        const updateData = createRecipeDto('Updated Recipe');

        const pending = firstValueFrom(service.update(entityId<'recipe'>('r1'), updateData, 'seen'));

        const req = httpMock.expectOne(`${BASE_URL}/r1?expectedRevision=seen`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({ ...updateData, clearPrepTime: false, clearCookTime: false, clearCookedWeightGrams: false });
        req.flush(MOCK_RECIPE);
        await expect(pending).resolves.toEqual(MOCK_RECIPE);
    });

    it('clears cooked weight only on an explicit edit and preserves the editor revision', async () => {
        const update = { ...createRecipeDto('Soup'), cookedWeightGrams: null };
        const pending = firstValueFrom(service.update(entityId<'recipe'>('r1'), update, 'original'));
        const req = httpMock.expectOne(`${BASE_URL}/r1?expectedRevision=original`);
        expect(req.request.body).toMatchObject({ cookedWeightGrams: null, clearCookedWeightGrams: true });
        req.flush(MOCK_RECIPE);
        await pending;
    });

    it('updates cooked weight against the opened revision without replacing any recipe content', async () => {
        const grams = 515.5;
        const pending = firstValueFrom(service.updateCookedWeight(MOCK_RECIPE, grams, 'original'));
        const request = httpMock.expectOne(`${BASE_URL}/r1?expectedRevision=original`);
        expect(request.request.method).toBe('PATCH');
        expect(request.request.body).toEqual({ cookedWeightGrams: 515.5, calculateNutritionAutomatically: true });
        request.flush({ ...MOCK_RECIPE, cookedWeightGrams: 515.5 });
        const updated = await pending;
        expect(updated.cookedWeightGrams).toBe(grams);
    });

    it.each([
        { manualFiber: null, expectedFiber: 3 },
        { manualFiber: 0, expectedFiber: 0 },
    ])(
        'uses whole recipe totals while preserving an explicit manual fiber value of $manualFiber',
        async ({ manualFiber, expectedFiber }) => {
            const manual = { ...MOCK_RECIPE, isNutritionAutoCalculated: false, totalFiber: 3, manualFiber };
            const grams = 500;
            const pending = firstValueFrom(service.updateCookedWeight(manual, grams, 'manual'));
            const request = httpMock.expectOne(`${BASE_URL}/r1?expectedRevision=manual`);
            expect(request.request.body).toEqual({
                cookedWeightGrams: 500,
                calculateNutritionAutomatically: false,
                manualCalories: manual.totalCalories,
                manualProteins: manual.totalProteins,
                manualFats: manual.totalFats,
                manualCarbs: manual.totalCarbs,
                manualFiber: expectedFiber,
                manualAlcohol: 0,
            });
            request.flush(manual);
            await pending;
        },
    );

    it('should delete recipe by id', () => {
        service.deleteById(entityId<'recipe'>('r1')).subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/r1`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });

    it('should duplicate recipe', async () => {
        const pending = firstValueFrom(service.duplicate(entityId<'recipe'>('r1')));

        const req = httpMock.expectOne(`${BASE_URL}/r1/duplicate`);
        expect(req.request.method).toBe('POST');
        expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(req.request.body).toBeNull();
        req.flush(MOCK_RECIPE);
        await expect(pending).resolves.toEqual(MOCK_RECIPE);
    });
});

describe('RecipeService recent', () => {
    it('should get recent recipes with default params', async () => {
        const recentRecipes = [MOCK_RECIPE];

        const pending = firstValueFrom(service.getRecent());

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_PAGE_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('true');
        req.flush(recentRecipes);
        await expect(pending).resolves.toEqual(recentRecipes);
    });

    it('should get recent recipes with custom params', () => {
        service.getRecent(RECENT_RECIPES_LIMIT, false).subscribe();

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        expect(req.request.params.get('limit')).toBe(String(RECENT_RECIPES_LIMIT));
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

describe('RecipeService defaults', () => {
    it('should use injected overview limits by default', async () => {
        const pending = firstValueFrom(service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT }));

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(req.request.params.get('recentLimit')).toBe(String(DEFAULT_OVERVIEW_RECENT_LIMIT));
        expect(req.request.params.get('favoriteLimit')).toBe(String(DEFAULT_OVERVIEW_FAVORITE_LIMIT));
        req.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: MOCK_PAGE,
        });
        const result = await pending;
        expect(result.recentItems).toEqual([]);
    });

    it('should allow recipe API limits to be overridden through DI', () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                RecipeService,
                provideHttpClient(),
                provideHttpClientTesting(),
                {
                    provide: RECIPE_API_LIMITS,
                    useValue: {
                        recent: OVERRIDE_RECENT_LIMIT,
                        overviewRecent: OVERRIDE_OVERVIEW_RECENT_LIMIT,
                        overviewFavorite: OVERRIDE_OVERVIEW_FAVORITE_LIMIT,
                    },
                },
            ],
        });
        service = TestBed.inject(RecipeService);
        httpMock = TestBed.inject(HttpTestingController);

        service.getRecent().subscribe();
        const recentReq = httpMock.expectOne(r => r.url === `${BASE_URL}/recent` && r.method === 'GET');
        expect(recentReq.request.params.get('limit')).toBe(String(OVERRIDE_RECENT_LIMIT));
        recentReq.flush([]);

        service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT }).subscribe();
        const overviewReq = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(overviewReq.request.params.get('recentLimit')).toBe(String(OVERRIDE_OVERVIEW_RECENT_LIMIT));
        expect(overviewReq.request.params.get('favoriteLimit')).toBe(String(OVERRIDE_OVERVIEW_FAVORITE_LIMIT));
        overviewReq.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: MOCK_PAGE,
        });
    });
});

describe('RecipeService overview', () => {
    it('requests serving summaries and excludes the recipe under edit before paging', async () => {
        const excludedRecipeId = '66d3b4f1-d384-4cd6-8701-c794152f273e';
        const pending = firstValueFrom(
            service.queryOverview({
                page: 1,
                limit: DEFAULT_PAGE_LIMIT,
                picker: true,
                excludedRecipeId,
                filters: { caloriesTo: RECIPE_TOTAL_CALORIES },
                scope: 'favorites',
            }),
        );
        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(req.request.params.get('picker')).toBe('true');
        expect(req.request.params.get('excludedRecipeId')).toBe(excludedRecipeId);
        expect(req.request.params.get('caloriesTo')).toBe(String(RECIPE_TOTAL_CALORIES));
        expect(req.request.params.get('scope')).toBe('favorites');
        const summary = { ...MOCK_RECIPE, servingRevision: 'v2' };
        req.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: { ...MOCK_PAGE, data: [summary] },
        });
        const result = await pending;
        expect(result.allRecipes.data).toEqual([summary]);
    });

    it('should query overview with trimmed search, includePublic flag, and custom limits', async () => {
        const pending = firstValueFrom(
            service.queryOverview({
                page: 1,
                limit: DEFAULT_PAGE_LIMIT,
                filters: { search: ' salad ' },
                includePublic: false,
                recentLimit: OVERRIDE_OVERVIEW_RECENT_LIMIT,
                favoriteLimit: OVERRIDE_OVERVIEW_FAVORITE_LIMIT,
            }),
        );

        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(req.request.params.get('page')).toBe('1');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_PAGE_LIMIT));
        expect(req.request.params.get('includePublic')).toBe('false');
        expect(req.request.params.get('recentLimit')).toBe(String(OVERRIDE_OVERVIEW_RECENT_LIMIT));
        expect(req.request.params.get('favoriteLimit')).toBe(String(OVERRIDE_OVERVIEW_FAVORITE_LIMIT));
        expect(req.request.params.get('search')).toBe('salad');
        expect(req.request.params.has('picker')).toBe(false);
        expect(req.request.params.has('excludedRecipeId')).toBe(false);
        req.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: MOCK_PAGE,
        });
        const result = await pending;
        expect(result.allRecipes).toEqual(MOCK_PAGE);
    });

    it('omits blank overview search and propagates failures to the page error state', async () => {
        const pending = firstValueFrom(service.queryOverview({ page: 1, limit: DEFAULT_PAGE_LIMIT, filters: { search: '   ' } }));
        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview` && r.method === 'GET');
        expect(req.request.params.has('search')).toBe(false);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

function createRecipeDto(name: string): RecipeDto {
    return {
        name,
        prepTime: NEW_RECIPE_PREP_MINUTES,
        cookTime: NEW_RECIPE_COOK_MINUTES,
        servings: NEW_RECIPE_SERVINGS,
        visibility: RecipeVisibility.Private,
        calculateNutritionAutomatically: true,
        steps: [],
    };
}

describe('RecipeService mutation failures and filters', () => {
    it.each(['create', 'update', 'delete', 'duplicate'] as const)('propagates %s errors to the caller', async operation => {
        const requests = {
            create: (): Observable<unknown> => service.create(createRecipeDto('Rice')),
            update: (): Observable<unknown> => service.update(entityId<'recipe'>('r1'), createRecipeDto('Rice'), 'seen'),
            delete: (): Observable<unknown> => service.deleteById(entityId<'recipe'>('r1')),
            duplicate: (): Observable<unknown> => service.duplicate(entityId<'recipe'>('r1')),
        };
        vi.useFakeTimers();
        try {
            const pending = firstValueFrom(requests[operation]());
            const failure = { status: HttpStatusCode.ServiceUnavailable, statusText: 'Unavailable' };
            const initial = httpMock.expectOne(req => req.url.startsWith(BASE_URL));
            initial.flush({}, failure);
            if (operation === 'create' || operation === 'duplicate') {
                const key = initial.request.headers.get('Idempotency-Key');
                expect(key).toBeTruthy();
                vi.runOnlyPendingTimers();
                const retry = httpMock.expectOne({ method: 'POST', url: initial.request.url });
                expect(retry.request.headers.get('Idempotency-Key')).toBe(key);
                expect(retry.request.body).toEqual(initial.request.body);
                retry.flush({}, failure);
            }
            await expect(pending).rejects.toBeInstanceOf(HttpErrorResponse);
            await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.ServiceUnavailable });
        } finally {
            vi.useRealTimers();
        }
    });

    it('sends structured filters including false and zero without dropping them', () => {
        service
            .queryOverview({
                page: 1,
                limit: DEFAULT_PAGE_LIMIT,
                includePublic: false,
                filters: { category: '  Soup  ', maxTotalTime: 0, caloriesFrom: 0, caloriesTo: 120, hasImage: false },
            })
            .subscribe();
        const request = httpMock.expectOne(req => req.url.endsWith('/overview'));
        expect(request.request.params.get('category')).toBe('Soup');
        expect(request.request.params.get('maxTotalTime')).toBe('0');
        expect(request.request.params.get('caloriesFrom')).toBe('0');
        expect(request.request.params.get('caloriesTo')).toBe('120');
        expect(request.request.params.get('hasImage')).toBe('false');
        expect(request.request.params.get('includePublic')).toBe('false');
        request.flush({
            recentItems: [],
            favoriteItems: [],
            favoriteTotalCount: 0,
            allRecipes: { data: [], page: 1, limit: 10, totalPages: 0, totalItems: 0 },
        });
    });
});
