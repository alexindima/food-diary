import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PlannedMealService } from '../features/meals/api/planned-meal.service';
import { PLANNED_MEAL_ACTIONS, type PlannedMealEntry } from '../features/meals/contracts/planned-meal-actions';
import { ProductService } from '../features/products/api/product.service';
import { PRODUCT_LOOKUP } from '../features/products/contracts/product-lookup';
import { MeasurementUnit } from '../shared/models/product.data';
import { calendarDate } from '../shared/models/semantics/date-value';
import { entityId } from '../shared/models/semantics/entity-id';
import { FEATURE_ACTION_PROVIDERS } from './feature-action.providers';
import { MEAL_PLAN_PROVIDERS } from './meal-plan.providers';

describe('Meal plan providers', () => {
    it('looks up the product by owner ID only when its draft action is subscribed', async () => {
        const id = entityId<'product'>('milk');
        const api = { getById: vi.fn(() => of(null)) };
        TestBed.configureTestingModule({ providers: [...FEATURE_ACTION_PROVIDERS, { provide: ProductService, useValue: api }] });
        const pending = TestBed.inject(PRODUCT_LOOKUP)(id);
        expect(api.getById).not.toHaveBeenCalled();
        await expect(firstValueFrom(pending)).resolves.toBeNull();
        expect(api.getById).toHaveBeenCalledExactlyOnceWith(id);
    });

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
            canRemoveFromPlan: true,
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

describe('Planned product providers', () => {
    it('defers product logging, listing and corrections until subscription', async () => {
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
        const input = {
            date: productEntry.date,
            planProductId: productEntry.planProductId,
            productId: productEntry.productId,
            amount: productEntry.amount,
            expectedMeasurementRevision: 0,
            expectedUnit: productEntry.unit,
        };
        const api = {
            listProducts: vi.fn(() => of([productEntry])),
            createProduct: vi.fn(() => of(productEntry)),
            updateProduct: vi.fn(() => of(productEntry)),
        };
        TestBed.configureTestingModule({ providers: [...MEAL_PLAN_PROVIDERS, { provide: PlannedMealService, useValue: api }] });
        const actions = TestBed.inject(PLANNED_MEAL_ACTIONS);
        const creating = actions.createProduct(input);
        expect(api.createProduct).not.toHaveBeenCalled();
        const created = await firstValueFrom(creating);
        expect(api.createProduct).toHaveBeenCalledExactlyOnceWith(input);
        const through = calendarDate('2028-03-01');
        await expect(firstValueFrom(actions.listProducts(input.date, through))).resolves.toEqual([created]);
        expect(api.listProducts).toHaveBeenCalledExactlyOnceWith(input.date, through);
        await firstValueFrom(actions.updateProduct(created, created.baseAmount));
        expect(api.updateProduct).toHaveBeenCalledExactlyOnceWith(created, created.baseAmount);
    });
});
