import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { environment } from '../../../../environments/environment';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { PlannedMealEntry } from '../contracts/planned-meal-actions';
import { PlannedMealService } from './planned-meal.service';

describe('PlannedMealService', () => {
    const url = `${environment.apiUrls.meals}/planned`;
    const entry: PlannedMealEntry = {
        mealId: entityId<'meal'>('meal'),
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
