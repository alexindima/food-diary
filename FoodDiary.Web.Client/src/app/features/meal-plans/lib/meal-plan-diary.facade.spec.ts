import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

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
    planMealId: meal.id,
    recipeId: meal.recipeId,
    servings: 1.5,
    revision: 'entry-version',
    caloriesPerServing: 220,
    proteinsPerServing: 15,
    fatsPerServing: 0,
    carbsPerServing: null,
};

describe('MealPlanDiaryFacade', () => {
    const diary = {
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
