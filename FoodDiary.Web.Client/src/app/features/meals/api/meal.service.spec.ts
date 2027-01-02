import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import type { MealHttpResponse } from '../../../shared/api/sdk/generated/model/meal-http-response';
import {
    type MealFilters,
    type MealItemResponseDto,
    type MealManageDto,
    type MealResponseDto,
    MealSourceType,
} from '../../../shared/models/meal.data';
import type { PageOf } from '../../../shared/models/page-of.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { BrowserPerformanceService } from '../../../shared/platform/browser-performance.service';
import { MealService } from './meal.service';

const BASE_URL = 'http://localhost:5300/api/v1/meals';
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 10;
const TOTAL_CALORIES = 500;
const PRE_MEAL_SATIETY_LEVEL = 3;
const POST_MEAL_SATIETY_LEVEL = 4;
const AI_TOTAL_CALORIES = 319.2;
const AI_TOTAL_PROTEINS = 9.9;
const AI_TOTAL_FATS = 4.8;
const AI_TOTAL_CARBS = 67.09;
const AI_TOTAL_FIBER = 13.79;
const MANUAL_TOTAL_CALORIES = 350;
const MOCK_MEAL_DTO = {
    id: entityId<'meal'>('m1'),
    date: utcInstant('2026-03-28'),
    mealType: 'Lunch',
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    totalCalories: TOTAL_CALORIES,
    totalProteins: 40,
    totalFats: 20,
    totalCarbs: 30,
    totalFiber: 5,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    manualCalories: null,
    manualProteins: null,
    manualFats: null,
    manualCarbs: null,
    manualFiber: null,
    manualAlcohol: null,
    preMealSatietyLevel: PRE_MEAL_SATIETY_LEVEL,
    postMealSatietyLevel: POST_MEAL_SATIETY_LEVEL,
    items: [],
    aiSessions: [],
} satisfies MealResponseDto;
const MOCK_PAGE_DTO: PageOf<MealResponseDto> = {
    data: [MOCK_MEAL_DTO],
    page: DEFAULT_PAGE,
    limit: DEFAULT_LIMIT,
    totalPages: 1,
    totalItems: 1,
};
const DEFAULT_FILTERS: MealFilters = {
    dateFrom: '2026-03-01',
    dateTo: '2026-03-31',
};

let service: MealService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [MealService, provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(MealService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('MealService query', () => {
    it('should query meals with pagination and filters', async () => {
        const pending = firstValueFrom(service.query(DEFAULT_PAGE, DEFAULT_LIMIT, DEFAULT_FILTERS));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        expect(req.request.params.get('page')).toBe('1');
        expect(req.request.params.get('limit')).toBe(String(DEFAULT_LIMIT));
        expect(req.request.params.get('dateFrom')).toBe('2026-03-01');
        expect(req.request.params.get('dateTo')).toBe('2026-03-31');
        req.flush(MOCK_PAGE_DTO);
        const result = await pending;
        expect(result.page).toBe(DEFAULT_PAGE);
        expect(result.limit).toBe(DEFAULT_LIMIT);
        expect(result.data).toHaveLength(1);
        expect(requiredItem(result.data, 0).id).toBe('m1');
    });

    it('should map meal response to meal on query', async () => {
        const pending = firstValueFrom(service.query(DEFAULT_PAGE, DEFAULT_LIMIT, DEFAULT_FILTERS));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        req.flush(MOCK_PAGE_DTO);
        const result = await pending;
        const meal = requiredItem(result.data, 0);
        expect(meal.totalCalories).toBe(TOTAL_CALORIES);
        expect(meal.totalAlcohol).toBe(0);
        expect(meal.isNutritionAutoCalculated).toBe(true);
        expect(meal.preMealSatietyLevel).toBe(PRE_MEAL_SATIETY_LEVEL);
        expect(meal.postMealSatietyLevel).toBe(POST_MEAL_SATIETY_LEVEL);
        expect(meal.items).toEqual([]);
        expect(meal.aiSessions).toEqual([]);
    });

    it('should rethrow query errors', async () => {
        const pending = firstValueFrom(service.query(DEFAULT_PAGE, DEFAULT_LIMIT, DEFAULT_FILTERS));

        const req = httpMock.expectOne(r => r.url === BASE_URL && r.method === 'GET');
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

describe('MealService reads', () => {
    it('should get meal by id', async () => {
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));

        const req = httpMock.expectOne(`${BASE_URL}/m1`);
        expect(req.request.method).toBe('GET');
        req.flush(MOCK_MEAL_DTO);
        const result = await pending;
        expect(result).not.toBeNull();
        expect(result?.id).toBe('m1');
        expect(result?.date).toBe('2026-03-28');
        expect(result?.mealType).toBe('LUNCH');
    });

    it('should return null on getById error', async () => {
        const pending = firstValueFrom(service.getById(entityId<'meal'>('nonexistent')));

        const req = httpMock.expectOne(`${BASE_URL}/nonexistent`);
        req.flush('Not Found', { status: 404, statusText: 'Not Found' });
        await expect(pending).resolves.toBeNull();
    });

    it('should normalize API meal type casing', async () => {
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));

        const req = httpMock.expectOne(`${BASE_URL}/m1`);
        req.flush({ ...MOCK_MEAL_DTO, mealType: 'Lunch' });
        const result = await pending;
        expect(result?.mealType).toBe('LUNCH');
    });
});

describe('MealService AI nutrition mapping', () => {
    it.each([
        { calories: AI_TOTAL_CALORIES, automatic: true },
        { calories: MANUAL_TOTAL_CALORIES, automatic: false },
    ])('restores automatic=$automatic for a legacy AI-only meal with $calories saved calories', async ({ calories, automatic }) => {
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/m1` }).flush(createAiOnlyMeal(calories));
        await expect(pending).resolves.toMatchObject({ isNutritionAutoCalculated: automatic });
    });

    it('recognizes matching nutrition across multiple saved sessions even when the first session found no items', async () => {
        const baseMeal = createAiOnlyMeal(AI_TOTAL_CALORIES);
        const session = requiredItem(baseMeal.aiSessions, 0);
        const toppingCalories = 32.5;
        const toppingCarbs = 7.25;
        const savedCalories = 351.7;
        const savedCarbs = 74.34;
        const meal = {
            ...baseMeal,
            totalCalories: savedCalories,
            totalCarbs: savedCarbs,
            manualCalories: savedCalories,
            manualCarbs: savedCarbs,
            aiSessions: [
                { ...session, id: 'empty-session', items: [] },
                session,
                {
                    ...session,
                    id: 'topping-session',
                    items: [
                        {
                            id: 'ai-topping',
                            sessionId: 'topping-session',
                            nameEn: 'Maple syrup',
                            amount: 12.5,
                            unit: 'g',
                            calories: toppingCalories,
                            proteins: 0,
                            fats: 0,
                            carbs: toppingCarbs,
                            fiber: 0,
                            alcohol: 0,
                        },
                    ],
                },
            ],
        } satisfies MealResponseDto;
        const pending = firstValueFrom(service.getById(entityId<'meal'>(meal.id)));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${meal.id}` }).flush(meal);

        await expect(pending).resolves.toMatchObject({
            isNutritionAutoCalculated: true,
            totalCalories: savedCalories,
            totalCarbs: savedCarbs,
            aiSessions: [
                { id: 'empty-session', items: [] },
                { id: session.id, items: [{ nameEn: 'Banana porridge' }] },
                { id: 'topping-session', items: [{ nameEn: 'Maple syrup', calories: toppingCalories, carbs: toppingCarbs }] },
            ],
        });
    });
});

describe('MealService legacy recognition and nutrition fields', () => {
    it('recovers automatic recognition totals when the stored manual fields are null', async () => {
        const meal = {
            ...createAiOnlyMeal(AI_TOTAL_CALORIES),
            date: '2026-05-03T00:30:00Z',
            manualCalories: null,
            manualProteins: null,
            manualFats: null,
            manualCarbs: null,
            manualFiber: null,
            manualAlcohol: null,
            qualityGrade: 'yellow',
            qualityScore: 64,
        } satisfies MealResponseDto;
        const pending = firstValueFrom(service.getById(entityId<'meal'>(meal.id)));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${meal.id}` }).flush(meal);

        await expect(pending).resolves.toMatchObject({
            isNutritionAutoCalculated: true,
            date: utcInstant(meal.date),
            totalCalories: AI_TOTAL_CALORIES,
            totalProteins: AI_TOTAL_PROTEINS,
            totalFats: AI_TOTAL_FATS,
            totalCarbs: AI_TOTAL_CARBS,
            totalFiber: AI_TOTAL_FIBER,
            totalAlcohol: 0,
            manualCalories: null,
            manualProteins: null,
            qualityGrade: 'yellow',
            qualityScore: meal.qualityScore,
        });
    });

    it('keeps an explicit manual zero even when a recognition session has a nonzero total', async () => {
        const meal = { ...createAiOnlyMeal(AI_TOTAL_CALORIES), manualProteins: 0 } satisfies MealResponseDto;
        const pending = firstValueFrom(service.getById(entityId<'meal'>(meal.id)));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${meal.id}` }).flush(meal);

        await expect(pending).resolves.toMatchObject({
            isNutritionAutoCalculated: false,
            manualProteins: 0,
            totalProteins: AI_TOTAL_PROTEINS,
        });
    });

    it('keeps the server manual mode when a legacy recognition list contains no detected items', async () => {
        const meal = {
            ...MOCK_MEAL_DTO,
            isNutritionAutoCalculated: false,
            aiSessions: [{ id: 's1', mealId: MOCK_MEAL_DTO.id, recognizedAtUtc: '2026-03-28T10:00:00Z', items: [] }],
        } satisfies MealResponseDto;
        const pending = firstValueFrom(service.getById(entityId<'meal'>(meal.id)));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${meal.id}` }).flush(meal);

        await expect(pending).resolves.toMatchObject({ isNutritionAutoCalculated: false, totalCalories: TOTAL_CALORIES, items: [] });
    });

    it('keeps manual totals when an older meal has no saved recognition sessions', async () => {
        const meal = {
            ...MOCK_MEAL_DTO,
            isNutritionAutoCalculated: false,
            manualCalories: TOTAL_CALORIES,
            aiSessions: undefined,
        } satisfies MealResponseDto;
        const pending = firstValueFrom(service.getById(entityId<'meal'>(meal.id)));
        httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/${meal.id}` }).flush(meal);

        await expect(pending).resolves.toMatchObject({
            isNutritionAutoCalculated: false,
            totalCalories: TOTAL_CALORIES,
            manualCalories: TOTAL_CALORIES,
            aiSessions: [],
        });
    });
});

describe('MealService create', () => {
    it('should create meal', async () => {
        const createData = createMealManageDto('2026-03-28');

        const pending = firstValueFrom(service.create(createData));

        const req = httpMock.expectOne(BASE_URL);
        expect(req.request.method).toBe('POST');
        expect(req.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(req.request.body).toEqual({
            ...createData,
            date: createData.date.toISOString(),
            preMealSatietyLevel: 0,
            postMealSatietyLevel: 0,
        });
        req.flush(MOCK_MEAL_DTO);
        const result = await pending;
        expect(result).not.toBeNull();
        expect(result.id).toBe('m1');
    });

    it('preserves the action key supplied by the meal editor across subscriptions', () => {
        const key = 'meal-editor-action';
        const action = service.create(createMealManageDto(), key);
        for (let i = 0; i < 2; i++) {
            action.subscribe();
            const req = httpMock.expectOne({ method: 'POST', url: BASE_URL });
            expect(req.request.headers.get('Idempotency-Key')).toBe(key);
            req.flush(MOCK_MEAL_DTO);
        }
    });

    it('should rethrow create errors', async () => {
        const createData = createMealManageDto();

        const pending = firstValueFrom(service.create(createData));

        const req = httpMock.expectOne(BASE_URL);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

describe('MealService saved recognition metadata', () => {
    it.each(['Photo', 'Voice'])('preserves the %s source and recognition instant in a loaded meal update', async source => {
        const saved = createAiOnlyMeal(AI_TOTAL_CALORIES);
        const initialSession = { ...saved.aiSessions[0], source };
        const loaded = firstValueFrom(service.getById(entityId<'meal'>(saved.id)));
        const url = `${BASE_URL}/${saved.id}`;
        httpMock.expectOne({ method: 'GET', url }).flush({ ...saved, aiSessions: [initialSession] });
        const meal = await loaded;
        if (meal === null) {
            throw new Error('Expected the saved meal and its recognition history');
        }
        const update = firstValueFrom(service.update(meal.id, { ...createMealManageDto(meal.date), aiSessions: meal.aiSessions }, 'seen'));

        const request = httpMock.expectOne({ method: 'PATCH', url: `${url}?expectedRevision=seen` });
        expect(request.request.body).toMatchObject({
            aiSessions: [{ source, recognizedAtUtc: initialSession.recognizedAtUtc }],
        });
        request.flush({ ...saved, aiSessions: [initialSession] });
        await expect(update).resolves.toMatchObject({
            aiSessions: [{ source, recognizedAtUtc: initialSession.recognizedAtUtc }],
        });
    });
});

describe('MealService update', () => {
    it.each([undefined, null, ''])('rejects an update locally when the revision is %j', async revision => {
        const pending = firstValueFrom(service.update(entityId<'meal'>('m1'), createMealManageDto(), revision));

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Conflict, error: { error: 'Meal.Changed' } });
        httpMock.expectNone(`${BASE_URL}/m1`);
    });

    it('should send explicit metadata and photo clears in a PATCH', async () => {
        const cleared = { mealType: null, comment: null, imageUrl: null, imageAssetId: null };
        const updateData = { ...createMealManageDto(), ...cleared };

        const pending = firstValueFrom(service.update(entityId<'meal'>('m1'), updateData, 'seen'));

        const req = httpMock.expectOne({ method: 'PATCH', url: `${BASE_URL}/m1?expectedRevision=seen` });
        expect(req.request.body).toMatchObject(cleared);
        req.flush(MOCK_MEAL_DTO);
        await pending;
    });

    it('should update meal via PATCH', async () => {
        const updateData: MealManageDto = {
            date: new Date('2026-03-28'),
            comment: 'Updated',
            items: [],
            isNutritionAutoCalculated: true,
        };

        const pending = firstValueFrom(service.update(entityId<'meal'>('m1'), updateData, 'seen'));

        const req = httpMock.expectOne(`${BASE_URL}/m1?expectedRevision=seen`);
        expect(req.request.method).toBe('PATCH');
        expect(req.request.body).toEqual({
            ...updateData,
            date: updateData.date.toISOString(),
            preMealSatietyLevel: 0,
            postMealSatietyLevel: 0,
        });
        req.flush(MOCK_MEAL_DTO);
        const result = await pending;
        expect(result).not.toBeNull();
        expect(result.id).toBe('m1');
    });

    it('should rethrow update errors', async () => {
        const updateData: MealManageDto = {
            date: new Date(),
            comment: 'fail',
            items: [],
            isNutritionAutoCalculated: true,
        };

        const pending = firstValueFrom(service.update(entityId<'meal'>('m1'), updateData, 'seen'));

        const req = httpMock.expectOne(`${BASE_URL}/m1?expectedRevision=seen`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

describe('MealService delete', () => {
    it('deletes only the displayed revision of a meal', () => {
        service.deleteById(entityId<'meal'>('m1'), 'seen').subscribe();

        const req = httpMock.expectOne(`${BASE_URL}/m1?expectedRevision=seen`);
        expect(req.request.method).toBe('DELETE');
        req.flush(null);
    });

    it.each([undefined, null, '', ' '])('blocks deletion before sending a missing revision %j', async revision => {
        const pending = firstValueFrom(service.deleteById(entityId<'meal'>('m1'), revision));
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Conflict, error: { error: 'Meal.Changed' } });
        httpMock.expectNone(req => req.method === 'DELETE');
    });

    it('should rethrow delete errors', async () => {
        const pending = firstValueFrom(service.deleteById(entityId<'meal'>('m1'), 'seen'));

        const req = httpMock.expectOne(`${BASE_URL}/m1?expectedRevision=seen`);
        req.flush('Server Error', { status: HttpStatusCode.InternalServerError, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.InternalServerError });
    });
});

function createMealManageDto(date?: string): MealManageDto {
    return {
        date: date === undefined ? new Date() : new Date(date),
        mealType: 'lunch',
        items: [],
        isNutritionAutoCalculated: true,
    };
}

function createAiOnlyMeal(totalCalories: number): MealResponseDto & Required<Pick<MealResponseDto, 'aiSessions'>> {
    return {
        ...MOCK_MEAL_DTO,
        items: [],
        isNutritionAutoCalculated: false,
        totalCalories,
        totalProteins: AI_TOTAL_PROTEINS,
        totalFats: AI_TOTAL_FATS,
        totalCarbs: AI_TOTAL_CARBS,
        totalFiber: AI_TOTAL_FIBER,
        totalAlcohol: 0,
        manualCalories: totalCalories,
        manualProteins: AI_TOTAL_PROTEINS,
        manualFats: AI_TOTAL_FATS,
        manualCarbs: AI_TOTAL_CARBS,
        manualFiber: AI_TOTAL_FIBER,
        manualAlcohol: 0,
        aiSessions: [
            {
                id: 's1',
                mealId: 'm1',
                recognizedAtUtc: '2026-05-03T00:29:00Z',
                items: [
                    {
                        id: 'ai1',
                        sessionId: 's1',
                        nameEn: 'Banana porridge',
                        amount: 1,
                        unit: 'serving',
                        calories: AI_TOTAL_CALORIES,
                        proteins: AI_TOTAL_PROTEINS,
                        fats: AI_TOTAL_FATS,
                        carbs: AI_TOTAL_CARBS,
                        fiber: AI_TOTAL_FIBER,
                        alcohol: 0,
                    },
                ],
            },
        ],
    };
}

describe('MealService daily overview', () => {
    it('sends local timezone and favorites options and preserves server day totals', async () => {
        const summaries = [{ date: '2026-03-28', totalCalories: 2500, mealCount: 8 }];
        const pending = firstValueFrom(
            service.queryOverview(1, DEFAULT_LIMIT, { ...DEFAULT_FILTERS, dateToExclusive: true }, { limit: 3, include: false }),
        );
        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview`);
        expect(req.request.params.get('timeZoneId')).toBe(new Intl.DateTimeFormat().resolvedOptions().timeZone);
        expect(req.request.params.get('timeZoneOffsetMinutes')).toBe(String(-new Date().getTimezoneOffset()));
        expect(req.request.params.get('includeFavorites')).toBe('false');
        expect(req.request.params.get('dateToExclusive')).toBe('true');
        expect(req.request.params.get('favoriteLimit')).toBe('3');
        req.flush({ allMeals: MOCK_PAGE_DTO, favoriteItems: [], favoriteTotalCount: 0, daySummaries: summaries });
        const result = await pending;
        expect(result.daySummaries).toEqual(summaries);
        expect(requiredItem(result.allMeals.data, 0).id).toBe('m1');
    });
    it('requests favorites by default and tolerates older responses without totals', async () => {
        const pending = firstValueFrom(service.queryOverview(1, DEFAULT_LIMIT, {}));
        const req = httpMock.expectOne(r => r.url === `${BASE_URL}/overview`);
        expect(req.request.params.get('includeFavorites')).toBe('true');
        req.flush({ allMeals: MOCK_PAGE_DTO, favoriteItems: [], favoriteTotalCount: 0 });
        const result = await pending;
        expect(result.daySummaries).toEqual([]);
    });
});

describe('MealService real item snapshots', () => {
    it.each(['g', 'G', 'ml', 'ML', 'pcs', 'PCS', '', 'unknown', null, undefined])('normalizes product unit %s', async unit => {
        const item: MealItemResponseDto = { id: 'i', mealId: 'm1', amount: 2, productId: 'p', productBaseUnit: unit };
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));
        httpMock.expectOne(`${BASE_URL}/m1`).flush({ ...MOCK_MEAL_DTO, items: [item] });
        const meal = await pending;
        expect(requiredItem(meal?.items, 0).sourceType).toBe(MealSourceType.Product);
        expect(requiredItem(meal?.items, 0).product).toMatchObject({
            id: 'p',
            baseUnit: ['ml', 'ML'].includes(unit ?? '') ? 'ML' : ['pcs', 'PCS'].includes(unit ?? '') ? 'PCS' : 'G',
            baseAmount: 1,
            caloriesPerBase: 0,
        });
        expect(requiredItem(meal?.items, 0).recipe).toBeNull();
    });
});

describe('MealService populated snapshots', () => {
    it('preserves product and recipe snapshot nutrition, images and AI provenance', async () => {
        const product: MealItemResponseDto = {
            id: 'p-item',
            mealId: 'm1',
            amount: 2,
            productId: 'p',
            productName: 'Milk',
            productMeasurementRevision: 3,
            unknownNutrients: ['alcoholPerBase'],
            productImageUrl: '/milk',
            productBaseUnit: 'ml',
            productBaseAmount: 100,
            productCaloriesPerBase: 50,
            productProteinsPerBase: 3,
            productFatsPerBase: 2,
            productCarbsPerBase: 4,
            productFiberPerBase: 1,
            productAlcoholPerBase: 0,
            sourceAiItemId: 'ai-item',
            origin: 'Ai',
        };
        const recipe: MealItemResponseDto = {
            id: 'r-item',
            mealId: 'm1',
            amount: 1,
            recipeId: 'r',
            recipeName: 'Soup',
            recipeImageUrl: '/soup',
            recipeServings: 2,
            recipeTotalGrams: 427.5,
            recipeTotalCalories: 400,
            recipeTotalProteins: 20,
            recipeTotalFats: 10,
            recipeTotalCarbs: 30,
            recipeTotalFiber: 8,
            recipeTotalAlcohol: 0,
        };
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));
        httpMock.expectOne(`${BASE_URL}/m1`).flush({ ...MOCK_MEAL_DTO, items: [product, recipe] });
        const meal = await pending;
        expect(meal?.items[0]).toMatchObject({
            amount: 2,
            sourceAiItemId: 'ai-item',
            origin: 'Ai',
            product: {
                name: 'Milk',
                measurementRevision: 3,
                unknownNutrients: ['alcoholPerBase'],
                imageUrl: '/milk',
                baseAmount: 100,
                caloriesPerBase: 50,
                proteinsPerBase: 3,
                fatsPerBase: 2,
                carbsPerBase: 4,
                fiberPerBase: 1,
                alcoholPerBase: 0,
            },
        });
        expect(meal?.items[1]).toMatchObject({
            sourceType: MealSourceType.Recipe,
            product: null,
            recipe: {
                id: 'r',
                name: 'Soup',
                imageUrl: '/soup',
                servings: 2,
                snapshotTotalGrams: 427.5,
                totalCalories: 400,
                totalProteins: 20,
                totalFats: 10,
                totalCarbs: 30,
                totalFiber: 8,
                totalAlcohol: 0,
            },
        });
    });
});

it('keeps both historical item snapshots and uses product quantity when reading a meal', async () => {
    const stored = {
        ...MOCK_MEAL_DTO,
        items: [
            {
                id: 'legacy-item',
                mealId: 'm1',
                amount: 125.75,
                productId: 'legacy-product',
                productName: 'Broth',
                productBaseUnit: 'ml',
                productBaseAmount: 100,
                productCaloriesPerBase: 34,
                recipeId: 'legacy-recipe',
                recipeName: 'Soup',
                recipeServings: 6,
                recipeTotalCalories: 780,
            },
        ],
    } satisfies MealHttpResponse;
    const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));
    httpMock.expectOne({ method: 'GET', url: `${BASE_URL}/m1` }).flush(stored);

    const meal = await pending;
    expect(meal?.id).toBe('m1');
    expect(meal?.items).toHaveLength(1);
    expect(meal?.items[0]).toMatchObject({
        id: 'legacy-item',
        mealId: 'm1',
        sourceType: MealSourceType.Product,
        legacyDualSource: true,
        amount: 125.75,
        product: { id: 'legacy-product', name: 'Broth', baseUnit: 'ML', baseAmount: 100, caloriesPerBase: 34 },
        recipe: { id: 'legacy-recipe', name: 'Soup', servings: 6, totalCalories: 780 },
    });
});

describe('MealService missing snapshot fields', () => {
    it('defaults optional recipe snapshot fields and keeps absent sources null', async () => {
        const pending = firstValueFrom(service.getById(entityId<'meal'>('m1')));
        httpMock.expectOne(`${BASE_URL}/m1`).flush({
            ...MOCK_MEAL_DTO,
            items: [
                { id: 'r', mealId: 'm1', amount: 1, recipeId: 'r' },
                { id: 'missing', mealId: 'm1', amount: 1, productId: '', recipeId: '' },
            ],
        });
        const meal = await pending;
        expect(requiredItem(meal?.items, 0).recipe).toMatchObject({
            id: 'r',
            name: '',
            imageUrl: null,
            servings: 1,
            snapshotTotalGrams: null,
            totalCalories: 0,
            totalProteins: 0,
            totalFats: 0,
            totalCarbs: 0,
            totalFiber: 0,
            totalAlcohol: 0,
        });
        expect(meal?.items[1]).toMatchObject({ product: null, recipe: null, sourceAiItemId: null, origin: null });
    });
});

describe('MealService day repeat receipts', () => {
    it('undoes a recognition through its operation id and validates the acknowledgement', async () => {
        const undo = firstValueFrom(service.undoRecognition('recognition-1'));
        const request = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/recognitions/recognition-1/undo` });
        request.flush({ status: 'Undone' });
        await expect(undo).resolves.toBeUndefined();
    });

    const batch = {
        sourceDate: '2026-03-03',
        targetDate: '2026-03-04',
        timeZoneId: 'Asia/Tokyo',
        items: [{ mealId: 'lunch', expectedRevision: 'v2', servings: 1.5, allowDuplicate: false }],
        targetMeals: [{ mealId: 'breakfast', expectedRevision: 'v3' }],
    };
    const receipt = { count: 1, undoToken: 'receipt', undoUntilUtc: '2026-03-04T08:00:30Z' };
    it('posts selected source rows and their final amounts using the same key across retries', async () => {
        const input = {
            targetDate: utcInstant('2026-03-04T08:00:00Z'),
            expectedRevision: 'v2',
            mealType: 'LUNCH',
            timeZoneId: batch.timeZoneId,
            servings: 1,
            allowDuplicate: false,
            items: [{ id: 'rice', amount: 75 }],
        };
        const request = service.repeatSelection(entityId<'meal'>('lunch'), input, 'repeat-key');
        for (const date of ['Wed, 04 Mar 2026 08:00:00 GMT', 'Wed, 04 Mar 2026 08:00:01 GMT']) {
            const pending = firstValueFrom(request);
            const save = httpMock.expectOne({ method: 'POST', url: `${BASE_URL}/lunch/repeat-selection` });
            expect(save.request.headers.get('Idempotency-Key')).toBe('repeat-key');
            expect(save.request.body).toEqual(input);
            save.flush(receipt, { headers: { Date: date } });
            const result = await pending;
            expect(result.undoToken).toBe(receipt.undoToken);
        }
    });
    it('rejects a successful response with no receipt instead of claiming a day was repeated', async () => {
        const pending = firstValueFrom(service.repeatDay(batch, 'repeat-empty'));
        httpMock.expectOne(`${BASE_URL}/repeat-day`).flush(null);
        await expect(pending).rejects.toThrow('Missing day repeat receipt');
    });
    it('submits a single keyed batch and sends only the opaque receipt for undo', async () => {
        const start = 500;
        vi.spyOn(TestBed.inject(BrowserPerformanceService), 'now').mockReturnValueOnce(start);
        const pending = firstValueFrom(service.repeatDay(batch, 'day-key'));
        const save = httpMock.expectOne(`${BASE_URL}/repeat-day`);
        expect(save.request.method).toBe('POST');
        expect(save.request.headers.get('Idempotency-Key')).toBe('day-key');
        expect(save.request.body).toEqual(batch);
        save.flush(receipt, { headers: { Date: 'Wed, 04 Mar 2026 08:00:00 GMT' } });
        const safeDurationMs = 29_000;
        expect(await pending).toEqual({ count: 1, undoToken: 'receipt', undoDeadlineMs: start + safeDurationMs });
        const undo = firstValueFrom(service.undoRepeatedDay(receipt.undoToken));
        const remove = httpMock.expectOne(`${BASE_URL}/repeat-day/undo`);
        expect(remove.request.method).toBe('POST');
        expect(remove.request.body).toEqual({ undoToken: 'receipt' });
        remove.flush({ count: 1 });
        expect(await undo).toBe(1);
    });
    it('uses the delivery date on replay, never renewing an old undo token when its age is unknown or expired', async () => {
        const request = service.repeatDay(batch, 'day-key');
        const replayAsync = async (date?: string): Promise<number> => {
            const pending = firstValueFrom(request);
            const post = httpMock.expectOne(`${BASE_URL}/repeat-day`);
            expect(post.request.headers.get('Idempotency-Key')).toBe('day-key');
            post.flush(receipt, { headers: date === undefined ? {} : { Date: date } });
            const result = await pending;
            return result.undoDeadlineMs;
        };
        const start = 10_000,
            remaining = 4_000;
        vi.spyOn(TestBed.inject(BrowserPerformanceService), 'now').mockReturnValueOnce(start);
        expect(await replayAsync('Wed, 04 Mar 2026 08:00:25 GMT')).toBe(start + remaining);
        expect(await replayAsync('Wed, 04 Mar 2026 08:00:31 GMT')).toBe(0);
        expect(await replayAsync()).toBe(0);
    });
});

describe('MealService repeat and overview transport', () => {
    it.each(['Dinner', undefined])('repeats at the supplied instant with type %s and maps the result', async type => {
        const date = '2026-01-01T21:00:00.000Z';
        const pending = firstValueFrom(service.repeat(entityId<'meal'>('original'), utcInstant(date), type));
        const request = httpMock.expectOne(`${BASE_URL}/original/repeat`);
        expect(request.request.method).toBe('POST');
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        expect(request.request.body).toEqual({ targetDate: date, mealType: type, servings: 1 });
        request.flush(MOCK_MEAL_DTO);
        const meal = await pending;
        expect(meal.id).toBe('m1');
    });
    it('sends the portion multiplier and the previewed revision together', async () => {
        const date = utcInstant('2026-01-01T21:00:00.000Z');
        const pending = firstValueFrom(
            service.repeat(entityId<'meal'>('original'), date, 'Lunch', { servings: 1.25, expectedRevision: 'previewed' }),
        );
        const request = httpMock.expectOne(`${BASE_URL}/original/repeat`);
        expect(request.request.body).toEqual({ targetDate: date, mealType: 'Lunch', servings: 1.25, expectedRevision: 'previewed' });
        request.flush(MOCK_MEAL_DTO);
        const meal = await pending;
        expect(meal.id).toBe('m1');
    });
    it.each(['repeat', 'overview'] as const)('propagates %s failures', async operation => {
        const request: Observable<unknown> =
            operation === 'repeat'
                ? service.repeat(entityId<'meal'>('m1'), utcInstant('2026-01-01T00:00:00Z'))
                : service.queryOverview(1, DEFAULT_LIMIT, {});
        const pending = firstValueFrom(request);
        httpMock
            .expectOne(req => req.url.endsWith(operation === 'repeat' ? '/m1/repeat' : '/overview'))
            .flush({}, { status: 500, statusText: 'failure' });
        await expect(pending).rejects.toMatchObject({ status: 500 });
    });
    it('sends zero and false filters without dropping them', () => {
        service
            .query(1, DEFAULT_LIMIT, { caloriesFrom: 0, caloriesTo: 0, hasImage: false, hasAiSession: false, mealTypes: 'Dinner,Snack' })
            .subscribe();
        const request = httpMock.expectOne(req => req.url === BASE_URL);
        expect(request.request.params.get('caloriesFrom')).toBe('0');
        expect(request.request.params.get('caloriesTo')).toBe('0');
        expect(request.request.params.get('hasImage')).toBe('false');
        expect(request.request.params.get('hasAiSession')).toBe('false');
        expect(request.request.params.get('mealTypes')).toBe('Dinner,Snack');
        request.flush(MOCK_PAGE_DTO);
    });
});
