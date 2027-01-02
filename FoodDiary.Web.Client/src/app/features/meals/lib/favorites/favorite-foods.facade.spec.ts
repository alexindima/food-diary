import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { UserService } from '../../../../shared/api/user.service';
import type { FavoriteMeal } from '../../../../shared/models/meal.data';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { type FavoriteProduct, MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type FavoriteRecipe, type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { PRODUCT_LOOKUP } from '../../../products/contracts/product-lookup';
import { RECIPE_LOOKUP } from '../../../recipes/contracts/recipe-lookup';
import { DAILY_NUTRITION } from '../../../statistics/contracts/daily-nutrition';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { FAVORITE_PRODUCTS, FAVORITE_RECIPES, type FavoriteFoodsData } from '../../contracts/favorite-foods';
import { FavoriteFoodsDialogComponent } from '../../dialogs/favorite-foods-dialog/favorite-foods-dialog';
import { FavoriteQuantityComponent } from '../../dialogs/favorite-foods-dialog/favorite-quantity';
import { MealListFacade } from '../list/meal-list.facade';
import { type QuickMealItem, QuickMealService, quickProductKey, quickRecipeKey } from '../quick/quick-meal.service';
import { FavoriteFoodsFacade } from './favorite-foods.facade';
import { draftProjection, freshProductPortion, freshRecipePortion, portionChoice, portionEditor, portionRow } from './favorite-portions';

const createdAtUtc = utcInstant('2026-10-20T12:00:00Z');
const yogurt: FavoriteProduct = {
    productName: 'Yogurt',
    id: entityId<'favorite-product'>('yogurt-star'),
    productId: entityId<'product'>('yogurt'),
    createdAtUtc,
    hasPreferredPortion: true,
    measurementRevision: 1,
    baseAmount: 100,
    baseUnit: 'G',
    preferredPortionAmount: 150,
    defaultPortionAmount: 100,
    caloriesPerBase: 74,
    proteinsPerBase: 9,
    carbsPerBase: 5,
    fatsPerBase: 2,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    qualityGrade: 'yellow',
    qualityScore: 50,
    isOwnedByCurrentUser: true,
};
const cereal: FavoriteRecipe = {
    recipeId: entityId<'recipe'>('granola'),
    recipeName: 'Granola',
    createdAtUtc,
    id: entityId<'favorite-recipe'>('granola-star'),
    servings: 2,
    preferredServings: 0.5,
    cookedWeightGrams: 80,
    ingredientCount: 2,
    servingRevision: 'recipe-v1',
    totalCalories: 336,
    totalProteins: 5,
    totalFats: 8,
    totalCarbs: 25,
    totalFiber: 5,
};
const product: Product = {
    ...yogurt,
    id: yogurt.productId,
    name: yogurt.productName,
    favoriteProductId: yogurt.id,
    baseAmount: 100,
    baseUnit: MeasurementUnit.G,
    visibility: ProductVisibility.Private,
    createdAt: new Date(createdAtUtc),
    usageCount: 1,
};
const recipe: Recipe = {
    ...cereal,
    id: cereal.recipeId,
    name: cereal.recipeName,
    favoriteRecipeId: cereal.id,
    createdAt: createdAtUtc,
    usageCount: 1,
    visibility: RecipeVisibility.Private,
    isNutritionAutoCalculated: true,
    isOwnedByCurrentUser: true,
    steps: [],
};
const first: QuickMealItem = { type: 'product', product, key: quickProductKey(product), amount: 100 };
function page<T>(data: T[], number = 1): PageOf<T> {
    return { data, page: number, limit: 10, totalItems: data.length, totalPages: 1 };
}

const lunch: FavoriteMeal = {
    id: entityId<'favorite-meal'>('lunch-star'),
    mealId: entityId<'meal'>('lunch'),
    name: null,
    createdAtUtc,
    mealDate: createdAtUtc,
    mealType: 'Lunch',
    totalCalories: 500,
    totalProteins: 30,
    totalFats: 20,
    totalCarbs: 50,
    itemCount: 2,
    unknownNutrients: ['caloriesPerBase'],
};
type Mock = ReturnType<typeof vi.fn>;
type FavoritesFixture = {
    facade: FavoriteFoodsFacade;
    fixture: DialogFixture;
    draft: {
        details: WritableSignal<{ date: string; time: string }>;
        applyFavoritePortions: Mock;
        hasItems: WritableSignal<boolean>;
        createDefaultDetails: Mock;
    };
    products: { page: Mock; restore: Mock; save: Mock };
    recipes: { save: Mock; page: Mock; remove: Mock; restore: Mock };
    meals: { remove: Mock; restore: Mock; getPage: Mock };
    detailsFacade: { repeatMeal: MealListFacade['repeatMeal']; profileZone: Mock };
    active: WritableSignal<boolean>;
    close: Mock;
    lookupRecipe: Mock;
    lookupProduct: Mock;
};

function setup(data?: FavoriteFoodsData): FavoritesFixture {
    const active = signal(true);
    const close = vi.fn();
    const details = { date: '2026-10-20', time: '09:00', suggestedMealType: 'BREAKFAST' };
    const draft = {
        items: signal([first]),
        details: signal<{ date: string; time: string }>(details),
        hasItems: signal(true),
        isSaving: signal(false),
        captureDraftSession: vi.fn(() => active),
        createDefaultDetails: vi.fn(() => details),
        applyFavoritePortions: vi.fn(() => true),
    };
    const products = {
        page: vi.fn(() => of(page([yogurt]))),
        remove: vi.fn(() => of(undefined)),
        restore: vi.fn(() => of(yogurt)),
        save: vi.fn(() => of(yogurt)),
    };
    const recipes = {
        page: vi.fn(() => of(page([cereal]))),
        save: vi.fn(() => of(cereal)),
        remove: vi.fn(() => of(undefined)),
        restore: vi.fn(() => of(cereal)),
    };
    const meals = { remove: vi.fn(() => of(undefined)), restore: vi.fn(() => of(lunch)), getPage: vi.fn(() => of(page([lunch]))) };
    const profileZone = vi.fn(() => 'UTC');
    const lookupRecipe = vi.fn(() => of(recipe));
    const lookupProduct = vi.fn(() => of(product));
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),

            { provide: AuthService, useValue: { isAuthenticated: (): boolean => true, getUserId: (): string => 'owner' } },
            { provide: UserService, useValue: { user: vi.fn(() => ({ id: 'owner', timeZoneId: profileZone() })) } },
            { provide: FD_UI_DIALOG_DATA, useValue: data ?? { tab: 'products' } },
            { provide: FdUiDialogRef, useValue: { close } },

            { provide: FavoriteMealService, useValue: meals },
            { provide: QuickMealService, useValue: draft },
            { provide: PRODUCT_LOOKUP, useValue: lookupProduct },
            { provide: RECIPE_LOOKUP, useValue: { getById: lookupRecipe } },
            { provide: FAVORITE_RECIPES, useValue: recipes },
            { provide: FAVORITE_PRODUCTS, useValue: products },
            { provide: DAILY_NUTRITION, useValue: vi.fn(() => of({ calories: 200, protein: 100, fat: 60, carbs: 250 })) },
        ],
    });
    const fixture = TestBed.createComponent(FavoriteFoodsDialogComponent);
    const facade = fixture.debugElement.injector.get(FavoriteFoodsFacade);
    const detailsFacade = {
        profileZone,
        repeatMeal: vi.spyOn(fixture.debugElement.injector.get(MealListFacade), 'repeatMeal').mockReturnValue(of(true)),
    };
    return { fixture, facade, draft, products, recipes, lookupRecipe, lookupProduct, active, meals, detailsFacade, close };
}

describe('Favorite portions', () => {
    it('previews the complete draft, keeps selection across tabs and applies one batch in display order', () => {
        const { facade, draft } = setup();
        facade.change(yogurt, { selected: true });
        facade.tab.set('recipes');
        facade.change(cereal, { selected: true });
        const addedCalories = 269;
        const replacedCalories = 195;
        expect(facade.totals().calories).toBe(addedCalories);
        facade.change(yogurt, { replace: true });
        expect(facade.totals().calories).toBe(replacedCalories);
        const done = vi.fn();
        facade.apply(done);
        expect(draft.applyFavoritePortions).toHaveBeenCalledExactlyOnceWith(
            [first],
            [expect.objectContaining({ type: 'product', amount: 150 }), expect.objectContaining({ type: 'recipe', amount: 0.5 })],
            expect.anything(),
        );
        expect(done).toHaveBeenCalledOnce();
    });
    it('uses only known cooked weights for gram entry and preserves missing macros', () => {
        const row = portionRow(portionChoice(cereal), []);
        const halfServing = 20;
        const serving = halfServing * 2;
        expect(row.grams).toBe(halfServing);
        expect(portionEditor(row, true)).toMatchObject({
            ratio: serving,
            presets: [halfServing, serving, serving + halfServing],
        });
        expect(portionRow(portionChoice({ ...cereal, cookedWeightGrams: null }), []).ratio).toBeNull();
        const { facade } = setup();
        facade.change({ ...cereal, unknownNutrients: ['proteinsPerBase'] }, { selected: true });
        expect(facade.totals()).toMatchObject({ proteins: null, calories: 158 });
        expect(facade.remaining()).toBeNull();
    });
    it('rejects stale food measurements and recipes, without committing valid siblings', () => {
        expect(freshProductPortion(yogurt, first.amount, { ...product, measurementRevision: 2 })).toBeNull();
        expect(freshRecipePortion(cereal, 1, { ...recipe, cookedWeightGrams: 120 })).toBeNull();
        expect(portionRow(portionChoice({ ...yogurt, measurementRevision: 2 }), [first]).stale).toBe(true);
        const { facade, draft, lookupRecipe } = setup();
        lookupRecipe.mockReturnValueOnce(of({ ...recipe, servingRevision: 'new' }));
        facade.change(yogurt, { selected: true });
        facade.change(cereal, { selected: true });
        facade.apply(vi.fn());
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
        expect(facade.selected().map(row => row.food.id)).toEqual([yogurt.id]);
        expect(facade.error()).toBe('FAVORITE_FOODS.CHANGED');
    });
});

describe('Favorite mutations', () => {
    it('preserves the previous favorite on a failed save, supports reset and never changes the draft early', () => {
        const { facade, draft, recipes } = setup();
        const row = portionRow({ ...portionChoice(cereal), amount: 1, selected: true }, []);
        recipes.save.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.save(row);
        expect(facade.error()).not.toBe('');
        facade.save(row, true);
        expect(recipes.save).toHaveBeenLastCalledWith(cereal, null);
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
    });
    it('refills after removal, clamps the last page and keeps undo across tab changes', async () => {
        const { facade, products } = setup();
        products.page.mockReturnValueOnce(of({ ...page([yogurt], 2), totalItems: 11, totalPages: 2 }));
        facade.page.set(2);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(facade.list()?.page).toBe(2);
        });
        products.page.mockReturnValueOnce(of({ ...page<FavoriteProduct>([], 2), totalItems: 10 }));
        facade.remove(yogurt);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(facade.list()?.page).toBe(1);
        });
        expect(products.page).toHaveBeenLastCalledWith(1, facade.size, '');
        facade.tab.set('recipes');
        const undo = facade.removed()[0];
        if (undo === undefined) {
            throw new Error('No undo');
        }
        facade.undo(undo);
        expect(products.restore).toHaveBeenCalledWith(yogurt);
        expect(facade.removed()).toEqual([]);
    });
    it('blocks double commit and skips the write if the date changes while refreshing', () => {
        const { facade, draft, lookupProduct } = setup();
        const pending = new Subject<Product>();
        lookupProduct.mockReturnValueOnce(pending);
        facade.change(yogurt, { selected: true });
        facade.apply(vi.fn());
        facade.apply(vi.fn());
        expect(lookupProduct).toHaveBeenCalledOnce();
        draft.details.set({ date: '2026-10-21', time: '09:00' });
        pending.next(product);
        pending.complete();
        expect(draft.applyFavoritePortions).not.toHaveBeenCalled();
        expect(facade.error()).toBe('FAVORITE_FOODS.DRAFT_CHANGED');
    });
});

describe('Favorite food measurement compatibility', () => {
    it('keeps a recipe already in the draft, compares the physical serving and uses defaults when no amount was saved', () => {
        const draftRecipe: QuickMealItem = { key: quickRecipeKey(recipe), type: 'recipe', recipe, amount: 1 };
        const favorite = { ...cereal, cookedWeightGrams: null, preferredServings: null };
        const source = { ...recipe, cookedWeightGrams: null, preferredServings: null };
        expect(freshRecipePortion(favorite, 1, source)).toMatchObject({ amount: 1, recipe: source });
        expect(freshRecipePortion({ ...favorite, servingRevision: undefined }, 1, source)).toBeNull();
        const row = portionRow(portionChoice(favorite), [draftRecipe]);
        expect(row).toMatchObject({ amount: 1, saved: false, total: 2, existing: draftRecipe });
        expect(portionEditor(row, false)).toMatchObject({ ratio: 1, step: 0.25, unit: 'FAVORITE_FOODS.SERVINGS' });
        const productRow = portionRow(portionChoice(yogurt), [draftRecipe]);
        expect(productRow.existing).toBeUndefined();
        const preview = draftProjection([draftRecipe], [productRow]);
        expect(preview.lines[0]).toMatchObject({ name: cereal.recipeName, unit: 'FAVORITE_FOODS.SERVINGS', entry: draftRecipe });
    });
    it('handles a missing product base and does not reuse the default portion when a favorite changes', () => {
        const row = portionRow(portionChoice({ ...yogurt, baseAmount: undefined }), []);
        expect(row.calories).toBeNull();
        expect(portionEditor(row, false)).toMatchObject({ step: 10, unit: 'GENERAL.UNITS.G' });
        expect(portionEditor(portionRow(portionChoice({ ...yogurt, baseUnit: 'PCS' }), []), false).step).toBe(1);
        expect(freshProductPortion(yogurt, 1, { ...product, preferredPortionAmount: null })).toBeNull();
    });
});

describe('Editing and restoring saved portions', () => {
    it('rejects an invalid product save and allows a corrected amount', () => {
        const { facade, products } = setup();
        const choice = portionChoice(yogurt);
        facade.save(portionRow({ ...choice, amount: 0 }, []));
        expect(products.save).not.toHaveBeenCalled();
        facade.save(portionRow(choice, []));
        expect(products.save).toHaveBeenCalledExactlyOnceWith(yogurt, yogurt.preferredPortionAmount);
    });
    it('keeps a removed recipe selection through undo and preserves an existing personal label', () => {
        const { facade, recipes } = setup();
        const favorite = { ...cereal, name: 'My granola' };
        facade.change(favorite, { selected: true, amount: 2 });
        facade.remove(favorite);
        const undo = requiredItem(facade.removed(), 0);
        expect(undo.label).toBe(favorite.name);
        expect(recipes.remove).toHaveBeenCalledWith(favorite);
        expect(facade.selected()).toEqual([]);
        facade.undo(undo);
        expect(recipes.restore).toHaveBeenCalledWith(favorite);
        expect(facade.selected()[0]).toMatchObject({ amount: 2, food: cereal });
        facade.remove(cereal);
        expect(facade.removed()[0]?.label).toBe(cereal.recipeName);
    });
    it('removes and restores an unnamed meal using the owning service', () => {
        const { facade, meals } = setup();
        facade.remove(lunch);
        expect(meals.remove).toHaveBeenCalledWith(lunch.id);
        const undo = requiredItem(facade.removed(), 0);
        expect(undo.label).toBeNull();
        facade.undo(undo);
        expect(meals.restore).toHaveBeenCalledWith(lunch.id);
        expect(facade.removed()).toHaveLength(0);
    });
    it('does not offer undo for a meal that failed to be removed', () => {
        const { facade } = setup({ tab: 'meals', removeMeal: () => of(false) });
        facade.remove(lunch);
        expect(facade.error()).toBe('MEAL_FAVORITES.REMOVE_ERROR');
        expect(facade.removed()).toHaveLength(0);
    });
    it('ignores a second action during removal and a late response after changing account', () => {
        const pending = new Subject<boolean>();
        const changed = vi.fn();
        const { facade, active } = setup({ tab: 'meals', changed, removeMeal: () => pending });
        facade.remove(lunch);
        facade.remove(yogurt);
        active.set(false);
        pending.next(true);
        pending.complete();
        TestBed.tick();
        expect(facade.pending()).toBe(false);
        expect(facade.removed()).toHaveLength(0);
        expect(changed).not.toHaveBeenCalled();
    });
});

type DialogFixture = ComponentFixture<FavoriteFoodsDialogComponent>;
function dialogButton(fixture: DialogFixture, selector: string): HTMLButtonElement {
    const button = (fixture.nativeElement as HTMLElement).querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Missing favorites button ${selector}`);
    }
    return button;
}
async function renderAsync(fixture: DialogFixture): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
}

describe('Favorites in the meal draft', () => {
    it('previews the existing draft, replaces the product, switches to one-off and commits the selected amount', async () => {
        const { fixture, facade, close, draft } = setup({ tab: 'overview' });
        expect(facade.rows()).toEqual([]);
        await renderAsync(fixture);
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('article')).toHaveLength(2);
        expect(host.querySelector('.meal')?.textContent).toContain('—');
        expect(host.querySelector('.macros')?.textContent).toContain('FAVORITE_FOODS.LEFT');
        const productRow = dialogButton(fixture, 'article .food');
        expect(productRow.textContent).toContain('FAVORITE_FOODS.PERSONAL');
        productRow.click();
        fixture.detectChanges();
        dialogButton(fixture, '.stepper button:last-child').click();
        fixture.detectChanges();
        expect(productRow.textContent).toContain('FAVORITE_FOODS.ONCE');
        const adjustedAmount = 160;
        expect(facade.selected()[0]?.total).toBe(first.amount + adjustedAmount);
        dialogButton(fixture, '.mode button:last-child').click();
        fixture.detectChanges();
        expect(facade.selected()[0]?.total).toBe(adjustedAmount);
        productRow.click();
        fixture.detectChanges();
        expect(host.querySelector('fd-favorite-quantity')).toBeNull();
        dialogButton(fixture, '.subhead button').click();
        fixture.detectChanges();
        expect(host.querySelectorAll('article')).toHaveLength(1);
        expect(host.querySelector('.meal')).toBeNull();
        dialogButton(fixture, '.summary fd-ui-button button').click();
        expect(draft.applyFavoritePortions).toHaveBeenCalledOnce();
        expect(close).toHaveBeenCalledExactlyOnceWith(false);
    });
    it('converts grams and decimal servings without rounding a positive input to zero', async () => {
        const { fixture, facade, recipes } = setup({ tab: 'recipes' });
        recipes.page.mockReturnValueOnce(
            of(page([{ ...cereal, preferredServings: null, ingredientNames: ['Oats'], imageUrl: 'https://example.com/food.jpg' }])),
        );
        await renderAsync(fixture);
        const row = dialogButton(fixture, 'article .food');
        expect(row.textContent).toContain('MEAL_PICKER.RECIPE');
        row.click();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(FavoriteQuantityComponent)).injector.get(FavoriteQuantityComponent);
        expect(editor['ingredients']()).toBe('Oats');
        dialogButton(fixture, '.choices button').click();
        fixture.detectChanges();
        editor['amount'](editor.portion(), '20,5');
        fixture.detectChanges();
        const decimalGrams = 20.5;
        expect(facade.selected()[0]?.grams).toBe(decimalGrams);
        expect(editor['displayAmount']()).toBe(decimalGrams);
        editor['amount'](editor.portion(), null);
        fixture.detectChanges();
        expect(editor['displayAmount']()).toBeNull();
        expect(facade.canApply()).toBe(false);
        const tinyAmount = 1e-8;
        editor['amount'](editor.portion(), tinyAmount);
        fixture.detectChanges();
        expect(editor['displayAmount']()).toBeGreaterThan(0);
    });
});

describe('Finding favorites', () => {
    it('searches saved products, handles cleared search and keeps only supported tabs', async () => {
        const { fixture, products, facade } = setup();
        products.page.mockReturnValue(of(page([{ ...yogurt, hasPreferredPortion: false }])));
        await renderAsync(fixture);
        const component = fixture.componentInstance;
        expect(dialogButton(fixture, 'article .food').textContent).toContain('FAVORITE_FOODS.DEFAULT');
        component['page'](2);
        component['search']('yogurt');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(products.page).toHaveBeenLastCalledWith(1, facade.size, 'yogurt');
        component['search'](null);
        expect(facade.search()).toBe('');
        for (const tab of ['overview', 'recipes', 'products', 'meals']) {
            component['tab'](tab);
            expect(facade.tab()).toBe(tab);
        }
        component['tab']('unknown');
        expect(facade.tab()).toBe('meals');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(facade.list()?.meals).toEqual([lunch]);
    });
});

describe('Repeating meals from favorites', () => {
    it('retains the dialog for pending portions, then repeats a meal for the profile date and closes', async () => {
        const { fixture, facade, close, detailsFacade } = setup({ tab: 'meals' });
        await renderAsync(fixture);
        facade.change(yogurt, { selected: true });
        fixture.componentInstance['repeat'](1);
        expect(detailsFacade.repeatMeal).not.toHaveBeenCalled();
        dialogButton(fixture, '.repeat').click();
        expect(close).not.toHaveBeenCalled();
        expect(detailsFacade.repeatMeal).toHaveBeenCalledWith(
            lunch,
            { date: new Date('2026-10-20T12:00') },
            expect.objectContaining({ timeZoneId: 'UTC' }),
            expect.any(Function),
        );
        facade.change(yogurt, { selected: false });
        dialogButton(fixture, '.repeat').click();
        expect(close).toHaveBeenCalledExactlyOnceWith(true);
    });
    it('uses the draft day if the profile clock is unavailable and closes on session invalidation', async () => {
        const { fixture, draft, active, close, detailsFacade } = setup({ tab: 'meals' });
        draft.details.set({ date: '2026-10-21', time: 'invalid' });
        detailsFacade.profileZone.mockReturnValue(null);
        await renderAsync(fixture);
        expect(fixture.componentInstance['date']()).toBe('2026-10-21');
        dialogButton(fixture, '.repeat').click();
        expect(detailsFacade.repeatMeal).toHaveBeenCalledWith(
            lunch,
            { date: new Date('2026-10-21T12:00') },
            expect.objectContaining({ timeZoneId: undefined }),
            expect.any(Function),
        );
        close.mockClear();
        active.set(false);
        fixture.detectChanges();
        expect(close).toHaveBeenCalledExactlyOnceWith(false);
        expect(fixture.componentInstance['meals']()).toEqual([]);
    });
});

describe('Recovering a removed favorite meal', () => {
    it('restores focus to retry, then to the restored item, even for an unclassified meal', async () => {
        const restoreMeal = vi.fn().mockReturnValueOnce(of(false)).mockReturnValueOnce(of(true));
        const { fixture, meals, facade } = setup({ tab: 'meals', restoreMeal });
        const meal = { ...lunch, mealType: null, unknownNutrients: null };
        meals.getPage
            .mockReturnValueOnce(of(page([meal])))
            .mockReturnValueOnce(of(page([])))
            .mockReturnValueOnce(of(page([meal])));
        await renderAsync(fixture);
        expect(fixture.componentInstance['meals']()[0]).toMatchObject({ calories: lunch.totalCalories, label: 'MEAL_TYPES.OTHER' });
        dialogButton(fixture, '[data-favorite]').click();
        await renderAsync(fixture);
        const undo = dialogButton(fixture, '.undo button');
        expect(document.activeElement).toBe(undo);
        undo.click();
        await renderAsync(fixture);
        expect(facade.error()).toBe('MEAL_FAVORITES.RESTORE_ERROR');
        expect(document.activeElement).toBe(undo);
        undo.click();
        await renderAsync(fixture);
        expect(restoreMeal).toHaveBeenLastCalledWith(meal);
        expect(facade.removed()).toHaveLength(0);
        expect(document.activeElement).toBe(dialogButton(fixture, '[data-favorite]'));
    });
    it('uses the selected profile day without a draft and refreshes after a failed repeat', async () => {
        const day = new Date('2026-10-20T12:00');
        const { facade, draft, fixture, meals, close } = setup({
            tab: 'meals',
            day,
            zone: 'UTC',
            repeat: (_meal, refresh) => {
                refresh();
                return of(false);
            },
        });
        draft.hasItems.set(false);
        await renderAsync(fixture);
        expect(draft.createDefaultDetails).toHaveBeenCalledExactlyOnceWith(expect.any(Date));
        expect(facade.when().mealType).toBe('BREAKFAST');
        dialogButton(fixture, '.repeat').click();
        await renderAsync(fixture);
        expect(meals.getPage).toHaveBeenCalledTimes(2);
        expect(facade.error()).toBe('MEAL_FAVORITES.ADD_ERROR');
        expect(close).not.toHaveBeenCalled();
    });
});
