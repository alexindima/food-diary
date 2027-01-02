import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../../services/auth.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { UserService } from '../../../../shared/api/user.service';
import { BrowserSessionStateService } from '../../../../shared/auth/browser-session-state.service';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { DAILY_NUTRITION, type DailyNutrition } from '../../../../shared/lib/daily-nutrition';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { MealService } from '../../api/meal.service';
import { QuickMealService } from './quick-meal.service';
import { QUICK_MEAL_SESSION_KEY } from './quick-meal-session';
import { injectProductPortionDraft, type ProductPortionDraft } from './quick-product-portion';

const food: Product = {
    id: entityId<'product'>('milk'),
    name: 'Milk',
    baseUnit: MeasurementUnit.ML,
    baseAmount: 100,
    defaultPortionAmount: 200,
    measurementRevision: 3,
    caloriesPerBase: 50,
    proteinsPerBase: 4,
    fatsPerBase: 2,
    carbsPerBase: 4,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-03-12T08:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 50,
    qualityGrade: 'yellow',
};
const other = { ...food, id: entityId<'product'>('other') };
const targets = { calories: 1750, proteins: 70, fats: 55, carbs: 200 };
const balance = { calorieGoal: 1750, goals: targets, calories: 100, protein: 10, fat: 5, carbs: 30 };
const owner = signal('owner');
const today = signal(new Date('2026-03-29T12:00'));
const profile = signal<{ id: string; timeZoneId: string | null }>({ id: 'owner', timeZoneId: null });
const product = signal<Product>(food);
const INITIAL = 100;
const INPUT = 150;
const COMBINED = INITIAL + INPUT;
const EXTRA = 50;
const PORTION_CALORIES = 75;
const HALF_PORTION_OVER = -25;
const WITH_SECOND_OVER = -50;
const SMALL_AMOUNT = 0.005;
const NEW_AMOUNT = 20;
const amount = signal<number | null>(INPUT);
const mode = signal<'add' | 'replace'>('add');
const readDay = vi.fn<DailyNutrition>();
const save = vi.fn();
let draft: QuickMealService;

function open(): ProductPortionDraft {
    return TestBed.runInInjectionContext(() => injectProductPortionDraft(product, amount, mode));
}

async function settleAsync(): Promise<void> {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
}

beforeEach(() => {
    owner.set('owner');
    today.set(new Date('2026-03-29T12:00'));
    profile.set({ id: 'owner', timeZoneId: null });
    product.set(food);
    amount.set(INPUT);
    mode.set('add');
    readDay.mockReset().mockReturnValue(of(balance));
    save.mockReset();
    TestBed.configureTestingModule({
        providers: [
            { provide: AuthService, useValue: { getUserId: owner, isAuthenticated: (): boolean => true } },
            { provide: UserService, useValue: { user: profile, getInfoSilently: (): Observable<null> => of(null) } },
            { provide: MealService, useValue: { create: save } },
            { provide: RecipeLookupService, useValue: {} },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            { provide: FdUiToastService, useValue: { error: vi.fn(), success: vi.fn() } },
            { provide: DAILY_NUTRITION, useValue: readDay },
            { provide: CurrentLocalDayService, useValue: { today } },
        ],
    });
    TestBed.inject(BrowserSessionStateService).sessionId.set('draft-session');
    draft = TestBed.inject(QuickMealService);
});

afterEach(() => {
    TestBed.inject(BrowserStorageService).removeItem('session', QUICK_MEAL_SESSION_KEY);
});

describe('Product portion preview', () => {
    it('shows the remaining budget before adding food even without a goal breakdown', async () => {
        readDay.mockReturnValue(of({ ...balance, goals: undefined }));
        const editor = open();
        await settleAsync();
        expect(editor.before()?.calories).toBe(balance.calories);
        expect(editor.goals()).toBeNull();
        draft.addProduct(food, INITIAL);
        expect(editor.currentAmount()).toBe(0);
        expect(editor.conflict()).toBe(true);
    });

    it('uses the current day for an empty draft and keeps the same daily read when editing quantities', async () => {
        draft.updateDetails({ date: '2025-01-01' });
        const editor = open();
        await settleAsync();
        expect(editor.today()).toBe(true);
        expect(editor.day()).toBe('2026-03-29');
        expect(editor.goals()).toEqual(targets);
        expect(editor.remaining()).toEqual({ calories: 25, proteins: 4, fats: 2, carbs: 24 });
        amount.set(null);
        await settleAsync();
        expect(editor.remaining()).toBeNull();
        amount.set(COMBINED);
        await settleAsync();
        expect(editor.remaining()?.calories).toBe(HALF_PORTION_OVER);
        expect(readDay).toHaveBeenCalledOnce();
        today.set(new Date('2026-03-30T00:00'));
        await settleAsync();
        expect(editor.day()).toBe('2026-03-30');
        expect(readDay).toHaveBeenCalledTimes(2);
    });

    it('counts the edited row exactly once and reflects other rows without changing them', async () => {
        draft.addProduct(food, INITIAL);
        draft.updateDetails({ date: '2026-03-15', time: '10:30' });
        const editor = open();
        await settleAsync();
        expect(editor.day()).toBe('2026-03-15');
        expect(editor.today()).toBe(false);
        expect(editor.currentAmount()).toBe(INITIAL);
        expect(editor.totalAmount()).toBe(COMBINED);
        expect(editor.nutrition().calories).toBe(PORTION_CALORIES);
        expect(editor.remaining()?.calories).toBe(HALF_PORTION_OVER);
        draft.addProduct(other, EXTRA);
        expect(editor.hasOtherItems()).toBe(true);
        expect(editor.remaining()?.calories).toBe(WITH_SECOND_OVER);
        mode.set('replace');
        expect(editor.before()?.calories).toBe(PORTION_CALORIES);
        expect(editor.totalAmount()).toBe(INPUT);
        expect(editor.remaining()?.calories).toBe(0);
        expect(draft.items().map(row => row.amount)).toEqual([INITIAL, EXTRA]);
        expect(readDay).toHaveBeenCalledOnce();
    });

    it('uses the profile calendar for both new and existing drafts', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            const instant = new Date('2026-03-29T23:15:00Z');
            vi.setSystemTime(instant);
            today.set(instant);
            profile.set({ id: 'owner', timeZoneId: 'Europe/Berlin' });
            const editor = open();
            await settleAsync();
            expect(editor.day()).toBe('2026-03-30');
            expect(editor.apply()).toBe(true);
            const edit = open();
            await settleAsync();
            expect(edit.day()).toBe('2026-03-30');
            expect(edit.today()).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Product portion balance availability', () => {
    it('does not subtract partial nutrition from another row or require the user to discard that draft', async () => {
        draft.addProduct({ ...other, unknownNutrients: ['fatsPerBase'] });
        const editor = open();
        await settleAsync();
        expect(editor.incomplete()).toBe(true);
        expect(editor.remaining()).toBeNull();
        expect(readDay).not.toHaveBeenCalled();
        expect(editor.apply()).toBe(true);
        expect(draft.items()).toHaveLength(2);
    });

    it('preserves known zeroes, avoids false balances and still allows logging incomplete products', async () => {
        product.set({ ...food, unknownNutrients: ['proteinsPerBase'] });
        const editor = open();
        await settleAsync();
        expect(editor.nutrition()).toMatchObject({ proteins: null, calories: 75, fiber: 0 });
        expect(editor.incomplete()).toBe(true);
        expect(editor.remaining()).toBeNull();
        expect(readDay).not.toHaveBeenCalled();
        expect(editor.apply()).toBe(true);
    });

    it('distinguishes failed lookups and incomplete diary data from a day with no goals', async () => {
        readDay
            .mockReturnValueOnce(throwError(() => new Error('offline')))
            .mockReturnValueOnce(of('incomplete'))
            .mockReturnValueOnce(of(null));
        const editor = open();
        await settleAsync();
        expect(editor.failed()).toBe(true);
        editor.refresh();
        await settleAsync();
        expect(editor.failed()).toBe(false);
        expect(editor.incomplete()).toBe(true);
        editor.refresh();
        await settleAsync();
        expect(editor.incomplete()).toBe(false);
        expect(editor.goals()).toBeNull();
        expect(editor.remaining()).toBeNull();
        expect(editor.valid()).toBe(true);
    });
});

describe('Product portion changes', () => {
    it('keeps an unchanged row and refuses writes against a removed draft row', () => {
        expect(draft.addItems([])).toBe(false);
        draft.addProduct(food, INITIAL);
        const [row] = draft.items();
        if (row === undefined) {
            throw new Error('Missing product');
        }
        expect(draft.setProductPortionWithUndo(row, food, INITIAL, 'replace')).toBe(true);
        expect(draft.items()[0]).toBe(row);
        draft.removeItem(row.key);
        expect(draft.setProductPortionWithUndo(row, food, INPUT, 'replace')).toBe(false);
        expect(draft.items()).toEqual([]);
    });

    it('offers one undo for a merge, a replacement and removal of the final row', () => {
        draft.addProduct(food, INITIAL);
        draft.updateDetails({ date: '2026-03-12', comment: 'Note' });
        expect(open().apply()).toBe(true);
        expect(draft.items()[0]?.amount).toBe(COMBINED);
        draft.undoLast();
        mode.set('replace');
        expect(open().apply()).toBe(true);
        expect(draft.items()[0]?.amount).toBe(INPUT);
        expect(draft.undoKind()).toBe('replace');
        draft.undoLast();
        expect(draft.items()[0]?.amount).toBe(INITIAL);
        expect(open().remove()).toBe(true);
        expect(draft.hasItems()).toBe(false);
        draft.undoLast();
        expect(draft.items()[0]?.amount).toBe(INITIAL);
        expect(draft.details()).toMatchObject({ date: '2026-03-12', comment: 'Note' });
    });

    it('accepts fractional portions and validates the combined quantity before committing', () => {
        draft.addProduct(food, INITIAL);
        const editor = open();
        for (const invalid of [null, -1, 0, Infinity, NaN, MAXIMUM_CONSUMED_QUANTITY]) {
            amount.set(invalid);
            expect(editor.valid()).toBe(false);
            expect(editor.apply()).toBe(false);
        }
        amount.set(SMALL_AMOUNT);
        mode.set('replace');
        expect(editor.apply()).toBe(true);
        expect(draft.items()[0]?.amount).toBe(SMALL_AMOUNT);
    });
});

describe('Product portion changes after a refresh', () => {
    it('uses the fresh units from the catalog when no quantity has been recorded yet', () => {
        const editor = open();
        product.set(other);
        expect(editor.apply()).toBe(false);
        product.set({ ...food, baseUnit: MeasurementUnit.PCS, measurementRevision: 4, baseAmount: 1 });
        amount.set(1);
        expect(editor.apply()).toBe(true);
        expect(draft.items()).toMatchObject([{ key: 'product-milk-v4', amount: 1, product: { baseUnit: MeasurementUnit.PCS } }]);
    });

    it('uses the refreshed nutritional information for both preview and draft', async () => {
        draft.addProduct(food, INITIAL);
        const editor = open();
        product.set({ ...food, caloriesPerBase: 40 });
        await settleAsync();
        expect(editor.remaining()?.calories).toBe(0);
        expect(editor.apply()).toBe(true);
        expect(draft.items()).toMatchObject([{ amount: COMBINED, product: { caloriesPerBase: 40 } }]);
    });

    it('rejects a new measurement revision, a changed unit or an ID reused from another selection', () => {
        draft.addProduct(food, INITIAL);
        const editor = open();
        for (const changed of [{ ...food, measurementRevision: 4 }, { ...food, baseUnit: MeasurementUnit.G }, other]) {
            product.set(changed);
            expect(editor.conflict()).toBe(true);
            expect(editor.apply()).toBe(false);
            expect(editor.remove()).toBe(false);
        }
        product.set({ ...food, measurementRevision: 4 });
        expect(open().conflict()).toBe(true);
        expect(draft.items()[0]?.amount).toBe(INITIAL);
    });
});

describe('Product portion safety after concurrent changes', () => {
    it('blocks applying to a different draft even if this product did not have an existing row', () => {
        draft.addProduct(other);
        const editor = open();
        draft.clearWithUndo();
        draft.addProduct(other);
        expect(editor.apply()).toBe(false);
        const beforeSave = open();
        save.mockReturnValue(of({}));
        draft.saveDraft();
        expect(beforeSave.apply()).toBe(false);
        expect(draft.hasItems()).toBe(false);
    });

    it('prevents overwriting a concurrent edit or a subsequent draft in the same browser', () => {
        draft.addProduct(food, INITIAL);
        const editor = open();
        draft.addProduct(food, NEW_AMOUNT);
        expect(editor.apply()).toBe(false);
        expect(editor.remove()).toBe(false);
        expect(draft.items()[0]?.amount).toBe(INITIAL + NEW_AMOUNT);
        draft.clear();
        const empty = open();
        TestBed.inject(SessionEventsService).notifySessionEnded();
        expect(empty.apply()).toBe(false);
        const reauthenticated = open();
        owner.set('other');
        expect(reauthenticated.apply()).toBe(false);
    });

    it('does not change a submitted item or re-add it when its save succeeds', () => {
        const pending = new Subject<void>();
        save.mockReturnValue(pending);
        draft.addProduct(food, INITIAL);
        const editor = open();
        draft.saveDraft();
        expect(editor.saving()).toBe(true);
        expect(editor.apply()).toBe(false);
        expect(editor.remove()).toBe(false);
        pending.next();
        pending.complete();
        expect(editor.saving()).toBe(false);
        expect(editor.apply()).toBe(false);
        expect(draft.hasItems()).toBe(false);
    });
});
