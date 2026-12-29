import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PlannedMealService } from '../features/meals/api/planned-meal.service';
import { PLANNED_MEAL_ACTIONS, type PlannedMealEntry } from '../features/meals/contracts/planned-meal-actions';
import { calendarDate } from '../shared/models/semantics/date-value';
import { entityId } from '../shared/models/semantics/entity-id';
import { MEAL_PLAN_PROVIDERS } from './meal-plan.providers';

describe('Meal plan providers', () => {
    it('defers diary access until subscription and forwards the latest meal revision for edits and removal', async () => {
        const date = calendarDate('2027-01-31');
        const through = calendarDate('2027-02-02');
        const input = {
            date,
            recipeId: entityId<'recipe'>('soup'),
            planMealId: entityId<'meal-plan-meal'>('lunch'),
            servings: 1,
            expectedRecipeRevision: 'source',
        };
        const entry: PlannedMealEntry = {
            ...input,
            mealId: entityId<'meal'>('first'),
            revision: 'created',
            caloriesPerServing: null,
            proteinsPerServing: null,
            fatsPerServing: null,
            carbsPerServing: null,
        };
        const revised = { ...entry, servings: 2, revision: 'edited' };
        const api = {
            list: vi.fn(() => of([entry])),
            create: vi.fn(() => of(entry)),
            update: vi.fn(() => of(revised)),
            remove: vi.fn(() => of(undefined)),
        };
        TestBed.configureTestingModule({ providers: [...MEAL_PLAN_PROVIDERS, { provide: PlannedMealService, useValue: api }] });
        const actions = TestBed.inject(PLANNED_MEAL_ACTIONS);
        const creating = actions.create(input);
        expect(api.create).not.toHaveBeenCalled();
        const created = await firstValueFrom(creating);
        expect(api.create).toHaveBeenCalledExactlyOnceWith(input);
        await expect(firstValueFrom(actions.list(date, through))).resolves.toEqual([created]);
        expect(api.list).toHaveBeenCalledExactlyOnceWith(date, through);
        const saved = await firstValueFrom(actions.update(created, revised.servings));
        expect(api.update).toHaveBeenCalledExactlyOnceWith(entry, revised.servings);
        await firstValueFrom(actions.remove(saved));
        expect(api.remove).toHaveBeenCalledExactlyOnceWith(revised);
    });
});
