import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../../services/auth.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { UserService } from '../../../../shared/api/user.service';
import { BrowserSessionStateService } from '../../../../shared/auth/browser-session-state.service';
import { DAILY_NUTRITION, type DailyNutrition } from '../../../../shared/lib/daily-nutrition';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { MealService } from '../../api/meal.service';
import { QuickMealService, quickRecipeKey } from './quick-meal.service';
import { QUICK_MEAL_SESSION_KEY } from './quick-meal-session';
import { injectRecipePortionDraft, type RecipePortionDraft } from './quick-recipe-portion';

const bowl: Recipe = {
    id: entityId<'recipe'>('bowl'),
    name: 'Rice bowl',
    servings: 2,
    servingRevision: 'weighed',
    cookedWeightGrams: 600,
    totalCalories: 960,
    totalProteins: 64,
    totalFats: 40,
    totalCarbs: 86,
    totalFiber: 0,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-05-03T12:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};
const old = { ...bowl, servingRevision: 'old', servings: 4, cookedWeightGrams: null };
const another = { ...bowl, id: entityId<'recipe'>('other') };
const goals = { calories: 2000, proteins: 120, fats: 68, carbs: 227 };
const day = { calorieGoal: 2000, goals, calories: 920, protein: 58, fat: 32, carbs: 100 };
const HALF = 0.5;
const ONE_AND_HALF = 1.5;
const OVER = -40;
const SERVING_CALORIES = 480;
const owner = signal('owner');
const recipe = signal(bowl);
const amount = signal<number | null>(1);
const mode = signal<'add' | 'replace'>('add');
const enabled = signal(true);
const readDay = vi.fn<DailyNutrition>();
const save = vi.fn();
let draft: QuickMealService;

function open(rowKey?: string): RecipePortionDraft {
    return TestBed.runInInjectionContext(() => injectRecipePortionDraft(recipe, amount, mode, { rowKey, enabled }));
}

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
}

beforeEach(() => {
    owner.set('owner');
    recipe.set(bowl);
    amount.set(1);
    mode.set('add');
    enabled.set(true);
    readDay.mockReset().mockReturnValue(of(day));
    save.mockReset();
    TestBed.configureTestingModule({
        providers: [
            { provide: AuthService, useValue: { getUserId: owner, isAuthenticated: (): boolean => true } },
            { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: null }) } },
            { provide: MealService, useValue: { create: save } },
            { provide: RecipeLookupService, useValue: {} },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            { provide: FdUiToastService, useValue: { error: vi.fn(), success: vi.fn() } },
            { provide: DAILY_NUTRITION, useValue: readDay },
            { provide: CurrentLocalDayService, useValue: { today: signal(new Date('2026-03-29T12:00')) } },
        ],
    });
    TestBed.inject(BrowserSessionStateService).sessionId.set('draft-session');
    draft = TestBed.inject(QuickMealService);
});

afterEach(() => {
    TestBed.inject(BrowserStorageService).removeItem('session', QUICK_MEAL_SESSION_KEY);
});

describe('Recipe portion balance', () => {
    it('subtracts all rows exactly once for add and replace on the selected diary day', async () => {
        draft.addRecipe(bowl, HALF);
        draft.updateDetails({ date: '2026-03-15', time: '12:30', mealType: 'LUNCH' });
        const editor = open();
        await settleAsync();
        expect(editor.today()).toBe(false);
        expect(editor.day()).toBe('2026-03-15');
        expect(editor.mealType()).toBe('LUNCH');
        expect(editor.currentAmount()).toBe(HALF);
        expect(editor.totalAmount()).toBe(ONE_AND_HALF);
        expect(editor.totalNutrition()).toMatchObject({ calories: 720, proteins: 48, fats: 30, carbs: 64.5 });
        expect(editor.before()).toEqual({ calories: 680, proteins: 42, fats: 22, carbs: 78.5 });
        expect(editor.remaining()).toEqual({ calories: 200, proteins: 10, fats: 2, carbs: 35.5 });
        amount.set(ONE_AND_HALF);
        expect(editor.remaining()?.calories).toBe(OVER);
        amount.set(null);
        await settleAsync();
        expect(editor.remaining()).toBeNull();
        mode.set('replace');
        amount.set(1);
        expect(editor.before()?.calories).toBe(day.calories);
        expect(editor.remaining()).toEqual({ calories: 440, proteins: 26, fats: 12, carbs: 57 });
        draft.addRecipe(another, HALF);
        expect(editor.hasOtherItems()).toBe(true);
        expect(editor.remaining()).toEqual({ calories: 200, proteins: 10, fats: 2, carbs: 35.5 });
        await settleAsync();
        expect(readDay).toHaveBeenCalledOnce();
    });

    it('waits for the portion tab and still shows the draft totals without daily goals', async () => {
        enabled.set(false);
        readDay.mockReturnValue(of(null));
        const editor = open();
        await settleAsync();
        expect(readDay).not.toHaveBeenCalled();
        enabled.set(true);
        await settleAsync();
        expect(readDay).toHaveBeenCalledOnce();
        expect(editor.today()).toBe(true);
        expect(editor.remaining()).toBeNull();
        expect(editor.draftNutrition()).toMatchObject({ calories: 480, proteins: 32, fats: 20, carbs: 43 });
    });

    it('does not turn unknown fields or partial sums into exact values', async () => {
        recipe.set({ ...bowl, missingIngredientCount: 1, unknownNutrients: ['Protein'] });
        const editor = open();
        await settleAsync();
        expect(editor.nutrition()).toMatchObject({ calories: 480, proteins: null, fats: 20, fiber: 0 });
        expect(editor.remaining()).toBeNull();
        expect(editor.incomplete()).toBe(true);
        expect(readDay).not.toHaveBeenCalled();
        recipe.set({ ...bowl, missingIngredientCount: 1 });
        expect(editor.nutrition().calories).toBeNull();
        recipe.set({ ...bowl, missingIngredientCount: 1, unknownNutrients: ['fiberPerBase'] });
        await settleAsync();
        expect(editor.remaining()?.calories).toBe(day.calories - SERVING_CALORIES);
        draft.addRecipe({ ...another, totalFats: null });
        expect(editor.incomplete()).toBe(true);
        expect(editor.remaining()).toBeNull();
        expect(editor.apply(recipe())).toBe(true);
    });
});

describe('Recipe portion confirmation', () => {
    it('undoes the first serving including the persisted draft', () => {
        amount.set(HALF);
        expect(open().apply(bowl)).toBe(true);
        expect(draft.items()).toMatchObject([{ amount: HALF, key: quickRecipeKey(bowl) }]);
        expect(draft.undoKind()).toBe('add');
        const storage = TestBed.inject(BrowserStorageService);
        expect(storage.getItem('session', QUICK_MEAL_SESSION_KEY)).toBeTruthy();
        draft.undoLast();
        expect(draft.hasItems()).toBe(false);
        expect(draft.undoKind()).toBeNull();
        expect(storage.getItem('session', QUICK_MEAL_SESSION_KEY)).toBeNull();
    });

    it('requires an explicit replacement of a stale serving and saves its new revision', () => {
        draft.addRecipe(old);
        const editor = open(quickRecipeKey(old));
        expect(editor.stale()).toBe(true);
        expect(editor.apply(bowl)).toBe(false);
        mode.set('replace');
        expect(editor.apply(bowl)).toBe(true);
        expect(draft.undoKind()).toBe('replace');
        expect(draft.items()).toMatchObject([{ key: quickRecipeKey(bowl), amount: 1 }]);
        save.mockReturnValue(of({}));
        draft.saveDraft();
        expect(save).toHaveBeenCalledWith(
            expect.objectContaining({ items: [expect.objectContaining({ amount: 1, expectedRecipeRevision: 'weighed' })] }),
            expect.any(String),
        );
    });

    it('merges an existing current version once and restores both rows on undo', () => {
        draft.addRecipe(old);
        draft.addRecipe(bowl, HALF);
        const previous = draft.items();
        const editor = open(quickRecipeKey(old));
        mode.set('replace');
        expect(editor.totalAmount()).toBe(ONE_AND_HALF);
        expect(editor.apply(bowl)).toBe(true);
        expect(draft.items()).toMatchObject([{ key: quickRecipeKey(bowl), amount: ONE_AND_HALF }]);
        draft.undoLast();
        expect(draft.items()).toEqual(previous);
        expect(open(quickRecipeKey(old)).remove()).toBe(true);
        expect(draft.items()).toMatchObject([{ key: quickRecipeKey(bowl), amount: HALF }]);
    });
});

describe('Recipe portion conflicts', () => {
    it('starts enabled without a tab, and ignores a missing quantity or detached row', () => {
        draft.addRecipe(bowl);
        const [row] = draft.items();
        if (row === undefined) {
            throw new Error('Missing recipe');
        }
        const editor = TestBed.runInInjectionContext(() => injectRecipePortionDraft(recipe, amount, mode));
        expect(editor.valid()).toBe(true);
        amount.set(null);
        expect(editor.nutrition().calories).toBeNull();
        draft.removeItem(row.key);
        expect(editor.currentAmount()).toBe(0);
        expect(draft.setRecipePortionWithUndo(row, bowl, HALF, 'replace')).toBe(false);
    });

    it('rejects changes after review, invalid combined quantities, and a missing draft row', () => {
        expect(open(quickRecipeKey(bowl)).apply(bowl)).toBe(false);
        const first = open();
        expect(first.apply(another)).toBe(false);
        expect(first.apply(old)).toBe(false);
        expect(first.apply({ ...bowl, servingRevision: null })).toBe(false);
        expect(first.apply(bowl)).toBe(true);
        const next = open();
        for (const invalid of [null, 0, -1, NaN, Infinity, MAXIMUM_CONSUMED_QUANTITY]) {
            amount.set(invalid);
            expect(next.apply(bowl)).toBe(false);
        }
        amount.set(HALF);
        expect(next.apply(bowl)).toBe(true);
        expect(draft.items()).toMatchObject([{ amount: ONE_AND_HALF }]);
        draft.undoLast();
        expect(draft.items()).toMatchObject([{ amount: 1 }]);
    });

    it('does not overwrite concurrent row edits, a saved draft, or a new account', () => {
        const empty = open();
        draft.addRecipe(old);
        expect(empty.apply(bowl)).toBe(false);
        const editor = open();
        draft.addRecipe(old);
        expect(editor.remove()).toBe(false);
        mode.set('replace');
        expect(editor.apply(bowl)).toBe(false);
        const pending = new Subject<void>();
        save.mockReturnValue(pending);
        const beforeSave = open();
        draft.saveDraft();
        expect(beforeSave.apply(bowl)).toBe(false);
        pending.next();
        pending.complete();
        expect(beforeSave.apply(bowl)).toBe(false);
        mode.set('add');
        const afterSave = open();
        owner.set('new-owner');
        expect(afterSave.apply(bowl)).toBe(false);
    });
});
