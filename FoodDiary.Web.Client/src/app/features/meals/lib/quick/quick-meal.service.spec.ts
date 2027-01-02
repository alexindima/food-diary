import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { AuthService } from '../../../../services/auth.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { BrowserSessionStateService } from '../../../../shared/auth/browser-session-state.service';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import type { Meal } from '../../../../shared/models/meal.data';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { recipeIngredientFromStored } from '../../../../shared/models/recipe-ingredient';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_FEEDBACK_TOAST_KEY } from '../../../../shared/notifications/meal-feedback.config';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import { MEAL_MANAGE_COMMENT_LIMIT } from '../manage/meal-manage.config';
import { RecipeServingWeightService } from '../recipe-serving/recipe-serving-weight.service';
import { type QuickMealItem, QuickMealService } from './quick-meal.service';
import { QUICK_MEAL_SESSION_KEY, readSessionDraft } from './quick-meal-session';

const DEFAULT_PORTION_AMOUNT = 180;
const DOUBLE_DEFAULT_PORTION_AMOUNT = 360;
const CUSTOM_PRODUCT_AMOUNT = 75;

const product: Product = {
    id: entityId<'product'>('product-1'),
    name: 'Crab salad',
    productType: ProductType.Other,
    baseUnit: MeasurementUnit.G,
    baseAmount: 100,
    defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
    caloriesPerBase: 185,
    proteinsPerBase: 10,
    fatsPerBase: 12,
    carbsPerBase: 8,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-05-03T12:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 50,
    qualityGrade: 'yellow',
};

const createdMeal: Meal = {
    id: entityId<'meal'>('meal-1'),
    date: utcInstant('2026-05-03T12:00:00Z'),
    mealType: null,
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    totalCalories: 185,
    totalProteins: 10,
    totalFats: 12,
    totalCarbs: 8,
    totalFiber: 0,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    items: [],
    aiSessions: [],
};

const recipe: Recipe = {
    id: entityId<'recipe'>('recipe-1'),
    name: 'Rice bowl',
    servings: 4,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-05-03T12:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};

let service: QuickMealService;
let lookupRecipe: Mock<RecipeLookupService['getById']>;
let sessionEvents: SessionEventsService;
let mealService: { create: ReturnType<typeof vi.fn> };
let toastService: { success: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
const user = signal<string | null>('draft-owner');
const storageValue = (): string | null => TestBed.inject(BrowserStorageService).getItem('session', QUICK_MEAL_SESSION_KEY);

beforeEach(() => {
    user.set('draft-owner');
    lookupRecipe = vi.fn<RecipeLookupService['getById']>();
    configureDraft();
});

afterEach(() => {
    TestBed.inject(BrowserStorageService).removeItem('session', QUICK_MEAL_SESSION_KEY);
});

function configureDraft(): void {
    mealService = {
        create: vi.fn().mockReturnValue(of(createdMeal)),
    };
    toastService = {
        success: vi.fn(),
        error: vi.fn(),
    };

    TestBed.configureTestingModule({
        providers: [
            QuickMealService,
            { provide: AuthService, useValue: { getUserId: user } },
            { provide: MealService, useValue: mealService },
            { provide: RecipeLookupService, useValue: { getById: lookupRecipe } },
            { provide: FdUiToastService, useValue: toastService },
            {
                provide: TranslateService,
                useValue: {
                    instant: vi.fn((key: string) => key),
                    getCurrentLang: (): string => 'en',
                },
            },
        ],
    });

    TestBed.inject(BrowserSessionStateService).sessionId.set('draft-test-session');
    service = TestBed.inject(QuickMealService);
    sessionEvents = TestBed.inject(SessionEventsService);
}

function reloadDraft(): void {
    TestBed.resetTestingModule();
    configureDraft();
}

describe('QuickMealService date validation', () => {
    it('bases an invalid date suggestion on the edit time and recalculates it once the date is valid', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(new Date('2026-03-01T08:00:00'));
            service.updateDetails({ date: '2026-02-30', time: '13:00' });
            vi.setSystemTime(new Date('2026-03-01T19:00:00'));

            expect(service.details().mealType).toBe('BREAKFAST');
            service.updateDetails({ date: '2026-03-01' });
            expect(service.details().mealType).toBe('LUNCH');
            service.updateDetails({ mealType: 'OTHER', time: '08:00' });
            expect(service.details().mealType).toBe('OTHER');
        } finally {
            vi.useRealTimers();
        }
    });

    it('never merges quantities selected against different product revisions and keeps the conflicting draft', () => {
        service.addProduct(product);
        service.addProduct({ ...product, measurementRevision: 1, baseUnit: MeasurementUnit.PCS }, 2);
        expect(service.items()).toHaveLength(2);
        mealService.create.mockReturnValueOnce(throwError(() => ({ error: { error: 'Product.MeasurementConflict' } })));
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledWith(
            expect.objectContaining({
                items: [
                    expect.objectContaining({ expectedProductRevision: 0, expectedProductUnit: MeasurementUnit.G }),
                    expect.objectContaining({ expectedProductRevision: 1, expectedProductUnit: MeasurementUnit.PCS, amount: 2 }),
                ],
            }),
            expect.any(String),
        );
        expect(service.items()).toHaveLength(2);
        expect(toastService.error).toHaveBeenCalledWith('NUTRITION_COMPLETENESS.PRODUCT_CHANGED');
    });

    it('keeps the draft editable and blocks saving a date that normalizes to another day', () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        try {
            vi.setSystemTime(new Date('2026-03-01T08:00:00'));
            service.addProduct(product);
            service.updateDetails({ date: '2026-02-30', time: '13:00' });

            expect(service.details().mealType).toBe('BREAKFAST');
            service.saveDraft();
            expect(toastService.error).toHaveBeenCalledWith('MEAL_MANAGE.NONEXISTENT_TIME');
            expect(mealService.create).not.toHaveBeenCalled();
            expect(service.items()).toHaveLength(1);

            service.updateDetails({ date: '2026-03-01' });
            service.saveDraft();
            expect(mealService.create).toHaveBeenCalledOnce();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('QuickMealService preview translations', () => {
    it('updates translated preview names without resetting added, removed or increased portions', () => {
        const initial: QuickMealItem[] = [{ key: 'product-product-1', type: 'product', product, amount: DEFAULT_PORTION_AMOUNT }];
        service.syncPreview([product], [recipe], initial);
        service.addProduct(product);
        service.addRecipe(recipe);
        const draft = service.items();
        service.syncPreview([], [], initial);
        expect(service.items()).toEqual(draft);
        const updatedProduct = { ...product, name: 'Updated salad' };
        const updatedRecipe = { ...recipe, name: 'Updated bowl' };
        service.syncPreview([updatedProduct], [updatedRecipe], initial);
        expect(service.items()).toEqual([
            expect.objectContaining({ product: updatedProduct, amount: DOUBLE_DEFAULT_PORTION_AMOUNT }),
            expect.objectContaining({ recipe: updatedRecipe }),
        ]);

        service.removeItem('product-product-1');
        service.syncPreview([product], [recipe], initial);
        expect(service.items()).toEqual([expect.objectContaining({ recipe })]);
    });
});

describe('QuickMealService favorite portions', () => {
    it('commits replacements and additions together, keeps the draft details and undoes them together', () => {
        service.addProduct(product, CUSTOM_PRODUCT_AMOUNT);
        service.updateDetails({ comment: 'Lunch' });
        const before = service.items();
        const existing = requiredItem(before, 0);
        const dish = { type: 'recipe' as const, recipe, amount: 1, key: `recipe-${recipe.id}` };
        const initial = service.createDefaultDetails();
        expect(service.applyFavoritePortions(before, [{ ...existing, amount: DEFAULT_PORTION_AMOUNT }, dish], initial)).toBe(true);
        expect(service.items().map(item => item.amount)).toEqual([DEFAULT_PORTION_AMOUNT, 1]);
        expect(service.details().comment).toBe('Lunch');
        expect(service.applyFavoritePortions(before, [existing], initial)).toBe(false);
        service.undoLast();
        expect(service.items()).toEqual(before);
        expect(service.details().comment).toBe('Lunch');
    });

    it('seeds a new draft on the chosen date and rejects the whole batch if any portion is invalid', () => {
        const initial = service.createDefaultDetails(new Date('2026-08-12T14:05:00'));
        const dish = { type: 'recipe' as const, recipe, amount: 1, key: `recipe-${recipe.id}` };
        const bad = { type: 'product' as const, product, amount: 0, key: `product-${product.id}` };
        expect(service.applyFavoritePortions(service.items(), [dish, bad], initial)).toBe(false);
        expect(service.items()).toEqual([]);
        expect(service.applyFavoritePortions(service.items(), [dish], initial)).toBe(true);
        expect(service.details()).toMatchObject({ date: '2026-08-12', time: '14:05' });
        service.undoLast();
        expect(service.items()).toEqual([]);
    });
});

describe('QuickMealService inline undo', () => {
    it('applies the whole picker result with a single undo and rejects an overflowing batch as a whole', () => {
        service.addProduct(product, CUSTOM_PRODUCT_AMOUNT);
        const before = service.items();
        const first = before[0];
        if (first === undefined) {
            throw new Error('Missing initial product');
        }
        const newDish = { type: 'recipe' as const, recipe, amount: 1, key: `recipe-${recipe.id}` };
        expect(service.addItems([newDish, { ...first, amount: MAXIMUM_CONSUMED_QUANTITY }])).toBe(false);
        expect(service.items()).toBe(before);
        expect(service.addItems([newDish, first])).toBe(true);
        expect(service.items().map(item => item.amount)).toEqual([CUSTOM_PRODUCT_AMOUNT * 2, 1]);
        service.undoLast();
        expect(service.items()).toEqual(before);
    });

    it('undoes just the latest merged portion without an extra notification', () => {
        service.addProductWithUndo(product, CUSTOM_PRODUCT_AMOUNT);
        service.addProductWithUndo(product, DEFAULT_PORTION_AMOUNT);
        expect(toastService.success).not.toHaveBeenCalled();
        expect(service.undoKind()).toBe('add');
        expect(service.items()[0]?.amount).toBe(CUSTOM_PRODUCT_AMOUNT + DEFAULT_PORTION_AMOUNT);
        service.undoLast();
        expect(service.items()[0]?.amount).toBe(CUSTOM_PRODUCT_AMOUNT);
        expect(service.undoKind()).toBeNull();
    });

    it('removes only the newly added product and keeps the draft details', () => {
        service.addRecipe(recipe);
        service.addProductWithUndo(product, CUSTOM_PRODUCT_AMOUNT);
        service.updateDetails({ comment: 'Latest note' });
        service.undoLast();
        expect(service.items()).toEqual([expect.objectContaining({ recipe })]);
        expect(service.details().comment).toBe('Latest note');
    });

    it('cannot replace a subsequent edit with an earlier draft', () => {
        service.addProductWithUndo(product, CUSTOM_PRODUCT_AMOUNT);
        const current = requiredItem(service.items(), 0);
        service.updateItem(current.key, { ...current, amount: DEFAULT_PORTION_AMOUNT });
        expect(service.undoKind()).toBeNull();
        service.undoLast();
        expect(service.items()[0]?.amount).toBe(DEFAULT_PORTION_AMOUNT);
    });

    it('invalidates undo before dispatching a save and never restores a submitted amount', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValueOnce(pending);
        service.addProductWithUndo(product, CUSTOM_PRODUCT_AMOUNT);
        service.saveDraft();
        expect(service.undoKind()).toBeNull();
        service.undoLast();
        expect(service.items()[0]?.amount).toBe(CUSTOM_PRODUCT_AMOUNT);
        service.addProductWithUndo(product, DEFAULT_PORTION_AMOUNT);
        pending.next(createdMeal);
        service.undoLast();
        expect(service.items()[0]?.amount).toBe(DEFAULT_PORTION_AMOUNT);
        reloadDraft();
        expect(service.items()[0]?.amount).toBe(DEFAULT_PORTION_AMOUNT);
    });

    it('cannot restore another user’s portions after a session change', () => {
        service.addProduct(product);
        service.addProductWithUndo(product, CUSTOM_PRODUCT_AMOUNT);
        sessionEvents.notifySessionEnded();
        service.undoLast();
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBeNull();
    });

    it('never silently replaces an invalid or overflowing amount with the default portion', () => {
        expect(service.addProductWithUndo(product, Number.NaN)).toBe(false);
        expect(service.addProductWithUndo(product, 0)).toBe(false);
        expect(service.items()).toEqual([]);
        expect(service.addProductWithUndo(product, MAXIMUM_CONSUMED_QUANTITY)).toBe(true);
        expect(service.addProductWithUndo(product, 1)).toBe(false);
        expect(service.items()[0]?.amount).toBe(MAXIMUM_CONSUMED_QUANTITY);
        expect(toastService.error).toHaveBeenLastCalledWith('MEAL_MANAGE.MAX_AMOUNT_ERROR');
    });
});

describe('QuickMealService removal and clear', () => {
    it.each(['clear', 'remove'] as const)('restores the complete draft after %s', kind => {
        service.addRecipe(recipe);
        service.updateDetails({ comment: 'Breakfast', date: '2026-10-04', mealType: 'SNACK', preMealSatietyLevel: 2 });
        const before = service.details();
        if (kind === 'clear') {
            service.clearWithUndo();
        } else {
            service.removeItem(requiredItem(service.items(), 0).key);
        }
        expect(service.undoKind()).toBe(kind);
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBeNull();
        service.undoLast();
        expect(service.details()).toEqual(before);
        expect(service.items()).toEqual([expect.objectContaining({ recipe })]);
        reloadDraft();
        expect(service.details()).toEqual(before);
    });

    it('restores a removed item in its original position', () => {
        service.addProduct(product);
        service.addRecipe(recipe);
        const original = service.items();
        service.removeItem(requiredItem(original, 0).key);
        expect(service.undoKind()).toBe('remove');
        service.undoLast();
        expect(service.items()).toEqual(original);
    });

    it('only expires the latest action after its full lifetime', () => {
        const beforeExpiry = 6_000;
        const untilExpiry = 1_000;
        vi.useFakeTimers();
        try {
            service.addRecipe(recipe);
            vi.advanceTimersByTime(beforeExpiry);
            service.clearWithUndo();
            vi.advanceTimersByTime(untilExpiry);
            expect(service.undoKind()).toBe('clear');
            vi.advanceTimersByTime(beforeExpiry);
            expect(service.undoKind()).toBeNull();
            service.undoLast();
            expect(service.items()).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Quick meal session validation', () => {
    const owner = 'draft-owner';
    const details = {
        date: '2026-05-03',
        time: '12:00',
        comment: '',
        suggestedMealType: 'LUNCH',
        preMealSatietyLevel: null,
        postMealSatietyLevel: null,
    };
    const source = { ...product, createdAt: product.createdAt.toISOString(), qualityGrade: 'red' };
    const valid = { key: 'milk', amount: 1, type: 'product', product: source };
    const session = { owner, details, operation: null, items: [valid] };
    it('refuses missing draft details even with a valid food snapshot', () => {
        expect(readSessionDraft({ ...session, details: null }, owner)).toBeNull();
    });
    it.each([
        { reason: 'missing row', row: null },
        { reason: 'empty portion', row: { ...valid, amount: 0 } },
        { reason: 'invalid nutrient mask', row: { ...valid, product: { ...source, unknownNutrients: ['price'] } } },
        { reason: 'invalid type', row: { ...valid, type: 'unknown' } },
    ])('rejects the whole draft for $reason rather than silently dropping a row', ({ row }) => {
        expect(readSessionDraft({ ...session, items: [valid, row] }, owner)).toBeNull();
    });
    it('retains low grade products and a recipe with explicitly unknown macros', () => {
        const item = { key: 'rice', amount: 1, type: 'recipe', recipe: { ...recipe, unknownNutrients: ['carbsPerBase'] } };
        expect(readSessionDraft({ ...session, items: [valid, item] }, owner)?.items).toMatchObject([
            { product: { qualityGrade: 'red' } },
            { recipe: { unknownNutrients: ['carbsPerBase'] } },
        ]);
    });
});

describe('Quick meal draft safety', () => {
    it('does not clear an empty draft or a draft being submitted', () => {
        service.clearWithUndo();
        expect(service.undoKind()).toBeNull();
        mealService.create.mockReturnValueOnce(new Subject<Meal>());
        service.addProduct(product);
        service.saveDraft();
        expect(service.isSaving()).toBe(true);
        service.clearWithUndo();
        expect(service.items()).toMatchObject([{ product }]);
        expect(service.undoKind()).toBeNull();
    });
    it('rechecks an amount changed by a consumer before dispatching the draft', () => {
        service.addRecipe(recipe);
        requiredItem(service.items(), 0).amount = 0;
        service.saveDraft();
        expect(mealService.create).not.toHaveBeenCalled();
        expect(toastService.error).toHaveBeenCalledWith('FORM_ERRORS.INVALID_NUMBER');
        expect(service.hasItems()).toBe(true);
    });
    it('keeps a public preview isolated while an anonymous session gains an owner', () => {
        user.set(null);
        TestBed.tick();
        service.setPreviewItems([{ key: 'preview', type: 'recipe', amount: 1, recipe }]);
        user.set('new-owner');
        TestBed.tick();
        expect(service.items()).toMatchObject([{ key: 'preview' }]);
        expect(storageValue()).toBeNull();
        service.exitPreview();
        expect(service.items()).toEqual([]);
    });
});

describe('QuickMealService session recovery', () => {
    it('restores product and recipe revisions, nutrition, explicit type and notes without storing source notes or steps', () => {
        service.addProduct({ ...product, measurementRevision: 2, comment: 'Private product note', unknownNutrients: ['fiberPerBase'] });
        service.addRecipe(
            {
                ...recipe,
                comment: 'Private recipe note',
                servingRevision: 'chosen',
                totalCalories: 300,
                cookedWeightGrams: 450,
                steps: [{ id: 'step', stepNumber: 1, instruction: 'Private recipe instruction', ingredients: [] }],
            },
            2,
        );
        service.updateDetails({ comment: 'Lunch', date: '2026-05-03', time: '13:00', mealType: 'SNACK', postMealSatietyLevel: 4 });
        const before = service.details();
        expect(storageValue()).not.toContain('Private product note');
        expect(storageValue()).not.toContain('Private recipe');
        reloadDraft();
        expect(service.items()).toMatchObject([
            { key: 'product-product-1-v2', product: { createdAt: product.createdAt, unknownNutrients: ['fiberPerBase'] } },
            { key: 'recipe-recipe-1-vchosen', recipe: { steps: [], totalCalories: 300, cookedWeightGrams: 450 } },
        ]);
        expect(service.details()).toEqual(before);
        expect(service.undoKind()).toBeNull();
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledWith(
            expect.objectContaining({
                items: [
                    expect.objectContaining({ expectedProductRevision: 2, expectedProductUnit: 'G', amount: DEFAULT_PORTION_AMOUNT }),
                    expect.objectContaining({ expectedRecipeRevision: 'chosen', amount: 2 }),
                ],
            }),
            expect.any(String),
        );
        expect(storageValue()).toBeNull();
    });

    it('regenerates a suggested type on time change and reuses an unchanged operation after reload', () => {
        service.addProduct(product);
        service.updateDetails({ time: '08:30' });
        reloadDraft();
        service.updateDetails({ time: '13:00' });
        expect(service.details().mealType).toBe('LUNCH');
        mealService.create.mockReturnValue(throwError(() => new Error('offline')));
        service.saveDraft();
        const original = requiredItem(mealService.create.mock.calls, 0);
        reloadDraft();
        service.saveDraft();
        expect(mealService.create.mock.calls).toEqual([original]);
        expect(storageValue()).toBeNull();
    });

    it('rejects mismatched ownership and malformed drafts without loading partial contents', () => {
        service.addProduct(product);
        user.set('new-owner');
        reloadDraft();
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBeNull();
        service.addRecipe(recipe);
        const invalid = storageValue()?.replace('recipe-recipe-1', 'mismatched') ?? '';
        TestBed.inject(BrowserStorageService).setItem('session', QUICK_MEAL_SESSION_KEY, invalid);
        reloadDraft();
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBeNull();
    });

    it('never overwrites the signed-in draft with a public preview or restores it on sign-in', () => {
        service.addProduct(product);
        const saved = storageValue();
        service.setPreviewItems([]);
        service.addRecipe(recipe);
        expect(service.undoKind()).toBeNull();
        expect(storageValue()).toBe(saved);
        service.exitPreview();
        expect(service.items()).toMatchObject([{ type: 'product' }]);
        sessionEvents.notifyAuthenticated();
        expect(storageValue()).toBeNull();
        expect(service.items()).toEqual([]);
    });
});

describe('QuickMealService recipe mass recovery', () => {
    it('restores only the known weight of the selected version without storing ingredients or instructions', () => {
        const step = {
            id: 'step',
            stepNumber: 1,
            instruction: 'Private instructions',
            ingredients: [
                recipeIngredientFromStored({ id: 'rice', amount: 100, productBaseUnit: 'G' }),
                recipeIngredientFromStored({ id: 'beans', amount: 200, productBaseUnit: 'G' }),
            ],
        };
        const measured = { ...recipe, servingRevision: 'weighed', servings: 2, steps: [step] };
        service.addRecipe(measured);
        service.addRecipe({ ...measured, servingRevision: 'unknown', steps: [] });
        service.addRecipe({ ...measured, servingRevision: 'historical', snapshotTotalGrams: null });
        expect(storageValue()).not.toContain('Private instructions');
        expect(storageValue()).not.toContain('ingredients');
        reloadDraft();

        const weights = TestBed.inject(RecipeServingWeightService);
        expect(service.items().map(item => item.type === 'recipe' && weights.availableServingMass(item.recipe))).toEqual([
            { kind: 'known', gramsPerServing: 150 },
            null,
            { kind: 'unknown' },
        ]);
        expect(lookupRecipe).not.toHaveBeenCalled();
    });

    it('persists an ingredient weight obtained while editing a list recipe without starting another lookup', async () => {
        lookupRecipe.mockReturnValue(of({ ...recipe, steps: [{ ingredients: [{ amount: 600, productBaseUnit: 'G' }] }] }));
        service.addRecipe(recipe);
        expect(lookupRecipe).not.toHaveBeenCalled();
        const mass = await firstValueFrom(TestBed.inject(RecipeServingWeightService).loadServingMass(recipe));
        const item = requiredItem(service.items(), 0);
        service.updateItem(item.key, { ...item, amount: 2 });
        reloadDraft();
        const restored = requiredItem(service.items(), 0);
        expect(restored.type === 'recipe' && TestBed.inject(RecipeServingWeightService).availableServingMass(restored.recipe)).toEqual(
            mass,
        );
        expect(lookupRecipe).toHaveBeenCalledExactlyOnceWith(recipe.id);
    });
});

describe('QuickMealService session boundaries', () => {
    it('waits for the confirmed owner on startup and clears the active draft on an account switch', () => {
        service.addRecipe(recipe);
        const saved = storageValue();
        user.set(null);
        reloadDraft();
        TestBed.tick();
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBe(saved);
        user.set('draft-owner');
        TestBed.tick();
        expect(service.items()).toMatchObject([{ type: 'recipe' }]);
        service.addProduct(product);
        user.set('other-owner');
        TestBed.tick();
        service.undoLast();
        expect(service.items()).toEqual([]);
        expect(storageValue()).toBeNull();
    });

    it('keeps a temporary impersonation draft separate and does not store it', () => {
        service.addProduct(product);
        const context = TestBed.inject(BrowserSessionStateService).contextId;
        context.set('temporary');
        TestBed.tick();
        expect(service.items()).toEqual([]);
        service.addRecipe(recipe);
        expect(storageValue()).toBeNull();
        context.set(null);
        TestBed.tick();
        expect(service.items()).toEqual([]);
    });
});

describe('QuickMealService draft validation', () => {
    it('keeps a long comment and blocks the request until it fits the API limit', () => {
        service.addProduct(product);
        const comment = 'x'.repeat(MEAL_MANAGE_COMMENT_LIMIT);
        service.updateDetails({ comment: `${comment}x` });
        service.saveDraft();
        expect(mealService.create).not.toHaveBeenCalled();
        expect(toastService.error).toHaveBeenCalledWith('QUICK_MEAL.COMMENT_TOO_LONG');
        expect(service.details().comment).toBe(`${comment}x`);
        service.updateDetails({ comment });
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledOnce();
    });
});

describe('QuickMealService draft items', () => {
    it('uses product default portion amount for quick add', () => {
        service.addProduct(product);

        expect(service.items()).toEqual([
            expect.objectContaining({
                key: 'product-product-1',
                amount: DEFAULT_PORTION_AMOUNT,
            }),
        ]);
    });

    it('adds another default portion when the same product is added again', () => {
        service.addProduct(product);
        service.addProduct(product);

        expect(service.items()[0]?.amount).toBe(DOUBLE_DEFAULT_PORTION_AMOUNT);
    });

    it('clears preview items when an authenticated session starts', () => {
        service.setPreviewItems([
            {
                key: 'product-product-1',
                type: 'product',
                product,
                amount: DEFAULT_PORTION_AMOUNT,
            },
        ]);

        sessionEvents.notifyAuthenticated();

        expect(service.items()).toEqual([]);
    });

    it('clears regular draft items when an authenticated session starts', () => {
        service.addProduct(product);

        sessionEvents.notifyAuthenticated();

        expect(service.items()).toEqual([]);
        expect(service.hasItems()).toBe(false);
    });

    it('clears regular draft items when the session ends', () => {
        service.addProduct(product);

        sessionEvents.notifySessionEnded();

        expect(service.items()).toEqual([]);
        expect(service.hasItems()).toBe(false);
    });

    it('updates an existing draft item amount', () => {
        service.addProduct(product);

        service.updateItem('product-product-1', {
            key: 'product-product-1',
            type: 'product',
            product,
            amount: 90,
        });

        expect(service.items()).toEqual([
            expect.objectContaining({
                key: 'product-product-1',
                amount: 90,
            }),
        ]);
        expect(typeof service.items()[0]?.flashId).toBe('number');
    });

    it('merges draft items when an edit changes the source to an existing item', () => {
        const rice: Product = {
            ...product,
            id: entityId<'product'>('product-2'),
            name: 'Rice',
            defaultPortionAmount: 120,
        };
        service.addProduct(product);
        service.addProduct(rice);

        service.updateItem('product-product-2', {
            key: 'product-product-1',
            type: 'product',
            product,
            amount: 60,
        });

        expect(service.items()).toHaveLength(1);
        expect(service.items()[0]).toEqual(
            expect.objectContaining({
                key: 'product-product-1',
                amount: 240,
            }),
        );
    });
});

describe('QuickMealService edit identity', () => {
    it('retains the replacement product measurement after an edit and reload, even with a stale row key', () => {
        service.addProduct(product);
        const original = requiredItem(service.items(), 0);
        const revised = { ...product, measurementRevision: 1, baseUnit: MeasurementUnit.PCS };
        const key = service.updateItem(original.key, { type: 'product', product: revised, key: original.key, amount: 2 });
        expect(key).toBe('product-product-1-v1');
        reloadDraft();
        expect(service.items()).toMatchObject([{ key, product: revised, amount: 2 }]);
    });

    it('keeps portions from different recipe versions separate and combines matching portions', () => {
        const first = { ...recipe, servingRevision: 'original' };
        const revised = { ...recipe, servings: 1, servingRevision: 'revised' };
        service.addRecipe(first);
        service.addRecipe(revised);
        service.addRecipe(first);

        expect(service.items()).toHaveLength(2);
        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledWith(
            expect.objectContaining({
                items: [
                    expect.objectContaining({ expectedRecipeRevision: 'original', amount: 2 }),
                    expect.objectContaining({ expectedRecipeRevision: 'revised', amount: 1 }),
                ],
            }),
            expect.any(String),
        );
    });

    it('uses the newly selected recipe version when an edit still carries the original row key', () => {
        const first = { ...recipe, servingRevision: 'original' };
        const revised = { ...recipe, servings: 1, servingRevision: 'revised' };
        service.addRecipe(first);
        service.addRecipe(revised);
        const originalKey = 'recipe-recipe-1-voriginal';

        const key = service.updateItem(originalKey, { key: originalKey, type: 'recipe', recipe: revised, amount: 2 });

        expect(key).toBe('recipe-recipe-1-vrevised');
        expect(service.items()).toEqual([expect.objectContaining({ key, recipe: revised, amount: 3 })]);
    });

    it.each<QuickMealItem>([
        { key: 'product-', type: 'product', product: { ...product, id: entityId<'product'>('') }, amount: CUSTOM_PRODUCT_AMOUNT },
        { key: 'recipe-', type: 'recipe', recipe: { ...recipe, id: entityId<'recipe'>('') }, amount: 1 },
    ])('keeps the original row when an edit has no $type identity', editedItem => {
        service.addProduct(product);
        const originalItems = service.items();

        service.updateItem(`product-${product.id}`, editedItem);

        expect(service.items()).toBe(originalItems);
        expect(mealService.create).not.toHaveBeenCalled();
    });
});

describe('QuickMealService saving', () => {
    it('clears draft and shows success only when save returns created meal', () => {
        service.addProduct(product);
        service.updateDetails({
            date: '2026-05-04',
            time: '13:45',
            comment: 'Lunch note',
            preMealSatietyLevel: 2,
            postMealSatietyLevel: 4,
        });

        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledWith(
            expect.objectContaining({
                date: new Date('2026-05-04T13:45'),
                comment: 'Lunch note',
                items: [
                    expect.objectContaining({
                        productId: 'product-1',
                        amount: DEFAULT_PORTION_AMOUNT,
                    }),
                ],
                isNutritionAutoCalculated: true,
                preMealSatietyLevel: 2,
                postMealSatietyLevel: 4,
            }),
            expect.any(String),
        );
        expect(toastService.success).toHaveBeenCalledWith('QUICK_MEAL.SAVE_SUCCESS', { key: MEAL_FEEDBACK_TOAST_KEY });
        expect(toastService.error).not.toHaveBeenCalled();
        expect(service.items()).toEqual([]);
    });

    it('saves the serving version originally selected with the recipe quantity', () => {
        service.addRecipe({ ...recipe, servingRevision: 'chosen-portion' });

        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledWith(
            expect.objectContaining({
                items: [
                    expect.objectContaining({
                        recipeId: 'recipe-1',
                        expectedRecipeRevision: 'chosen-portion',
                        productId: null,
                        amount: 1,
                    }),
                ],
            }),
            expect.any(String),
        );
    });
});

describe('QuickMealService idempotent retries', () => {
    it('reuses one operation for an unchanged draft retry after a lost response', () => {
        mealService.create.mockReturnValueOnce(throwError(() => new Error('lost response'))).mockReturnValueOnce(of(createdMeal));
        service.addProduct(product);
        service.saveDraft();
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledTimes(2);
        expect(mealService.create.mock.calls[1]?.[1]).toBe(mealService.create.mock.calls[0]?.[1]);
        expect(mealService.create.mock.calls[0]?.[1]).toEqual(expect.any(String));
        expect(service.items()).toEqual([]);
    });

    it('starts a new operation when a failed draft changes', () => {
        mealService.create.mockReturnValue(throwError(() => new Error('lost response')));
        service.addProduct(product);
        service.saveDraft();
        service.updateDetails({ comment: 'changed draft' });
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledTimes(2);
        expect(mealService.create.mock.calls[1]?.[0]).toMatchObject({ comment: 'changed draft' });
        expect(mealService.create.mock.calls[0]?.[1]).toMatch(/\S/);
        expect(mealService.create.mock.calls[1]?.[1]).toMatch(/\S/);
        expect(mealService.create.mock.calls[1]?.[1]).not.toBe(mealService.create.mock.calls[0]?.[1]);
    });

    it('allows a second intentional save of identical food after success', () => {
        service.addProduct(product);
        service.updateDetails({ date: '2026-05-03', time: '12:00' });
        service.saveDraft();
        service.addProduct(product);
        service.updateDetails({ date: '2026-05-03', time: '12:00' });
        service.saveDraft();
        expect(mealService.create.mock.calls[1]?.[0]).toEqual(mealService.create.mock.calls[0]?.[0]);
        expect(mealService.create.mock.calls[1]?.[1]).not.toBe(mealService.create.mock.calls[0]?.[1]);
    });
});

describe('QuickMealService save failures', () => {
    it('keeps draft and shows error when save fails', () => {
        mealService.create.mockReturnValue(throwError(() => new Error('save failed')));
        service.addProduct(product);

        service.saveDraft();

        expect(toastService.error).toHaveBeenCalledWith('QUICK_MEAL.SAVE_ERROR');
        expect(toastService.success).not.toHaveBeenCalledWith('QUICK_MEAL.SAVE_SUCCESS', { key: MEAL_FEEDBACK_TOAST_KEY });
        expect(service.items()).toHaveLength(1);
    });

    it('ignores duplicate save while a meal is being created', () => {
        const pendingCreate$ = new Subject<Meal>();
        mealService.create.mockReturnValue(pendingCreate$);
        service.addProduct(product);

        service.saveDraft();
        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledOnce();
        expect(service.isSaving()).toBe(true);

        pendingCreate$.next(createdMeal);
        pendingCreate$.complete();

        expect(service.isSaving()).toBe(false);
    });
});

describe('QuickMealService asynchronous ownership', () => {
    it('retains only additional portions of the same product after saving the original portion', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValue(pending);
        service.addProduct(product);
        service.saveDraft();
        service.addProduct(product);
        pending.next(createdMeal);
        pending.complete();
        expect(service.items()).toEqual([expect.objectContaining({ product, amount: DEFAULT_PORTION_AMOUNT })]);
    });

    it('does not clear the next session draft when an old save completes', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValue(pending);
        service.addProduct(product);
        service.saveDraft();
        sessionEvents.notifySessionEnded();
        service.addRecipe(recipe);
        pending.next(createdMeal);
        pending.complete();
        expect(service.items()).toEqual([expect.objectContaining({ recipe, amount: 1 })]);
        expect(service.isSaving()).toBe(false);
        expect(pending.observed).toBe(false);
    });
    it('retains items added while an existing draft is being saved', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValue(pending);
        service.addProduct(product);
        service.saveDraft();
        service.addRecipe(recipe);
        pending.next(createdMeal);
        pending.complete();
        expect(service.items()).toEqual([expect.objectContaining({ recipe, amount: 1 })]);
    });
    it('invalidates dependent nutrition after a successful quick save', () => {
        const invalidation = vi.spyOn(TestBed.inject(NutritionDataInvalidationService), 'reportMealMutation');
        service.addProduct(product);
        service.saveDraft();
        expect(invalidation).toHaveBeenCalledTimes(1);
    });
});

describe('QuickMealService draft boundaries', () => {
    it('removes only the requested item and ignores unknown keys', () => {
        service.addProduct(product);
        service.addRecipe(recipe);
        service.removeItem('unknown');
        service.removeItem('product-product-1');
        expect(service.items()).toEqual([expect.objectContaining({ recipe })]);
    });
    it.each([
        { target: 'the original product', changesSource: false },
        { target: 'another product still in the draft', changesSource: true },
    ])('ignores a late edit targeting $target once the edited row was removed', ({ changesSource }) => {
        const remainingProduct = { ...product, id: entityId<'product'>('other-product'), name: 'Rice' };
        service.addProduct(product);
        service.addProduct(remainingProduct, CUSTOM_PRODUCT_AMOUNT);
        service.removeItem(`product-${product.id}`);

        const editedProduct = changesSource ? remainingProduct : product;
        service.updateItem(`product-${product.id}`, {
            key: `product-${editedProduct.id}`,
            type: 'product',
            product: editedProduct,
            amount: CUSTOM_PRODUCT_AMOUNT,
        });

        expect(service.items()).toEqual([expect.objectContaining({ product: remainingProduct, amount: CUSTOM_PRODUCT_AMOUNT })]);
    });

    it('does not save empty or preview drafts and resets preview on exit', () => {
        service.saveDraft();
        service.setPreviewItems([{ key: 'preview', type: 'product', product, amount: 1 }]);
        service.saveDraft();
        expect(mealService.create).not.toHaveBeenCalled();
        service.exitPreview();
        expect(service.hasItems()).toBe(false);
        service.exitPreview();
        service.addRecipe(recipe);
        service.saveDraft();
        expect(mealService.create).toHaveBeenCalledTimes(1);
    });
    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('does not substitute a default for an explicit invalid amount %s', amount => {
        expect(service.addProduct(product, amount)).toBe(false);
        expect(service.addRecipe(recipe, amount)).toBe(false);
        expect(service.items()).toEqual([]);
        expect(toastService.error).toHaveBeenLastCalledWith('FORM_ERRORS.INVALID_NUMBER');
        expect(storageValue()).toBeNull();
        expect(service.undoKind()).toBeNull();
    });
    it('ignores sources with empty IDs', () => {
        service.addProduct({ ...product, id: entityId<'product'>('') });
        service.addRecipe({ ...recipe, id: entityId<'recipe'>('') });
        expect(service.hasItems()).toBe(false);
    });
});

describe('QuickMealService quantity limits', () => {
    it.each(['product', 'recipe'])('refuses an overflowing %s addition before it changes storage or undo', kind => {
        const add = (amount: number): boolean =>
            kind === 'product' ? service.addProduct(product, amount) : service.addRecipe(recipe, amount);
        expect(add(MAXIMUM_CONSUMED_QUANTITY + 1)).toBe(false);
        expect(service.items()).toEqual([]);
        expect(add(MAXIMUM_CONSUMED_QUANTITY)).toBe(true);
        service.updateDetails({ comment: 'Keep my note' });
        const saved = storageValue();
        expect(add(1)).toBe(false);
        expect(storageValue()).toBe(saved);
        expect(toastService.error).toHaveBeenLastCalledWith('MEAL_MANAGE.MAX_AMOUNT_ERROR');
        expect(service.details().comment).toBe('Keep my note');
        service.undoLast();
        expect(service.items()).toEqual([]);
    });

    it('rejects merging into a full row and restores both source rows after a reload', () => {
        service.addProduct(product, MAXIMUM_CONSUMED_QUANTITY);
        service.addRecipe(recipe);
        service.updateDetails({ mealType: 'LUNCH', time: '13:24', comment: 'Before editing' });
        const original = service.items();
        const oldKey = requiredItem(original, 1).key;
        const replacement = { ...requiredItem(original, 0), amount: 1 };
        expect(service.updateItem(oldKey, replacement)).toBe(oldKey);
        expect(service.items()).toBe(original);
        expect(toastService.error).toHaveBeenCalledExactlyOnceWith('MEAL_MANAGE.MAX_AMOUNT_ERROR');
        reloadDraft();
        expect(service.items()).toMatchObject([
            { amount: MAXIMUM_CONSUMED_QUANTITY, product },
            { amount: 1, recipe },
        ]);
        expect(service.details()).toMatchObject({ mealType: 'LUNCH', time: '13:24', comment: 'Before editing' });
    });

    it('validates replacement quantities without adding the original row to its own limit', () => {
        service.addRecipe(recipe, MAXIMUM_CONSUMED_QUANTITY);
        const original = requiredItem(service.items(), 0);
        service.updateItem(original.key, { ...original, amount: 0 });
        service.updateItem(original.key, { ...original, amount: MAXIMUM_CONSUMED_QUANTITY + 1 });
        expect(service.items()[0]).toBe(original);
        expect(toastService.error).toHaveBeenCalledTimes(2);
        service.updateItem(original.key, { ...original, amount: MAXIMUM_CONSUMED_QUANTITY - 1 });
        expect(service.items()[0]?.amount).toBe(MAXIMUM_CONSUMED_QUANTITY - 1);
        service.addRecipe(recipe);
        expect(service.items()[0]?.amount).toBe(MAXIMUM_CONSUMED_QUANTITY);
    });
});

describe('QuickMealService pending draft replacements', () => {
    it('retains a removed and re-added product as a new draft item', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValue(pending);
        service.addProduct(product);
        service.saveDraft();
        service.removeItem('product-product-1');
        service.addProduct(product);
        pending.next(createdMeal);
        expect(service.items()).toEqual([expect.objectContaining({ product, amount: DEFAULT_PORTION_AMOUNT })]);
    });
    it('preserves both original and added portions if save fails', () => {
        const pending = new Subject<Meal>();
        mealService.create.mockReturnValue(pending);
        service.addProduct(product);
        service.saveDraft();
        service.addProduct(product);
        pending.error(new Error('offline'));
        expect(requiredItem(service.items(), 0).amount).toBe(DEFAULT_PORTION_AMOUNT + DEFAULT_PORTION_AMOUNT);
        expect(service.isSaving()).toBe(false);
    });
});

describe('QuickMealService portion defaults and preview actions', () => {
    it.each([
        { preferred: 85, last: 110, explicit: 90, expected: 90 },
        { preferred: 85, last: 110, explicit: undefined, expected: 85 },
        { preferred: null, last: 110, explicit: undefined, expected: 110 },
        { preferred: Number.NaN, last: 0, explicit: undefined, expected: DEFAULT_PORTION_AMOUNT },
    ])('resolves a product portion from $explicit, $preferred and $last', ({ preferred, last, explicit, expected }) => {
        service.addProduct({ ...product, preferredPortionAmount: preferred, lastPortionAmount: last }, explicit);
        expect(requiredItem(service.items(), 0).amount).toBe(expected);
    });

    it('uses an explicit serving amount before the product default', () => {
        service.addProduct(product, CUSTOM_PRODUCT_AMOUNT);
        expect(requiredItem(service.items(), 0).amount).toBe(CUSTOM_PRODUCT_AMOUNT);
    });

    it('uses the base amount for a legacy product with no default portion', () => {
        const legacy = { ...product, defaultPortionAmount: 0 };
        service.addProduct(legacy);
        expect(requiredItem(service.items(), 0).amount).toBe(product.baseAmount);
    });

    it('saves a positive fallback quantity when a legacy product has no base or default portion', () => {
        const legacy = { ...product, baseAmount: 0, defaultPortionAmount: 0 };
        service.addProduct(legacy);

        expect(service.items()).toEqual([expect.objectContaining({ product: legacy, amount: 1 })]);

        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                items: [
                    { productId: legacy.id, recipeId: null, expectedProductRevision: 0, expectedProductUnit: legacy.baseUnit, amount: 1 },
                ],
            }),
            expect.any(String),
        );
    });
    it('keeps a preview draft editable without toast or persistence until the preview exits', () => {
        service.setPreviewItems([]);
        service.addProduct(product);
        service.addRecipe(recipe);
        expect(service.items()).toEqual([expect.objectContaining({ product }), expect.objectContaining({ recipe })]);
        expect(toastService.success).not.toHaveBeenCalled();
        service.saveDraft();
        expect(mealService.create).not.toHaveBeenCalled();

        service.exitPreview();
        expect(service.hasItems()).toBe(false);
        service.addRecipe(recipe);
        expect(service.undoKind()).toBe('add');
        expect(toastService.success).not.toHaveBeenCalled();
    });

    it('preserves the selected meal type in the save payload even if it differs from the clock-based default', () => {
        service.addProduct(product);
        service.updateDetails({ date: '2026-05-03', time: '08:30', mealType: 'DINNER', comment: '  Dinner after work  ' });
        expect(service.details()).toMatchObject({ mealType: 'DINNER', time: '08:30' });

        service.saveDraft();

        expect(mealService.create).toHaveBeenCalledOnce();
        expect(requiredItem(mealService.create.mock.calls, 0)[0]).toMatchObject({ mealType: 'DINNER', comment: 'Dinner after work' });
    });
});
