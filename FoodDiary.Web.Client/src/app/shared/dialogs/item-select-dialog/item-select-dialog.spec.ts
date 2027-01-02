import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject } from 'rxjs';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../testing/dom-testing';
import { APP_SEARCH_DEBOUNCE_MS } from '../../../config/runtime-ui.tokens';
import { INGREDIENT_PRODUCTS } from '../../../features/products/contracts/product-lookup';
import { INGREDIENT_RECIPES } from '../../../features/recipes/contracts/recipe-lookup';
import { MeasurementUnit, type Product, ProductType, ProductVisibility } from '../../models/product.data';
import { type Recipe, RecipeVisibility } from '../../models/recipe.data';
import { utcInstant } from '../../models/semantics/date-value';
import { entityId } from '../../models/semantics/entity-id';
import { ItemSelectDialogComponent } from './item-select-dialog';
import { injectItemPickerFilters } from './item-select-dialog-lib/item-picker-filters';
import { ItemPickerSelection, pickerNutrition } from './item-select-dialog-lib/item-picker-selection';
import type { ItemSelectDialogData, ItemSelectResult } from './item-select-dialog-lib/item-select-dialog.types';

const BASE_AMOUNT = 100;
const DEFAULT_PORTION_AMOUNT = 100;
const CALORIES = 52;
const PROTEINS = 0.3;
const FATS = 0.2;
const CARBS = 14;
const FIBER = 2.4;
const ZERO_VALUE = 0;
const QUALITY_SCORE = 85;
const SERVINGS = 2;

const product: Product = {
    id: entityId<'product'>('product-id'),
    name: 'Apple',
    productType: ProductType.Fruit,
    baseUnit: MeasurementUnit.G,
    baseAmount: BASE_AMOUNT,
    defaultPortionAmount: DEFAULT_PORTION_AMOUNT,
    caloriesPerBase: CALORIES,
    proteinsPerBase: PROTEINS,
    fatsPerBase: FATS,
    carbsPerBase: CARBS,
    fiberPerBase: FIBER,
    alcoholPerBase: ZERO_VALUE,
    usageCount: ZERO_VALUE,
    visibility: ProductVisibility.Public,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    isOwnedByCurrentUser: true,
    qualityScore: QUALITY_SCORE,
    qualityGrade: 'green',
};
const recipe: Recipe = {
    id: entityId<'recipe'>('recipe-id'),
    name: 'Porridge',
    servings: SERVINGS,
    visibility: RecipeVisibility.Public,
    usageCount: ZERO_VALUE,
    createdAt: utcInstant('2026-01-01T00:00:00.000Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
    totalCalories: 300,
    totalProteins: 12,
    totalFats: 4,
    totalCarbs: 54,
};

const fruit = { type: 'Product', key: `product:${product.id}`, product } as const;
const breakfast = { type: 'Recipe', key: `recipe:${recipe.id}`, recipe } as const;
const confirm = '.item-picker__confirm button';
const quantity = '.adjust input';
const details = '.item-picker-row__details';
const toggle = '.item-picker-row__toggle';

type Queries = { products: ReturnType<typeof vi.fn>; recipes: ReturnType<typeof vi.fn> };
function setup(): Queries {
    TestBed.resetTestingModule();
    stubScrollIntoView();
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }));
    const products = vi.fn().mockReturnValue(of({ recentItems: [], allProducts: pickerPage([product]) }));
    const recipes = vi.fn().mockReturnValue(of({ recentItems: [], allRecipes: pickerPage([recipe]) }));
    TestBed.configureTestingModule({
        imports: [ItemSelectDialogComponent],
        providers: [
            provideRouter([]),
            provideTranslateService({ lang: 'en' }),
            { provide: APP_SEARCH_DEBOUNCE_MS, useValue: 0 },
            { provide: INGREDIENT_PRODUCTS, useValue: products },
            { provide: INGREDIENT_RECIPES, useValue: recipes },
        ],
    });
    const dialogs = TestBed.inject(FdUiDialogService);
    onTestFinished(() => {
        dialogs.closeAll();
        vi.unstubAllGlobals();
    });
    return { products, recipes };
}
function pickerPage<T>(data: T[]): { data: T[]; page: number; totalPages: number; totalItems: number; limit: number } {
    return { data, page: 1, totalPages: 1, totalItems: data.length, limit: data.length };
}

function openRenderedPicker(
    data: ItemSelectDialogData,
    openCreation?: ReturnType<typeof vi.fn>,
): FdUiDialogRef<ItemSelectDialogComponent, ItemSelectResult | null> {
    const providers = openCreation === undefined ? [] : [{ provide: FdUiDialogService, useValue: { open: openCreation } }];
    const ref = TestBed.inject(FdUiDialogService).open<ItemSelectDialogComponent, ItemSelectDialogData, ItemSelectResult | null>(
        ItemSelectDialogComponent,
        { data, providers },
    );
    TestBed.tick();
    return ref;
}

function changeSearch(host: HTMLElement, selector: string, value: string): void {
    const search = requiredPickerElement(host, selector, HTMLInputElement);
    search.value = value;
    search.dispatchEvent(new Event('input', { bubbles: true }));
    TestBed.tick();
}

function requiredPickerElement<T extends HTMLElement>(host: ParentNode, selector: string, type: new () => T): T {
    const element = host.querySelector(selector);
    if (!(element instanceof type)) {
        throw new Error(`Missing ${selector} in the item picker.`);
    }
    return element;
}

function rendered(
    data: ItemSelectDialogData,
    creation?: ReturnType<typeof vi.fn>,
): Queries & {
    host: HTMLElement;
    ref: ReturnType<typeof openRenderedPicker>;
    click: (selector: string) => void;
    picked: ReturnType<typeof vi.fn>;
} {
    const queries = setup();
    const ref = openRenderedPicker(data, creation);
    const picked = vi.fn();
    ref.afterClosed().subscribe(picked);
    const host = requiredPickerElement(document, 'fd-item-select-dialog', HTMLElement);
    function click(selector: string): void {
        requiredPickerElement(host, selector, HTMLButtonElement).click();
        TestBed.tick();
    }
    return { host, ref, click, picked, ...queries };
}

describe('Combined ingredient picker', () => {
    it('keeps edited portions across searches, type switches and review, then returns a single ordered batch', () => {
        const { host, click, picked, recipes } = rendered({ multiple: true, allowText: true, contextName: 'Breakfast' });
        expect(host.textContent).toContain('Breakfast');
        click(details);
        changeSearch(host, quantity, '150');
        changeSearch(host, '.item-picker__search input', 'porr');
        click('fd-ui-segmented-toggle button[value="recipes"]');
        expect(recipes.mock.lastCall?.[0]).toMatchObject({ filters: { search: 'porr' } });
        click(toggle);
        expect(picked).not.toHaveBeenCalled();
        click('.heading button');
        expect(host.querySelectorAll(details)).toHaveLength(2);
        expect(requiredPickerElement(host, '.picker-footer', HTMLElement).textContent).toContain('228');
        click(confirm);
        expect(picked).toHaveBeenCalledExactlyOnceWith({
            type: 'Multiple',
            items: [
                { type: 'Product', product, amount: 150 },
                { type: 'Recipe', recipe, amount: 1 },
            ],
        });
    });
    it('lets the user remove the last selection without losing the search', () => {
        const { host, click, picked } = rendered({ initialTab: 'Product', multiple: true });
        click(toggle);
        click('.heading button');
        click(toggle);
        expect(host.querySelectorAll('.picked')).toHaveLength(0);
        click(confirm);
        expect(picked).not.toHaveBeenCalled();
        click('.cancel button');
        expect(picked).toHaveBeenCalledExactlyOnceWith(null);
    });
});

describe('Ingredient picker modes', () => {
    it.each([true, false])('accepts text only if enabled, trimmed and no chosen foods would be lost (multiple=%s)', multiple => {
        const { host, click, picked } = rendered({ allowText: true, multiple });
        expect(host.textContent).toContain(multiple ? 'ITEM_PICKER.ADD_TITLE' : 'RECIPE_MANAGE.INGREDIENT_PICKER_TITLE');
        const text = '.extra fd-ui-button:last-child';
        const input = '.item-picker__search input';
        const tooLong = 257;
        changeSearch(host, input, 'a'.repeat(tooLong));
        expect(requiredPickerElement(host, text, HTMLElement).hidden).toBe(true);
        changeSearch(host, input, '   ');
        expect(requiredPickerElement(host, text, HTMLElement).hidden).toBe(true);
        requiredPickerElement(host, text, HTMLElement).dispatchEvent(new Event('click'));
        expect(picked).not.toHaveBeenCalled();
        changeSearch(host, input, '  vanilla  ');
        click(`${text} button`);
        expect(picked).toHaveBeenCalledExactlyOnceWith({ type: 'Text', name: 'vanilla' });
    });
    it('locks recipe-only mode and requires whole servings for plans', () => {
        const { host, click, products, picked } = rendered({ initialTab: 'Recipe', lockInitialTab: true, plan: true });
        expect(host.querySelector('fd-ui-segmented-toggle')).toBeNull();
        expect(products).not.toHaveBeenCalled();
        click(details);
        changeSearch(host, quantity, '1.5');
        click(confirm);
        expect(picked).not.toHaveBeenCalled();
        changeSearch(host, quantity, '2');
        click(confirm);
        expect(picked).toHaveBeenCalledExactlyOnceWith({ type: 'Recipe', recipe, amount: 2 });
    });
    it('emits only the confirmed selection when embedded', () => {
        setup();
        const fixture = TestBed.createComponent(ItemSelectDialogComponent);
        fixture.componentRef.setInput('embedded', true);
        fixture.componentRef.setInput('options', { initialTab: 'Recipe', hideAmount: true });
        const picked = vi.fn();
        fixture.componentInstance.foodSelected.subscribe(picked);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        requiredPickerElement(host, details, HTMLButtonElement).click();
        fixture.detectChanges();
        expect(host.querySelector(quantity)).toBeNull();
        expect(picked).not.toHaveBeenCalled();
        requiredPickerElement(host, confirm, HTMLButtonElement).click();
        expect(picked).toHaveBeenCalledExactlyOnceWith({ type: 'Recipe', recipe, amount: 1 });
    });
    it('cancels the embedded selection even if its scrolling container is detached', () => {
        setup();
        const fixture = TestBed.createComponent(ItemSelectDialogComponent);
        fixture.componentRef.setInput('embedded', true);
        const cancelled = vi.fn();
        fixture.componentInstance.cancelled.subscribe(cancelled);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const picker = requiredPickerElement(host, '.item-picker', HTMLElement);
        picker.remove();
        changeSearch(picker, '.item-picker__search input', 'apple');
        requiredPickerElement(host, '.cancel button', HTMLButtonElement).click();
        expect(cancelled).toHaveBeenCalledOnce();
    });
});

describe('Catalog boundaries and unavailable actions', () => {
    it('separates recent results from the catalog and falls back when a thumbnail fails', () => {
        const { products } = setup();
        const recent = { ...product, productType: null, imageUrl: 'https://example.org/apple.jpg' };
        products.mockReturnValueOnce(of({ recentItems: [recent], allProducts: pickerPage([recent]) }));
        openRenderedPicker({});
        const host = requiredPickerElement(document, 'fd-item-select-dialog', HTMLElement);
        expect(host.querySelector('.heading')?.textContent).toContain('MEAL_PICKER.TABS.RECENT');
        expect(host.querySelector('.results h4')?.textContent).toContain('ITEM_PICKER.CATALOG');
        const row = requiredPickerElement(host, details, HTMLButtonElement);
        const image = requiredPickerElement(row, 'img', HTMLImageElement);
        image.dispatchEvent(new Event('error'));
        TestBed.tick();
        expect(row.querySelector('img')).toBeNull();
        expect(row.querySelector('.fallback')).not.toBeNull();
        expect(row.textContent).toContain(product.name);
    });

    it('can read a partial initial catalog when either preview source is absent', () => {
        const { products, recipes } = setup();
        products.mockReturnValueOnce(of(null));
        const ref = openRenderedPicker({});
        expect(document.querySelector(details)?.textContent).toContain(recipe.name);
        ref.close();
        TestBed.tick();
        recipes.mockReturnValueOnce(of(null));
        openRenderedPicker({});
        expect(document.querySelector(details)?.textContent).toContain(product.name);
    });

    it('keeps a locked product slot in place if the new product has incompatible units', () => {
        const open = vi.fn().mockReturnValue({ afterClosed: () => of(product) });
        const { host, picked, click } = rendered({ lockInitialTab: true, requiredUnit: MeasurementUnit.ML }, open);
        expect(host.textContent).toContain('MEAL_MANAGE.ITEM_SELECT_DIALOG.PRODUCT_TITLE');
        click('.extra button');
        expect(host.querySelector('[role=alert]')?.textContent).toContain('ITEM_PICKER.WRONG_UNIT');
        expect(host.querySelector('.picked')).toBeNull();
        expect(picked).not.toHaveBeenCalled();
    });

    it('ignores stale creation and confirmation events after switching to a recipe-only replacement', () => {
        const open = vi.fn();
        const { host, picked, click } = rendered({ initialTab: 'Recipe', occupiedRecipe: recipe }, open);
        expect(host.querySelector(confirm)?.textContent).toContain('ITEM_PICKER.REPLACE');
        expect(requiredPickerElement(host, confirm, HTMLButtonElement).disabled).toBe(true);
        requiredPickerElement(host, '.extra fd-ui-button', HTMLElement).dispatchEvent(new Event('click'));
        requiredPickerElement(host, '.item-picker__confirm', HTMLElement).dispatchEvent(new Event('click'));
        expect(open).not.toHaveBeenCalled();
        expect(picked).not.toHaveBeenCalled();
        click('.favorite button');
        expect(host.querySelector('.heading')?.textContent).toContain('MEAL_PICKER.TABS.FAVORITES');
    });

    it('defaults to a combined catalog when hosted without dialog data', () => {
        setup();
        const fixture = TestBed.createComponent(ItemSelectDialogComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll(details)).toHaveLength(2);
        expect(host.textContent).toContain(product.name);
        expect(host.textContent).toContain(recipe.name);
    });
});

describe('Picker filters', () => {
    it('keeps filters per tab, includes cleared options and ignores a dismissed dialog', () => {
        const open = vi.fn();
        TestBed.configureTestingModule({ providers: [{ provide: FdUiDialogService, useValue: { open } }] });
        const filters = TestBed.runInInjectionContext(injectItemPickerFilters);
        filters.open('all');
        expect(open).not.toHaveBeenCalled();
        expect(filters.active()).toEqual({ all: false, products: false, recipes: false });
        const defaults = { caloriesFrom: null, caloriesTo: null, hasImage: null, onlyMine: false };
        const selected = { ...defaults, productTypes: [ProductType.Fruit], onlyMine: true };
        const quick = { ...defaults, category: 'dessert', maxTotalTime: null };
        const apply = (tab: 'products' | 'recipes', result: object | null | undefined): void => {
            open.mockReturnValueOnce({ afterClosed: () => of(result), close: vi.fn() });
            filters.open(tab);
        };
        apply('products', selected);
        expect(filters.active()).toEqual({ all: false, products: true, recipes: false });
        apply('products', null);
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: selected });
        expect(filters.query('products')).toMatchObject({ productFilters: { productTypes: [ProductType.Fruit] }, onlyMine: true });
        apply('recipes', quick);
        expect(filters.active().recipes).toBe(true);
        apply('recipes', undefined);
        expect(open.mock.lastCall?.[1]).toMatchObject({ data: { ...quick, perServing: true } });
        expect(filters.query('recipes')).toMatchObject({ onlyMine: false, recipeFilters: { category: quick.category } });
        apply('recipes', { ...quick, category: null, maxTotalTime: 20 });
        expect(filters.active().recipes).toBe(true);
        apply('products', { ...defaults, productTypes: [], hasImage: false });
        expect(filters.active().products).toBe(true);
        apply('products', { ...defaults, productTypes: [] });
        expect(filters.active().products).toBe(false);
        expect(filters.query('all')).toEqual({});
    });
});

describe('Creating a product while choosing ingredients', () => {
    it('preserves other ingredients on cancel and adds the newly created food for review', () => {
        const created = { ...product, id: entityId<'product'>('other') };
        const open = vi
            .fn()
            .mockReturnValueOnce({ afterClosed: () => of(null) })
            .mockReturnValueOnce({ afterClosed: () => of(created) });
        const { click, picked } = rendered({ multiple: true }, open);
        click(toggle);
        click('.extra button');
        expect(picked).not.toHaveBeenCalled();
        click('.extra button');
        click(confirm);
        expect(picked).toHaveBeenCalledExactlyOnceWith({
            type: 'Multiple',
            items: [
                { type: 'Product', product, amount: 100 },
                { type: 'Product', product: created, amount: 100 },
            ],
        });
    });
    it('closes pending child dialogs when the parent is destroyed', () => {
        const creation = new Subject<Product | null>();
        const close = vi.fn();
        const { click, ref } = rendered({}, vi.fn().mockReturnValue({ afterClosed: () => creation, close }));
        click('.extra button');
        ref.close();
        TestBed.tick();
        expect(close).toHaveBeenCalledOnce();
        expect(creation.observed).toBe(false);
    });
});

describe('Selection constraints', () => {
    it('reopens a selected row without duplicating it and restores servings for the edited recipe', () => {
        const selection = new ItemPickerSelection();
        selection.options.set({ initialTab: 'Recipe', initialRecipeId: recipe.id, initialAmount: SERVINGS, lockInitialTab: true });
        expect(selection.blocked(fruit)).toBe('ITEM_PICKER.UNAVAILABLE');
        selection.select(breakfast);
        selection.select(breakfast);
        expect(selection.expanded()).toBeNull();
        selection.select(breakfast);
        expect(selection.expanded()).toBe(breakfast.key);
        expect(selection.confirmed()).toEqual([{ type: 'Recipe', recipe, amount: SERVINGS }]);
        selection.select(breakfast, true);
        selection.options.set({ initialRecipeId: recipe.id });
        selection.select(breakfast);
        expect(selection.confirmed()[0]?.amount).toBe(1);
        selection.options.set({ lockInitialTab: true });
        expect(selection.confirmed()).toEqual([]);
    });

    it('resumes in matching units and increments pieces by one after clearing the field', () => {
        const selection = new ItemPickerSelection();
        const piece = { ...fruit, product: { ...product, baseUnit: MeasurementUnit.PCS } };
        selection.options.set({ requiredUnit: MeasurementUnit.PCS, initialAmount: SERVINGS });
        selection.select(piece);
        expect(selection.confirmed()[0]?.amount).toBe(SERVINGS);
        selection.change(piece.key, null);
        selection.step(piece, 1);
        expect(selection.confirmed()[0]?.amount).toBe(1);
        selection.step(piece, -1);
        expect(selection.confirmed()[0]?.amount).toBe(1);
    });

    it('retains unknown nutrition across rows and handles quantities cleared during entry', () => {
        const selection = new ItemPickerSelection();
        selection.options.set({ multiple: true });
        selection.select({ ...fruit, product: { ...product, unknownNutrients: ['caloriesPerBase'] } });
        selection.select(breakfast);
        expect(selection.total().calories).toBeNull();
        selection.select(fruit, true);
        expect(selection.expanded()).toBe(breakfast.key);
        expect(selection.total().calories).toBe(pickerNutrition(breakfast, 1).calories);
        const manual = { ...breakfast, recipe: { ...recipe, isNutritionAutoCalculated: false } };
        expect(pickerNutrition(manual, 1).calories).toBe(pickerNutrition(breakfast, 1).calories);
        for (const entry of [fruit, breakfast, manual]) {
            expect(pickerNutrition(entry, null).calories).toBeNull();
        }
    });
    it('uses preferred portions and only applies manual recipe totals to manual recipes', () => {
        const selection = new ItemPickerSelection();
        const preferredPortionAmount = 70;
        selection.select({ ...fruit, product: { ...product, preferredPortionAmount, lastPortionAmount: 30 } });
        expect(selection.confirmed()[0]?.amount).toBe(preferredPortionAmount);
        const manualCalories = 80;
        const auto = { ...recipe, manualCalories };
        expect(pickerNutrition({ ...breakfast, recipe: auto }, 1).calories).toBe((recipe.totalCalories ?? 0) / SERVINGS);
        expect(pickerNutrition({ ...breakfast, recipe: { ...auto, isNutritionAutoCalculated: false } }, 1).calories).toBe(
            manualCalories / SERVINGS,
        );
    });
});

describe('Ingredient picker validation', () => {
    it('rejects incompatible units, occupied slots, excluded recipes, duplicate products and extra items', () => {
        const selection = new ItemPickerSelection();
        selection.options.set({ requiredUnit: MeasurementUnit.ML });
        expect(selection.blocked(fruit)).toBe('ITEM_PICKER.WRONG_UNIT');
        selection.options.set({ blockedProductIds: [product.id], occupiedRecipe: recipe });
        expect(selection.blocked(fruit)).toBe('ITEM_PICKER.ALREADY');
        expect(selection.blocked(breakfast)).toBe('ITEM_PICKER.ALREADY');
        selection.options.set({ excludedRecipeId: recipe.id });
        selection.select(breakfast);
        expect(selection.portions()).toHaveLength(0);
        selection.options.set({ multiple: true, maxItems: 1 });
        selection.select(fruit);
        expect(selection.blocked(breakfast)).toBe('ITEM_PICKER.LIMIT');
        expect(selection.blocked(fruit)).toBeNull();
    });
    it('validates every row, including collapsed ones, and keeps missing nutrition distinct from zero', () => {
        const selection = new ItemPickerSelection();
        selection.options.set({ multiple: true, initialProductUnit: MeasurementUnit.G, initialAmount: 50, maxAmount: 300 });
        selection.select(fruit);
        selection.select(breakfast);
        const servingCalories = 150;
        expect(selection.total().calories).toBe(CALORIES / 2 + servingCalories);
        for (const value of [null, 0, -1, selection.max() + 1, Number.NaN, Number.POSITIVE_INFINITY]) {
            selection.change(fruit.key, value);
            expect(selection.confirmed()).toHaveLength(0);
        }
        selection.change(fruit.key, BASE_AMOUNT);
        selection.step(breakfast, -1);
        expect(selection.total().calories).toBe(CALORIES + servingCalories / 2);
        expect(pickerNutrition({ ...breakfast, recipe: { ...recipe, totalCalories: 0 } }, 1).calories).toBe(0);
        expect(pickerNutrition({ ...breakfast, recipe: { ...recipe, unknownNutrients: ['Calories'] } }, 1).calories).toBeNull();
    });
});
