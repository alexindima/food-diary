import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MeasurementUnit } from '../../../shared/models/product.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { PLANNED_MEAL_ACTIONS } from '../../meals/contracts/planned-meal-actions';
import type { MealPlanMeal } from '../models/meal-plan.data';
import { plannedMealTypeFromStored, plannedServings } from '../models/meal-plan-values';
import { type MealPlanDiaryEntry, MealPlanDiaryFacade } from './meal-plan-diary.facade';

const day = calendarDate('2028-02-29');
const halfServing = 0.5;
const meal: MealPlanMeal = {
    id: entityId<'meal-plan-meal'>('plan-row'),
    recipeId: entityId<'recipe'>('recipe'),
    recipeServingRevision: 'recipe-version',
    mealType: plannedMealTypeFromStored('Lunch'),
    servings: plannedServings(1),
};
const entry: MealPlanDiaryEntry = {
    date: day,
    mealId: entityId<'meal'>('diary-row'),
    canRemoveFromPlan: true,
    planMealId: meal.id,
    recipeId: meal.recipeId,
    servings: 1.5,
    revision: 'entry-version',
    caloriesPerServing: 220,
    proteinsPerServing: 15,
    fatsPerServing: 0,
    carbsPerServing: null,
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
const product = {
    id: productEntry.planProductId,
    name: 'Milk',
    unit: productEntry.unit,
    mealType: meal.mealType,
    productId: productEntry.productId,
    amount: 200,
    measurementRevision: 0,
};
const diary = {
    listProducts: vi.fn(() => of([productEntry])),
    createProduct: vi.fn(() => of(productEntry)),
    updateProduct: vi.fn(() => of({ ...productEntry, amount: product.amount, revision: 'changed' })),
    list: vi.fn(() => of([entry])),
    create: vi.fn(() => of(entry)),
    update: vi.fn(() => of({ ...entry, servings: halfServing })),
    remove: vi.fn(() => of(undefined)),
};
let service: MealPlanDiaryFacade;

beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({ providers: [MealPlanDiaryFacade, { provide: PLANNED_MEAL_ACTIONS, useValue: diary }] });
    service = TestBed.inject(MealPlanDiaryFacade);
});

describe('MealPlanDiaryFacade recipes', () => {
    it('records actual fractional servings and reloads them by day and plan row', async () => {
        await expect(firstValueFrom(service.save(meal, day, entry.servings))).resolves.toEqual(entry);
        expect(diary.create).toHaveBeenCalledWith({
            date: day,
            planMealId: meal.id,
            recipeId: meal.recipeId,
            expectedRecipeRevision: meal.recipeServingRevision,
            servings: 1.5,
        });
        await expect(firstValueFrom(service.list('2028-02-01', day))).resolves.toEqual([entry]);
        expect(diary.list).toHaveBeenCalledWith('2028-02-01', day);
    });

    it('edits the observed diary entry even if the catalog recipe has changed', async () => {
        const updated = await firstValueFrom(service.save({ ...meal, recipeServingRevision: null }, day, halfServing, entry));
        expect(diary.update).toHaveBeenCalledWith(entry, halfServing);
        expect(diary.create).not.toHaveBeenCalled();
        await firstValueFrom(service.remove(updated));
        expect(diary.remove).toHaveBeenCalledWith(updated);
    });

    it('refuses a different date or another row of the same recipe', async () => {
        await expect(firstValueFrom(service.save(meal, '2028-03-01', 1, entry))).rejects.toThrow();
        const other = { ...meal, id: entityId<'meal-plan-meal'>('other-row') };
        await expect(firstValueFrom(service.save(other, day, 1, entry))).rejects.toThrow();
        expect(diary.update).not.toHaveBeenCalled();
        expect(diary.create).not.toHaveBeenCalled();
    });

    it('rejects missing serving revisions and invalid quantities before creating a meal', async () => {
        await expect(firstValueFrom(service.save({ ...meal, recipeServingRevision: null }, day, 1))).rejects.toThrow();
        await expect(firstValueFrom(service.save(meal, day, 0))).rejects.toThrow();
        expect(diary.create).not.toHaveBeenCalled();
    });
});

describe('MealPlanDiaryFacade products', () => {
    it('creates a linked product with the observed unit and allows the initial measurement revision', async () => {
        await expect(firstValueFrom(service.saveProduct(product, day, productEntry.amount))).resolves.toEqual(productEntry);
        expect(diary.createProduct).toHaveBeenCalledWith({
            date: day,
            planProductId: product.id,
            productId: product.productId,
            expectedUnit: product.unit,
            expectedMeasurementRevision: 0,
            amount: productEntry.amount,
        });
        await expect(firstValueFrom(service.listProducts('2028-02-01', day))).resolves.toEqual([productEntry]);
        expect(diary.listProducts).toHaveBeenCalledWith('2028-02-01', day);
    });

    it('uses the diary snapshot and revision after the catalog measurement changes', async () => {
        const changed = { ...product, unit: MeasurementUnit.PCS, measurementRevision: 1 };
        const edited = await firstValueFrom(service.saveProduct(changed, day, product.amount, productEntry));
        expect(diary.updateProduct).toHaveBeenCalledWith(productEntry, product.amount);
        expect(diary.createProduct).not.toHaveBeenCalled();
        await firstValueFrom(service.remove(edited));
        expect(diary.remove).toHaveBeenCalledWith(edited);
    });

    it('never edits another occurrence or accepts missing measurement revisions and invalid quantities', async () => {
        for (const mismatch of [
            { planProductId: entityId<'meal-plan-product'>('other') },
            { productId: entityId<'product'>('other') },
            { date: calendarDate('2028-03-01') },
        ]) {
            await expect(
                firstValueFrom(service.saveProduct(product, day, product.amount, { ...productEntry, ...mismatch })),
            ).rejects.toThrow();
        }
        for (const amount of [0, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER]) {
            await expect(firstValueFrom(service.saveProduct(product, day, amount))).rejects.toThrow();
        }
        await expect(
            firstValueFrom(service.saveProduct({ ...product, measurementRevision: undefined }, day, product.amount)),
        ).rejects.toThrow();
        expect(diary.createProduct).not.toHaveBeenCalled();
        expect(diary.updateProduct).not.toHaveBeenCalled();
    });
});
