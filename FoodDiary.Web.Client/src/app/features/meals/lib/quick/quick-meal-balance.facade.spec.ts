import { ApplicationRef, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import { formatDateInputValue, formatTimeInputValue } from '../../../../shared/lib/local-date.utils';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { DAILY_NUTRITION, type DailyBalance, type DailyNutrition } from '../../../statistics/contracts/daily-nutrition';
import { type QuickMealItem, QuickMealService } from './quick-meal.service';
import { QuickMealBalanceFacade } from './quick-meal-balance.facade';
import {
    hasQuickMealBalanceData,
    quickMealDisplayBalance,
    quickMealDisplayNutrition,
    quickMealItemNutrition,
} from './quick-meal-nutrition';

const drink: Product = {
    id: entityId<'product'>('drink'),
    name: 'Milk',
    baseUnit: MeasurementUnit.ML,
    baseAmount: 250,
    defaultPortionAmount: 200,
    caloriesPerBase: 150,
    proteinsPerBase: 8,
    fatsPerBase: 6,
    carbsPerBase: 12,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-12-30T08:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 50,
    qualityGrade: 'yellow',
};

const bowl: Recipe = {
    id: entityId<'recipe'>('bowl'),
    name: 'Porridge',
    servings: 4,
    cookedWeightGrams: 800,
    totalCalories: 1200,
    totalProteins: 40,
    totalFats: 32,
    totalCarbs: 160,
    totalFiber: 16,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-12-30T08:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};

const milk = { key: 'milk', type: 'product', product: drink, amount: 125 } satisfies QuickMealItem;
const porridge = { key: 'breakfast', type: 'recipe', recipe: bowl, amount: 1.5 } satisfies QuickMealItem;
const balance: DailyBalance = { calorieGoal: 1900, calories: 500, protein: 10, fat: -2, carbs: 122 };
const afterBreakfast = { calories: -25, proteins: -9, fats: -17, carbs: 56 };
const afterMilk = { calories: 350, proteins: 2, fats: -8, carbs: 110 };

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
}

class BalanceFixture {
    public readonly owner = signal<string | null>('owner');
    public readonly user = signal<{ id: string; timeZoneId: string | null } | null>({ id: 'owner', timeZoneId: null });
    public readonly items = signal<QuickMealItem[]>([milk, porridge]);
    public readonly details = signal<{ date: string; time: string; comment: string; original?: Date }>({
        date: '2026-12-30',
        time: '08:30',
        comment: '',
    });
    public readonly readDay = vi.fn<DailyNutrition>().mockReturnValue(of(balance));
    public readonly getInfoSilently = vi.fn().mockReturnValue(of(null));
    public readonly facade: QuickMealBalanceFacade;
    public readonly invalidation: NutritionDataInvalidationService;

    public constructor(initialOwner: string | null = 'owner') {
        const { owner, user, items, details, readDay, getInfoSilently } = this;
        owner.set(initialOwner);
        TestBed.configureTestingModule({
            providers: [
                QuickMealBalanceFacade,
                { provide: QuickMealService, useValue: { items, details, hasItems: computed(() => items().length > 0) } },
                { provide: AuthService, useValue: { isAuthenticated: (): boolean => owner() !== null, getUserId: owner } },
                { provide: UserService, useValue: { user, getInfoSilently } },
                { provide: DAILY_NUTRITION, useValue: readDay },
            ],
        });
        this.facade = TestBed.inject(QuickMealBalanceFacade);
        this.invalidation = TestBed.inject(NutritionDataInvalidationService);
    }
}

describe('Quick meal nutrition', () => {
    it('masks stored recipe carbs without erasing known protein', () => {
        const portion = { ...porridge, recipe: { ...bowl, unknownNutrients: ['carbsPerBase'] } };
        expect(quickMealItemNutrition(portion)).toMatchObject({ carbs: null, proteins: 15 });
    });
    it('uses the actual product base and fractional servings even for a recipe with a cooked weight', () => {
        expect(quickMealItemNutrition(milk)).toEqual({ calories: 75, proteins: 4, fats: 3, carbs: 6, fiber: 0 });
        expect(quickMealItemNutrition(porridge)).toEqual({ calories: 450, proteins: 15, fats: 12, carbs: 60, fiber: 6 });
        expect(quickMealDisplayNutrition([milk, porridge])).toEqual({ calories: 525, proteins: 19, fats: 15, carbs: 66, fiber: 6 });
    });

    it('rounds the final sum once and distinguishes invalid bases from an empty meal', () => {
        const tiny = { ...milk, amount: 0.01 };
        expect(quickMealDisplayNutrition([tiny, { ...tiny, key: 'second' }])).toMatchObject({ calories: 0.01 });
        expect(quickMealDisplayNutrition([])).toEqual({ calories: 0, proteins: 0, fats: 0, carbs: 0, fiber: 0 });
        expect(quickMealItemNutrition({ ...milk, product: { ...drink, baseAmount: 0 } }).calories).toBeNull();
        expect(quickMealItemNutrition({ ...porridge, recipe: { ...bowl, servings: 0 } }).calories).toBeNull();
    });

    it('keeps known zeroes and masks only unknown fields across all rows', () => {
        const knownZero = quickMealItemNutrition({
            ...milk,
            product: { ...drink, proteinsPerBase: 0, unknownNutrients: ['fiberPerBase'] },
        });
        expect(knownZero).toMatchObject({ proteins: 0, fiber: null });
        expect(hasQuickMealBalanceData(knownZero)).toBe(true);
        const missingProtein: QuickMealItem = { ...milk, product: { ...drink, proteinsPerBase: 0, unknownNutrients: ['proteinsPerBase'] } };
        const missingFatAndCarbs = {
            ...porridge,
            recipe: { ...bowl, totalCarbs: null, missingIngredientCount: 1, unknownNutrients: ['fatsPerBase'] },
        };
        const total = quickMealDisplayNutrition([missingProtein, missingFatAndCarbs]);
        expect(total).toEqual({ calories: 525, proteins: null, fats: null, carbs: null, fiber: 6 });
        expect(quickMealDisplayNutrition([missingFatAndCarbs, missingProtein])).toEqual(total);
        expect(hasQuickMealBalanceData(total)).toBe(false);
    });

    it('does not invent calorie values for partial recipes or older snapshots without named missing fields', () => {
        expect(quickMealItemNutrition({ ...porridge, recipe: { ...bowl, unknownNutrients: ['caloriesPerBase'] } })).toMatchObject({
            calories: null,
            proteins: 15,
        });
        expect(quickMealItemNutrition({ ...porridge, recipe: { ...bowl, missingIngredientCount: 1 } })).toEqual({
            calories: null,
            proteins: null,
            fats: null,
            carbs: null,
            fiber: null,
        });
    });

    it('rounds signed display values symmetrically and never marks a displayed zero as over target', () => {
        expect(quickMealDisplayBalance({ calories: -0.5, proteins: -0.04, fats: -0.05, carbs: 0.05 })).toEqual({
            calories: -1,
            proteins: 0,
            fats: -0.1,
            carbs: 0.1,
        });
        expect(quickMealDisplayBalance({ calories: 0.5, proteins: -0.01, fats: 0, carbs: 0.04 })).toEqual({
            calories: 1,
            proteins: 0,
            fats: 0,
            carbs: 0,
        });
        expect(quickMealDisplayBalance({ calories: -0.49, proteins: 0, fats: 0, carbs: 0 }).calories).toBe(0);
    });
});

describe('QuickMealBalanceFacade nutrition completeness', () => {
    it('keeps the draft totals but hides the forecast for incomplete saved meals until the day changes or is corrected', async () => {
        const { facade, readDay, details, invalidation } = new BalanceFixture();
        readDay.mockReturnValueOnce(of('incomplete' as const));
        await settleAsync();
        expect(facade.complete()).toBe(true);
        expect(facade.totals()).toMatchObject({ calories: 525, proteins: 19, fats: 15, carbs: 66 });
        expect(facade.incompleteDay()).toBe(true);
        expect(facade.failed()).toBe(false);
        expect(facade.remaining()).toBeNull();

        details.update(value => ({ ...value, date: '2026-12-29' }));
        await settleAsync();
        expect(facade.incompleteDay()).toBe(false);
        expect(facade.remaining()).toEqual(afterBreakfast);
        readDay.mockReturnValueOnce(of('incomplete' as const));
        invalidation.reportMealMutation();
        await settleAsync();
        expect(facade.remaining()).toBeNull();
        invalidation.reportMealMutation();
        await settleAsync();
        expect(facade.incompleteDay()).toBe(false);
        expect(facade.remaining()).toEqual(afterBreakfast);
    });

    it('keeps the forecast for incomplete fiber or alcohol data and hides it when a macro is missing', async () => {
        const { facade, items, readDay } = new BalanceFixture();
        items.set([
            milk,
            { ...porridge, recipe: { ...bowl, missingIngredientCount: 1, unknownNutrients: ['fiberPerBase', 'alcoholPerBase'] } },
        ]);
        await settleAsync();
        expect(facade.totals().fiber).toBeNull();
        expect(facade.complete()).toBe(true);
        expect(facade.remaining()).toEqual(afterBreakfast);
        items.set([milk, { ...porridge, recipe: { ...bowl, missingIngredientCount: 1, unknownNutrients: ['proteinsPerBase'] } }]);
        await settleAsync();
        expect(facade.totals().proteins).toBeNull();
        expect(facade.complete()).toBe(false);
        expect(facade.remaining()).toBeNull();
        expect(readDay).toHaveBeenCalledOnce();
    });
});

describe('QuickMealBalanceFacade recorded date', () => {
    it.each([
        { zone: 'Europe/Berlin', day: '2026-12-31' },
        { zone: 'America/New_York', day: '2026-12-30' },
    ])('uses the original instant in $zone only while the local date and time still describe it', async ({ zone, day }) => {
        const { details, readDay, user } = new BalanceFixture();
        const original = new Date('2026-12-30T23:30:00Z');
        const fields = { date: formatDateInputValue(original), time: formatTimeInputValue(original), original, comment: '' };
        user.set({ id: 'owner', timeZoneId: zone });
        details.set(fields);
        await settleAsync();
        expect(readDay).toHaveBeenLastCalledWith(new Date(`${day}T00:00`), zone);
        const next = new Date('2027-01-03T12:45:00Z');
        details.set({ ...fields, date: formatDateInputValue(next), time: formatTimeInputValue(next) });
        await settleAsync();
        expect(readDay).toHaveBeenLastCalledWith(new Date('2027-01-03T00:00'), zone);
    });
});
describe('QuickMealBalanceFacade', () => {
    it('keeps signed excess, recalculates edits locally and refreshes for changed targets or diary entries', async () => {
        const { facade, details, readDay, items, user, invalidation } = new BalanceFixture();
        await settleAsync();
        expect(readDay).toHaveBeenCalledWith(new Date('2026-12-30T00:00'), expect.any(String));
        expect(facade.remaining()).toEqual(afterBreakfast);

        items.set([{ ...milk, amount: 250 }]);
        details.update(value => ({ ...value, comment: 'edited', time: '09:00' }));
        user.set({ id: 'owner', timeZoneId: null });
        await settleAsync();
        expect(readDay).toHaveBeenCalledOnce();
        expect(facade.remaining()).toEqual(afterMilk);

        readDay.mockReturnValueOnce(of({ ...balance, calories: 0 }));
        invalidation.reportGoalMutation();
        await settleAsync();
        expect(facade.remaining()?.calories).toBe(-drink.caloriesPerBase);
        readDay.mockClear();
        invalidation.reportMealMutation();
        await settleAsync();
        expect(readDay).toHaveBeenCalledOnce();
        expect(facade.remaining()).toEqual(afterMilk);
    });

    it('cancels stale dates before exposing the next result and ignores invalid or incomplete drafts', async () => {
        const { facade, details, readDay, items } = new BalanceFixture();
        const pending = new Subject<DailyBalance>();
        readDay.mockReturnValueOnce(pending);
        TestBed.tick();
        expect(facade.loading()).toBe(true);
        details.update(value => ({ ...value, date: '2026-12-29' }));
        await settleAsync();
        expect(readDay).toHaveBeenLastCalledWith(new Date('2026-12-29T00:00'), expect.any(String));
        pending.next({ ...balance, calories: 1000 });
        pending.complete();
        expect(facade.remaining()).toEqual(afterBreakfast);

        details.update(value => ({ ...value, date: '2026-02-30' }));
        await settleAsync();
        expect(facade.remaining()).toBeNull();
        items.set([{ ...milk, product: { ...drink, unknownNutrients: ['caloriesPerBase'] } }]);
        details.update(value => ({ ...value, date: '2026-12-29' }));
        await settleAsync();
        expect(facade.remaining()).toBeNull();
        items.set([]);
        await settleAsync();
        expect(readDay).toHaveBeenCalledTimes(2);
    });

    it('uses the same profile day as the saved instant, even when device time and profile time disagree', async () => {
        const { details, readDay, user } = new BalanceFixture();
        const instant = new Date('2026-12-30T23:30:00Z');
        details.set({ date: formatDateInputValue(instant), time: formatTimeInputValue(instant), comment: '' });
        user.set({ id: 'owner', timeZoneId: 'Europe/Berlin' });
        await settleAsync();
        expect(readDay).toHaveBeenCalledWith(new Date('2026-12-31T00:00'), 'Europe/Berlin');
    });
});

describe('QuickMealBalanceFacade profile availability', () => {
    it('does not load anonymously, leak previous account targets, or fabricate goals when unavailable', async () => {
        const { facade, owner, readDay, getInfoSilently, user } = new BalanceFixture(null);
        await settleAsync();
        expect(getInfoSilently).not.toHaveBeenCalled();
        expect(readDay).not.toHaveBeenCalled();
        owner.set('owner');
        await settleAsync();
        expect(facade.remaining()).toEqual(afterBreakfast);
        owner.set('second');
        expect(facade.remaining()).toBeNull();
        await settleAsync();
        expect(getInfoSilently).toHaveBeenCalledOnce();
        expect(readDay).toHaveBeenCalledOnce();
        expect(facade.failed()).toBe(true);
        facade.refresh();
        await settleAsync();
        expect(getInfoSilently).toHaveBeenCalledTimes(2);
        expect(readDay).toHaveBeenCalledOnce();
        readDay.mockReturnValueOnce(throwError(() => new Error('offline')));
        user.set({ id: 'second', timeZoneId: null });
        await settleAsync();
        expect(facade.failed()).toBe(true);
        expect(facade.remaining()).toBeNull();
        readDay.mockReturnValueOnce(of(null));
        facade.refresh();
        await settleAsync();
        expect(facade.failed()).toBe(false);
        expect(facade.remaining()).toBeNull();
    });
});
