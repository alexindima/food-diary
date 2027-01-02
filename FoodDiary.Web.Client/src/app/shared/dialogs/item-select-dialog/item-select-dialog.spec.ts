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
    it('accepts text only if enabled, trimmed and no chosen foods would be lost', () => {
        const { host, click, picked } = rendered({ allowText: true, multiple: true });
        const text = '.extra fd-ui-button:last-child';
        const input = '.item-picker__search input';
        const tooLong = 257;
        changeSearch(host, input, 'a'.repeat(tooLong));
        expect(requiredPickerElement(host, text, HTMLElement).hidden).toBe(true);
        changeSearch(host, input, '   ');
        expect(requiredPickerElement(host, text, HTMLElement).hidden).toBe(true);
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
