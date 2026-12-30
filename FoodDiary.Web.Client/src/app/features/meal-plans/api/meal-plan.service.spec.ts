import { HttpStatusCode, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, type Observable } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import type { ApiErrorHttpResponse } from '../../../shared/api/sdk/generated/model/api-error-http-response';
import type { ShoppingListHttpResponse } from '../../../shared/api/sdk/generated/model/shopping-list-http-response';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingList } from '../../../shared/models/shopping-list.data';
import type { MealPlan, MealPlanSummary } from '../models/meal-plan.data';
import { planDayNumber, planDurationDaysFromStored, plannedServings } from '../models/meal-plan-values';
import { MealPlanService } from './meal-plan.service';

const TEST_PLAN_DURATION_DAYS = 7;
const REVISION_LENGTH = 64;
const PLAN_ID = entityId<'meal-plan'>('b597e9bd-a038-4743-8889-390ba8917f3e');
const RANGE = { fromDay: 1, dayCount: TEST_PLAN_DURATION_DAYS };
const RANGE_QUERY = '?fromDay=1&dayCount=7';
const PLAN_URL = `${environment.apiUrls.mealPlans}/${PLAN_ID}`;
let service: MealPlanService;
let httpMock: HttpTestingController;

beforeEach(() => {
    TestBed.configureTestingModule({
        providers: [MealPlanService, provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(MealPlanService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('MealPlanService revision handling', () => {
    it('sends a products-only week through preview and decodes its original unit on reopen', async () => {
        const item = { day: 2, mealType: 'Lunch', productId: 'milk', amount: 150, expectedUnit: 'ML', expectedRevision: 3 };
        const draft = { name: 'Lunch', meals: [], products: [item] };
        const milk = {
            id: 'serving',
            mealType: 'Lunch',
            productId: 'milk',
            name: 'Milk',
            unit: 'Ml',
            amount: 150,
            calories: 90,
            measurementRevision: 3,
            baseAmount: 100,
            caloriesPerBase: 60,
            fatsPerBase: 0,
            carbsPerBase: null,
        };
        const plan = {
            ...createMealPlan(),
            isCurated: false,
            revision: 'b'.repeat(REVISION_LENGTH),
            days: [{ id: 'day', dayNumber: 2, meals: [], products: [milk] }],
        };
        const preview = firstValueFrom(service.previewPersonal(draft));
        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/preview`);
        expect(request.request.body).toEqual(draft);
        request.flush({ plan, ingredients: [] });
        const reviewed = await preview;
        expect(reviewed.plan.days[0]?.products).toEqual([{ ...milk, unit: 'ML' }]);
        const reopened = firstValueFrom(service.getById(PLAN_ID));
        httpMock.expectOne(PLAN_URL).flush(plan);
        const saved = await reopened;
        expect(saved.days[0]?.products?.[0]).toMatchObject({ ...milk, unit: 'ML' });
    });

    it('preserves errors from the preview and confirmation steps', async () => {
        const draft = { name: 'Soup', meals: [{ day: 1, mealType: 'Lunch', recipeId: 'soup', servings: 1 }] };
        const preview = firstValueFrom(service.previewPersonal(draft));
        httpMock.expectOne(`${environment.apiUrls.mealPlans}/preview`).flush('Invalid plan', {
            status: HttpStatusCode.BadRequest,
            statusText: 'Bad Request',
        });
        await expect(preview).rejects.toMatchObject({ status: HttpStatusCode.BadRequest });
        const saving = firstValueFrom(service.createPersonal(draft, 'stale', 'request-key'));
        httpMock.expectOne({ method: 'POST', url: environment.apiUrls.mealPlans }).flush('Outdated plan', {
            status: HttpStatusCode.Conflict,
            statusText: 'Conflict',
        });
        await expect(saving).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
    });

    it('previews only the requested shopping days and rejects an unnamed ingredient', async () => {
        const url = `${PLAN_URL}/shopping-list${RANGE_QUERY}`;
        const preview = firstValueFrom(service.previewShoppingList(PLAN_ID, RANGE));
        const ingredient = { name: 'Garlic', amount: 1, unit: 'g' };
        httpMock.expectOne({ method: 'GET', url }).flush([ingredient]);
        await expect(preview).resolves.toEqual([ingredient]);
        const invalid = firstValueFrom(service.previewShoppingList(PLAN_ID, RANGE));
        httpMock.expectOne({ method: 'GET', url }).flush([{ amount: 1 }]);
        await expect(invalid).rejects.toThrow();
    });

    it('preserves the schedule revision from the read and sends it for both date edits and ending the plan', async () => {
        const expectedScheduleRevision = 'a'.repeat(REVISION_LENGTH);
        const active = { ...createMealPlan(), id: PLAN_ID, isCurated: false, isActive: true, scheduleRevision: expectedScheduleRevision };
        const reading = firstValueFrom(service.getActive());
        httpMock.expectOne(`${environment.apiUrls.mealPlans}/active`).flush(active);
        await expect(reading).resolves.toMatchObject({ scheduleRevision: expectedScheduleRevision });
        const startDate = '2026-12-28';
        const saving = firstValueFrom(service.start(PLAN_ID, startDate, expectedScheduleRevision));
        const start = httpMock.expectOne({ method: 'POST', url: `${PLAN_URL}/start` });
        expect(start.request.body).toEqual({ startDate, expectedScheduleRevision });
        start.flush(active);
        await saving;
        const ending = firstValueFrom(service.finish(PLAN_ID, expectedScheduleRevision));
        const finish = httpMock.expectOne({ method: 'POST', url: `${PLAN_URL}/finish` });
        expect(finish.request.body).toEqual({ expectedScheduleRevision });
        finish.flush(null, { status: HttpStatusCode.NoContent, statusText: 'No Content' });
        await ending;
    });
});

describe('MealPlanService recipe editing', () => {
    it('returns a stale revision conflict to the editor without reissuing the add', async () => {
        const change = {
            expectedRevision: 'old',
            expectedRecipeRevision: 'dish',
            recipeId: entityId<'recipe'>('soup'),
            mealType: 'Lunch',
            days: [{ day: planDayNumber(1), servings: plannedServings(1), replace: false }],
        };
        const response = firstValueFrom(service.addRecipe(PLAN_ID, change, 'add-once'));
        httpMock.expectOne({ method: 'POST', url: `${PLAN_URL}/meals` }).flush('Plan changed', {
            status: HttpStatusCode.Conflict,
            statusText: 'Conflict',
        });
        await expect(response).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
    });

    it('applies selected days with both expected revisions and the same action key on another subscription', async () => {
        const change = {
            expectedRevision: 'menu-v1',
            expectedRecipeRevision: 'serving-v2',
            recipeId: entityId<'recipe'>('recipe'),
            mealType: 'Lunch',
            days: [
                { day: planDayNumber(1), servings: plannedServings(2), replace: false },
                { day: planDayNumber(2), servings: plannedServings(2), replace: true },
            ],
        };
        const request = service.addRecipe(PLAN_ID, change, 'recipe-action');
        const plan = { ...createMealPlan(), revision: 'menu-v3' };
        for (const action of ['initial', 'replayed']) {
            const saved = firstValueFrom(request);
            const post = httpMock.expectOne({ method: 'POST', url: `${PLAN_URL}/meals` }, action);
            expect(post.request.body).toEqual(change);
            expect(post.request.headers.get('Idempotency-Key')).toBe('recipe-action');
            post.flush(plan);
            await expect(saved).resolves.toEqual(plan);
        }
    });

    it('previews a personal plan and sends exactly its revision on explicit confirmation', async () => {
        const draft = { name: 'Soups', meals: [{ day: 1, mealType: 'Lunch', recipeId: 'recipe-1', servings: 2 }] };
        const preview = firstValueFrom(service.previewPersonal(draft));
        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/preview`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual(draft);
        const plan = createMealPlan();
        request.flush({ plan: { ...plan, revision: 'preview-1' }, ingredients: [{ name: 'Beans', amount: 200, unit: 'G' }] });
        const result = await preview;
        expect(result.ingredients).toEqual([{ name: 'Beans', amount: 200, unit: 'G' }]);
        const saving = firstValueFrom(service.createPersonal(draft, result.revision, 'action-1'));
        const confirm = httpMock.expectOne(environment.apiUrls.mealPlans);
        expect(confirm.request.body).toEqual({ ...draft, expectedRevision: 'preview-1' });
        expect(confirm.request.headers.get('Idempotency-Key')).toBe('action-1');
        confirm.flush(plan);
        await expect(saving).resolves.toEqual(plan);
    });
});

describe('MealPlanService', () => {
    it.each([undefined, true, false])('loads meal plans with diet and optional source %s', async isCurated => {
        const page = { data: [createSummary()], page: 1, limit: 50, totalPages: 1, totalItems: 1 };

        const pending = firstValueFrom(service.getPage('Keto', 1, page.limit, isCurated));

        const request = httpMock.expectOne(req => req.url === environment.apiUrls.mealPlans && req.params.get('dietType') === 'Keto');
        expect(request.request.params.get('isCurated')).toBe(isCurated === undefined ? null : String(isCurated));
        expect(request.request.params.get('page')).toBe('1');
        expect(request.request.method).toBe('GET');
        request.flush(page);
        await expect(pending).resolves.toEqual(page);
    });

    it('preserves the loading error instead of returning an empty catalog', async () => {
        const pending = firstValueFrom(service.getPage());

        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}?page=1&limit=50`);
        request.flush('Server error', { status: 500, statusText: 'Internal Server Error' });
        await expect(pending).rejects.toMatchObject({ status: 500 });
    });

    it('loads meal plan detail by id', async () => {
        const plan = createMealPlan();

        const pending = firstValueFrom(service.getById(entityId<'meal-plan'>('plan-1')));

        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/plan-1`);
        expect(request.request.method).toBe('GET');
        request.flush(plan);
        await expect(pending).resolves.toEqual(plan);
    });

    it('adopts meal plan', async () => {
        const plan = createMealPlan();

        const pending = firstValueFrom(service.adopt(entityId<'meal-plan'>('plan-1')));

        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/plan-1/adopt`);
        expect(request.request.method).toBe('POST');
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        request.flush(plan);
        await expect(pending).resolves.toEqual(plan);
    });

    it('deletes a personal plan through the owner-scoped endpoint', () => {
        let completed = false;
        service.deletePlan(entityId<'meal-plan'>('plan-1'), 'none').subscribe(() => {
            completed = true;
        });
        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/plan-1?expectedScheduleRevision=none`);
        expect(request.request.method).toBe('DELETE');
        request.flush(null, { status: 204, statusText: 'No Content' });
        expect(completed).toBe(true);
    });

    it('generates shopping list from meal plan', async () => {
        const shoppingList = createShoppingList();

        const pending = firstValueFrom(service.generateShoppingList(entityId<'meal-plan'>('plan-1'), RANGE));

        const request = httpMock.expectOne(`${environment.apiUrls.mealPlans}/plan-1/shopping-list${RANGE_QUERY}`);
        expect(request.request.method).toBe('POST');
        expect(request.request.headers.get('Idempotency-Key')).toBeTruthy();
        request.flush(shoppingList);
        await expect(pending).resolves.toEqual(shoppingList);
    });
});

describe('Unavailable meal plan operations', () => {
    it.each([
        { operation: 'read', method: 'GET', suffix: '', run: (): Observable<unknown> => service.getById(PLAN_ID) },
        { operation: 'adopt', method: 'POST', suffix: '/adopt', run: (): Observable<unknown> => service.adopt(PLAN_ID) },
        {
            operation: 'delete',
            method: 'DELETE',
            suffix: '?expectedScheduleRevision=none',
            run: (): Observable<unknown> => service.deletePlan(PLAN_ID, 'none'),
        },
        {
            operation: 'generate shopping list',
            method: 'POST',
            suffix: `/shopping-list${RANGE_QUERY}`,
            run: (): Observable<unknown> => service.generateShoppingList(PLAN_ID, RANGE),
        },
    ])('propagates a removed plan from the $operation operation', async ({ method, suffix, run }) => {
        const pending = firstValueFrom(run());
        const removed = { error: 'MealPlan.NotFound' } satisfies ApiErrorHttpResponse;
        const request = httpMock.expectOne({ method, url: `${PLAN_URL}${suffix}` });
        expect(request.request.body).toBeNull();
        request.flush(removed, { status: HttpStatusCode.NotFound, statusText: 'Not Found' });

        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.NotFound, error: removed });
    });
});

describe('Generated plan shopping list data', () => {
    it('preserves recipe provenance, amount units and optional text ingredients', async () => {
        const pending = firstValueFrom(service.generateShoppingList(PLAN_ID, RANGE));
        const list = { ...createShoppingList(), id: entityId<'shopping-list'>('1c153d43-a360-4a63-abb4-32b8bbacab42') };
        const riceSource = {
            id: 'ddce6ec8-18cb-4425-9d94-9506f6ef29a7',
            sourceType: 'MealPlan',
            mealPlanId: PLAN_ID,
            mealPlanMealId: 'fce4db9c-1cd1-4d28-9a32-22cc15f180a1',
            recipeId: '61780774-3c62-4bb7-a264-3966ec154a6f',
            label: 'Rice bowl',
            dayNumber: 2,
            mealType: 'Lunch',
            amount: 150,
            unit: 'G',
        };
        const rice = {
            id: 'bf400bc9-e961-497a-873c-d6be273c0a50',
            shoppingListId: list.id,
            productId: '0cf65268-0295-4e5e-8d3f-964a4dcc11ac',
            name: 'Rice',
            amount: riceSource.amount,
            unit: riceSource.unit,
            isChecked: false,
            checkedOnUtc: null,
            sortOrder: 1,
            sources: [riceSource],
        };
        const seasoning = {
            id: '15290044-da4c-4f2f-9c60-22bca317f72e',
            shoppingListId: list.id,
            productId: null,
            name: 'Seasoning',
            note: 'to taste',
            amount: null,
            unit: null,
            isChecked: false,
            checkedOnUtc: null,
            sortOrder: 2,
            sources: [],
        };
        const payload = { ...list, items: [rice, seasoning] } satisfies ShoppingListHttpResponse;
        const request = httpMock.expectOne({ method: 'POST', url: `${PLAN_URL}/shopping-list${RANGE_QUERY}` });
        expect(request.request.body).toBeNull();
        request.flush(payload, { status: HttpStatusCode.Created, statusText: 'Created' });

        await expect(pending).resolves.toEqual({
            ...list,
            items: [
                { ...rice, id: entityId<'shopping-list-item'>(rice.id), productId: entityId<'product'>(rice.productId) },
                { ...seasoning, id: entityId<'shopping-list-item'>(seasoning.id) },
            ],
        });
    });
});

function createSummary(): MealPlanSummary {
    return {
        id: entityId<'meal-plan'>('plan-1'),
        name: 'Keto plan',
        description: null,
        dietType: 'Keto',
        durationDays: planDurationDaysFromStored(TEST_PLAN_DURATION_DAYS),
        targetCaloriesPerDay: 1800,
        isCurated: true,
        totalRecipes: 21,
    };
}

function createMealPlan(): MealPlan {
    return {
        ...createSummary(),
        days: [],
    };
}

function createShoppingList(): ShoppingList {
    return {
        revision: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        id: entityId<'shopping-list'>('shopping-list-1'),
        name: 'Keto plan',
        items: [],
        createdAt: utcInstant('2026-05-15T00:00:00Z'),
    };
}
