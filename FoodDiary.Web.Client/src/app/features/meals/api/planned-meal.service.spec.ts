import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { PlannedMealEntry } from '../contracts/planned-meal-actions';
import { PlannedMealService } from './planned-meal.service';

const url = `${environment.apiUrls.meals}/planned`;
const entry: PlannedMealEntry = {
    mealId: entityId<'meal'>('meal'),
    canRemoveFromPlan: true,
    planMealId: entityId<'meal-plan-meal'>('plan-row'),
    recipeId: entityId<'recipe'>('recipe'),
    date: calendarDate('2028-02-29'),
    servings: 1.5,
    revision: 'saved-revision',
    caloriesPerServing: 166.665,
    proteinsPerServing: 0,
    fatsPerServing: null,
    carbsPerServing: 20,
};
const productEntry = {
    planProductId: entityId<'meal-plan-product'>('planned-milk'),
    productId: entityId<'product'>('milk'),
    mealId: entityId<'meal'>('diary-milk'),
    canRemoveFromPlan: true,
    date: calendarDate('2028-02-29'),
    amount: 125.5,
    unit: MeasurementUnit.ML,
    revision: 'logged',
    baseAmount: 100,
    caloriesPerBase: 55,
    proteinsPerBase: null,
    fatsPerBase: 0,
    carbsPerBase: null,
};
let http: HttpTestingController;
let service: PlannedMealService;

beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(PlannedMealService);
});

afterEach(() => {
    http.verify();
});

describe('PlannedMealService recipes', () => {
    it('only offers removal for explicit permission on recorded recipes and products', async () => {
        const recipes = firstValueFrom(service.list(entry.date));
        const products = firstValueFrom(service.listProducts(entry.date));
        http.expectOne(req => req.url === url).flush([{ ...entry, canRemoveFromPlan: false }]);
        http.expectOne(req => req.url === `${url}/products`).flush([{ ...productEntry, canRemoveFromPlan: undefined }]);
        await expect(recipes).resolves.toEqual([{ ...entry, canRemoveFromPlan: false }]);
        await expect(products).resolves.toEqual([{ ...productEntry, canRemoveFromPlan: false }]);
    });

    it('queries an inclusive range without converting date labels into instants', async () => {
        const pending = firstValueFrom(service.list(entry.date, calendarDate('2028-03-05')));
        const request = http.expectOne(req => req.url === url && req.method === 'GET');
        expect(request.request.params.get('date')).toBe(entry.date);
        expect(request.request.params.get('toDate')).toBe('2028-03-05');
        request.flush([entry]);
        await expect(pending).resolves.toEqual([entry]);
    });

    it('preserves unavailable nutrients independently of explicitly recorded zero values', async () => {
        const pending = firstValueFrom(service.list(entry.date));
        http.expectOne(req => req.url === url).flush([
            { ...entry, caloriesPerServing: null, proteinsPerServing: null, fatsPerServing: 0, carbsPerServing: null },
        ]);
        await expect(pending).resolves.toEqual([
            { ...entry, caloriesPerServing: null, proteinsPerServing: null, fatsPerServing: 0, carbsPerServing: null },
        ]);
    });

    it('does not accept incomplete entries as editable', async () => {
        const pending = firstValueFrom(service.list(entry.date));
        http.expectOne(req => req.url === url).flush([{ ...entry, revision: undefined }]);
        await expect(pending).rejects.toThrow();
    });

    it('creates one linked meal and limits edits to the observed portion', async () => {
        const input = {
            planMealId: entry.planMealId,
            date: entry.date,
            recipeId: entry.recipeId,
            expectedRecipeRevision: 'source-revision',
            servings: entry.servings,
        };
        const creating = firstValueFrom(service.create(input));
        const create = http.expectOne({ url, method: 'POST' });
        expect(create.request.body).toEqual(input);
        create.flush(entry);
        const created = await creating;
        expect(created).toEqual(entry);
        const halfServing = 0.5;
        const saving = firstValueFrom(service.update(created, halfServing));
        const patch = http.expectOne(req => req.url === `${url}/meal` && req.method === 'PATCH');
        expect(patch.request.params.get('expectedRevision')).toBe(entry.revision);
        expect(patch.request.body).toEqual({ servings: halfServing });
        patch.flush({ ...created, servings: halfServing, revision: 'revised' });
        const edited = await saving;
        expect(edited).toEqual({ ...entry, servings: halfServing, revision: 'revised' });
        const removing = firstValueFrom(service.remove(edited));
        const remove = http.expectOne(req => req.url === `${url}/meal` && req.method === 'DELETE');
        expect(remove.request.params.get('expectedRevision')).toBe('revised');
        remove.flush('Conflict', { status: 409, statusText: 'Conflict' });
        await expect(removing).rejects.toMatchObject({ status: 409 });
    });
});

describe('PlannedMealService products', () => {
    it('keeps unknown energy and fat distinct from measured zero in a planned product', async () => {
        const pending = firstValueFrom(service.listProducts(entry.date));
        http.expectOne(req => req.url === `${url}/products`).flush([
            { ...productEntry, caloriesPerBase: undefined, fatsPerBase: undefined },
        ]);
        await expect(pending).resolves.toEqual([{ ...productEntry, caloriesPerBase: null, fatsPerBase: null }]);
    });
    it('sends local dates and normalizes product units without turning missing nutrients into zero', async () => {
        const pending = firstValueFrom(service.listProducts(entry.date, calendarDate('2028-03-01')));
        const request = http.expectOne(req => req.url === `${url}/products` && req.method === 'GET');
        expect(request.request.params.get('date')).toBe(entry.date);
        expect(request.request.params.get('toDate')).toBe('2028-03-01');
        request.flush([{ ...productEntry, unit: 'Ml', proteinsPerBase: undefined, carbsPerBase: undefined }]);
        await expect(pending).resolves.toEqual([productEntry]);
    });

    it.each([{ unit: 'invalid' }, { revision: undefined }, { baseAmount: undefined }])(
        'rejects malformed product links %o',
        async invalid => {
            const pending = firstValueFrom(service.listProducts(entry.date));
            http.expectOne(req => req.url === `${url}/products`).flush([{ ...productEntry, ...invalid }]);
            await expect(pending).rejects.toThrow();
        },
    );

    it('records a product and sends the latest revision when correcting or removing it', async () => {
        const input = {
            planProductId: productEntry.planProductId,
            productId: productEntry.productId,
            date: productEntry.date,
            amount: productEntry.amount,
            expectedMeasurementRevision: 0,
            expectedUnit: productEntry.unit,
        };
        const creating = firstValueFrom(service.createProduct(input));
        const create = http.expectOne({ url: `${url}/products`, method: 'POST' });
        expect(create.request.body).toEqual(input);
        create.flush(productEntry);
        const created = await creating;
        expect(created).toEqual(productEntry);
        const amount = 55.5;
        const saving = firstValueFrom(service.updateProduct(created, amount));
        const patch = http.expectOne(req => req.url === `${url}/products/diary-milk` && req.method === 'PATCH');
        expect(patch.request.params.get('expectedRevision')).toBe(created.revision);
        expect(patch.request.body).toEqual({ amount });
        patch.flush({ ...created, amount, revision: 'revised' });
        const edited = await saving;
        expect(edited).toEqual({ ...created, amount, revision: 'revised' });
        const removing = firstValueFrom(service.remove(edited));
        const remove = http.expectOne(req => req.url === `${url}/diary-milk` && req.method === 'DELETE');
        expect(remove.request.params.get('expectedRevision')).toBe('revised');
        remove.flush(null);
        await removing;
    });
});
