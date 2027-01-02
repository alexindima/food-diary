import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { DAILY_NUTRITION } from '../../../../../shared/lib/daily-nutrition';
import { type Recipe, RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { recipeIngredientFromStored } from '../../../../../shared/models/recipe-ingredient';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import { QuickMealService } from '../../../../meals/contracts/quick-meal';
import { ShoppingListAddFacade } from '../../../../shopping-lists/contracts/shopping-list-add';
import { RecipeService } from '../../../api/recipe.service';
import { RecipePortionComponent } from '../recipe-portion/recipe-portion';
import { RecipeDetailComponent } from './recipe-detail';

const PREP_TIME_MINUTES = 10;
const COOK_TIME_MINUTES = 20;
const SERVINGS_COUNT = 4;
const TOTAL_TIME_MINUTES = 30;
const INGREDIENT_COUNT = 4;
const EXPECTED_TAB_COUNT = 3;
const EXPECTED_MACRO_BLOCK_COUNT = 5;
const TOTAL_CALORIES = 800;
const TOTAL_PROTEINS = 40;
const TOTAL_FATS = 30;
const TOTAL_CARBS = 80;
const TOTAL_FIBER = 8;
const BASE_AMOUNT = 100;
const FLOUR_CALORIES_PER_BASE = 364;
const FLOUR_PROTEINS_PER_BASE = 10;
const FLOUR_CARBS_PER_BASE = 76;
const FLOUR_FIBER_PER_BASE = 2.7;
const SUGAR_AMOUNT = 50;
const SUGAR_CALORIES_PER_BASE = 387;

const mockRecipe: Recipe = {
    id: entityId<'recipe'>('1'),
    name: 'Test Recipe',
    servingRevision: 'r1',
    comment: null,
    isOwnedByCurrentUser: true,
    prepTime: PREP_TIME_MINUTES,
    cookTime: COOK_TIME_MINUTES,
    servings: SERVINGS_COUNT,
    totalCalories: TOTAL_CALORIES,
    totalProteins: TOTAL_PROTEINS,
    totalFats: TOTAL_FATS,
    totalCarbs: TOTAL_CARBS,
    totalFiber: TOTAL_FIBER,
    totalAlcohol: 0,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2024-01-01'),
    isNutritionAutoCalculated: true,
    steps: [
        {
            id: 's1',
            stepNumber: 1,
            instruction: 'Mix ingredients',
            ingredients: [
                recipeIngredientFromStored({
                    id: 'i1',
                    amount: BASE_AMOUNT,
                    productId: 'p1',
                    productName: 'Flour',
                    productBaseUnit: 'G',
                    productBaseAmount: BASE_AMOUNT,
                    productCaloriesPerBase: FLOUR_CALORIES_PER_BASE,
                    productProteinsPerBase: FLOUR_PROTEINS_PER_BASE,
                    productFatsPerBase: 1,
                    productCarbsPerBase: FLOUR_CARBS_PER_BASE,
                    productFiberPerBase: FLOUR_FIBER_PER_BASE,
                    productAlcoholPerBase: 0,
                }),
                recipeIngredientFromStored({
                    id: 'i2',
                    amount: SUGAR_AMOUNT,
                    productId: 'p2',
                    productName: 'Sugar',
                    productBaseUnit: 'G',
                    productBaseAmount: BASE_AMOUNT,
                    productCaloriesPerBase: SUGAR_CALORIES_PER_BASE,
                    productProteinsPerBase: 0,
                    productFatsPerBase: 0,
                    productCarbsPerBase: BASE_AMOUNT,
                    productFiberPerBase: 0,
                    productAlcoholPerBase: 0,
                }),
            ],
        },
        {
            id: 's2',
            stepNumber: 2,
            instruction: 'Season',
            ingredients: [
                recipeIngredientFromStored({ id: 'i3', amount: 0, textName: 'Salt', amountText: 'to taste' }),
                recipeIngredientFromStored({ id: 'i4', amount: BASE_AMOUNT, productId: 'missing-product' }),
            ],
        },
    ],
};

let component: RecipeDetailComponent;
let fixture: ComponentFixture<RecipeDetailComponent>;

const mockDialogRef = {
    close: vi.fn(),
};

const mockConfirmDialogRef = {
    afterClosed: vi.fn().mockReturnValue(of(true)),
};

const mockFdDialogService = {
    open: vi.fn().mockReturnValue(mockConfirmDialogRef),
};

const mockRecipeService = {
    getById: vi.fn().mockReturnValue(of(mockRecipe)),
    duplicate: vi.fn().mockReturnValue(of({ ...mockRecipe, id: entityId<'recipe'>('2'), name: 'Test Recipe (Copy)' })),
};

const mobile = signal(false);
const shoppingTarget = signal<{ name: string } | null>(null);
const mockShopping = {
    setScope: vi.fn(),
    addAllAsync: vi.fn().mockResolvedValue(undefined),
    addedAmount: vi.fn((index: number) => (shoppingTarget() === null ? undefined : [BASE_AMOUNT, SUGAR_AMOUNT, 0].at(index))),
    target: shoppingTarget,
    busy: signal(false),
    message: signal<string | null>(null),
};

beforeEach(async () => {
    vi.clearAllMocks();
    shoppingTarget.set(null);
    mobile.set(false);

    await TestBed.configureTestingModule({
        imports: [RecipeDetailComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: DAILY_NUTRITION, useValue: vi.fn() },
            { provide: ViewportService, useValue: { isMobile: mobile } },
            { provide: FD_UI_DIALOG_DATA, useValue: mockRecipe },
            { provide: FdUiDialogRef, useValue: mockDialogRef },
            { provide: FdUiDialogService, useValue: mockFdDialogService },
            { provide: RecipeService, useValue: mockRecipeService },
        ],
    })
        .overrideComponent(RecipeDetailComponent, {
            add: { providers: [{ provide: ShoppingListAddFacade, useValue: mockShopping }] },
        })
        .compileComponents();

    fixture = TestBed.createComponent(RecipeDetailComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
});

it.each([
    ['openPlan', 'PlanChanged'],
    ['openWeight', 'WeightChanged'],
] as const)('returns %s changes to the recipe list', async (action, change) => {
    mockFdDialogService.open.mockReturnValueOnce({ afterClosed: () => of(action === 'openWeight' ? true : { id: 'plan-1', day: 3 }) });
    await component[action](mockRecipe.id);
    expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: mockRecipe.id, action: change }));
});

describe('RecipeDetailComponent summary state', () => {
    it('should extract nutrition from recipe', () => {
        expect(component['viewModel']().calories).toBe(TOTAL_CALORIES / SERVINGS_COUNT);
        expect(component['viewModel']().proteins).toBe(TOTAL_PROTEINS / SERVINGS_COUNT);
        expect(component['viewModel']().fats).toBe(TOTAL_FATS / SERVINGS_COUNT);
        expect(component['viewModel']().carbs).toBe(TOTAL_CARBS / SERVINGS_COUNT);
        expect(component['viewModel']().fiber).toBe(TOTAL_FIBER / SERVINGS_COUNT);
        expect(component['viewModel']().alcohol).toBe(0);
    });

    it('should calculate total time', () => {
        expect(component['viewModel']().totalTime).toBe(TOTAL_TIME_MINUTES);
    });

    it('should count ingredients across steps', () => {
        expect(component['viewModel']().ingredientCount).toBe(INGREDIENT_COUNT);
    });

    it('should have summary and cooking tabs', () => {
        expect(component['tabs']()).toHaveLength(EXPECTED_TAB_COUNT);
        expect(requiredItem(component['tabs'](), 1).value).toBe('summary');
        expect(requiredItem(component['tabs'](), 2).value).toBe('cook');
    });

    it('switches modes with clicks and arrows, preserving checked cooking steps', () => {
        const host = fixture.nativeElement as HTMLElement;
        const [, summary, cook] = host.querySelectorAll<HTMLButtonElement>('[role="radio"]');
        if (summary === undefined || cook === undefined) {
            throw new Error('Missing recipe mode switch');
        }
        const step = host.querySelector<HTMLInputElement>('fd-recipe-cooking-checklist input');
        if (step === null) {
            throw new Error('Missing cooking step');
        }
        cook.click();
        fixture.detectChanges();
        expect(cook.getAttribute('aria-checked')).toBe('true');
        expect(step.closest('section')?.hidden).toBe(false);
        step.click();
        fixture.detectChanges();
        cook.focus();
        cook.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
        fixture.detectChanges();
        expect(document.activeElement).toBe(summary);
        expect(summary.getAttribute('aria-checked')).toBe('true');
        expect(step.closest('section')?.hidden).toBe(true);
        cook.click();
        fixture.detectChanges();
        expect(step.checked).toBe(true);
    });

    it('scales ingredients for cooking and shopping only, excludes pantry items and keeps authored quantities', () => {
        const host = fixture.nativeElement as HTMLElement;
        const less = host.querySelector<HTMLButtonElement>('[aria-label="PUBLIC_RECIPES.FEWER"]');
        const pantry = host.querySelector<HTMLInputElement>('fd-recipe-detail-ingredient-preview input');
        const shopping = host.querySelector<HTMLButtonElement>('[aria-label="RECIPE_DETAIL.ADD_TO_SHOPPING_LIST"]');
        if (less === null || pantry === null || shopping === null) {
            throw new Error('Missing cooking controls');
        }
        less.click();
        fixture.detectChanges();
        pantry.click();
        fixture.detectChanges();
        const scaled = (SUGAR_AMOUNT * (SERVINGS_COUNT - 1)) / SERVINGS_COUNT;
        expect(requiredItem(component['viewModel']().ingredientPreview, 1).amount).toBe(scaled);
        expect(component['viewModel']().calories).toBe(TOTAL_CALORIES / SERVINGS_COUNT);
        expect(mockRecipe.servings).toBe(SERVINGS_COUNT);
        shopping.click();
        expect(mockShopping.addAllAsync).toHaveBeenCalledExactlyOnceWith([
            { index: 1, requiredAmount: scaled, item: { name: 'Sugar', productId: 'p2', amount: scaled, unit: 'G', isChecked: false } },
            { index: 2, item: { name: 'Salt', note: 'to taste', isChecked: false } },
        ]);
    });
});

describe('RecipeDetailComponent cooking and shopping progress', () => {
    it('shares explicit progress between checklist and guided mode and remembers the current step', () => {
        const host = fixture.nativeElement as HTMLElement;
        const click = (selector: string): void => {
            const control = host.querySelector<HTMLElement>(`fd-recipe-cooking-checklist ${selector}`);
            if (control === null) {
                throw new Error(`Missing cooking control ${selector}`);
            }
            control.click();
            fixture.detectChanges();
        };
        const mode = '> fd-ui-button button';
        const progress = (): string | undefined => host.querySelector<HTMLElement>('.fd-ui-progress-fill')?.style.width;
        const ready = (): boolean => host.querySelector('.ready:not([hidden])') !== null;
        component['activeTab'].set('cook');
        fixture.detectChanges();
        click(mode);
        click('.recipe-cook-mode__actions fd-ui-button:last-child button');
        expect(progress()).toBe('0%');
        expect(ready()).toBe(false);
        click('fd-recipe-cook-mode input');
        expect(progress()).toBe('50%');
        click(mode);
        expect(host.querySelector<HTMLInputElement>('li:last-child input')?.checked).toBe(true);
        click('li:first-child input');
        expect(progress()).toBe('100%');
        expect(ready()).toBe(true);
        click(mode);
        expect(host.querySelector('.recipe-cook-mode__instruction')?.textContent).toContain('Season');
        expect(host.querySelector<HTMLInputElement>('fd-recipe-cook-mode input')?.checked).toBe(true);
        click('fd-recipe-cook-mode input');
        expect(progress()).toBe('50%');
        expect(ready()).toBe(false);
    });

    it('offers an explicit shopping top-up after increasing servings and keeps previous quantities when reducing', () => {
        const host = fixture.nativeElement as HTMLElement;
        const action = host.querySelector<HTMLButtonElement>('button[aria-label="RECIPE_DETAIL.ADD_TO_SHOPPING_LIST"]');
        shoppingTarget.set({ name: 'Groceries' });
        component['servings'].set(SERVINGS_COUNT - 1);
        fixture.detectChanges();
        expect(action?.disabled).toBe(true);
        expect(host.textContent).toContain('RECIPE_DETAIL.SHOPPING_DECREASE');
        component['servings'].set(SERVINGS_COUNT + 1);
        fixture.detectChanges();
        expect(action?.disabled).toBe(false);
        expect(action?.getAttribute('aria-label')).toBe('RECIPE_DETAIL.ADD_MISSING');
        expect(host.textContent).toContain('RECIPE_DETAIL.SHOPPING_INCREASE');
        expect(mockShopping.addAllAsync).not.toHaveBeenCalled();
        action?.click();
        expect(mockShopping.addAllAsync).toHaveBeenCalledOnce();
    });
});

describe('RecipeDetailComponent portion confirmation', () => {
    it('requires a second confirmation after the server changes the recipe yield', async () => {
        const fresh = { ...mockRecipe, servingRevision: 'r2', cookedWeightGrams: 800 };
        mockRecipeService.getById.mockReturnValueOnce(of(fresh)).mockReturnValueOnce(of(fresh));
        const portion = component['portion'];
        const apply = vi.spyOn(portion.draft, 'apply').mockReturnValue(true);
        const chosen = 1.5;
        portion.choose(chosen);
        await component['onAddToMealAsync']();
        expect(apply).not.toHaveBeenCalled();
        expect(mockDialogRef.close).not.toHaveBeenCalled();
        expect(portion.changed()).toBe(true);
        expect(portion.amount()).toBe(chosen);
        expect(portion.grams()).toBe(fresh.cookedWeightGrams / SERVINGS_COUNT);
        await component['onAddToMealAsync']();
        expect(apply).toHaveBeenCalledExactlyOnceWith(fresh);
    });

    it('preserves the weighed amount when a recipe update changes grams per serving', async () => {
        const portion = component['portion'];
        const measured = { ...mockRecipe, cookedWeightGrams: 800 };
        const updated = { ...measured, cookedWeightGrams: 400, servingRevision: 'new-yield' };
        const grams = 100;
        const oldAmount = 0.5;
        portion.recipe.set(measured);
        portion.switchUnit('grams');
        portion.choose(oldAmount);
        expect(portion.input()).toBe(grams);
        mockRecipeService.getById.mockReturnValueOnce(of(updated));
        await component['onAddToMealAsync']();
        expect(portion.changed()).toBe(true);
        expect(portion.unit()).toBe('grams');
        expect(portion.input()).toBe(grams);
        expect(portion.amount()).toBe(1);
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('checks the active recipe before accepting a portion', async () => {
        const draft = component['portion'].draft;
        vi.spyOn(draft, 'apply').mockReturnValue(true);
        await component['onAddToMealAsync']();
        expect(draft.apply).toHaveBeenCalledExactlyOnceWith(mockRecipe);

        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'AddToMeal' }));
    });
});

describe('RecipeDetailComponent actions', () => {
    it('adds products and imported text ingredients from all steps to a shopping list', () => {
        const host = fixture.nativeElement as HTMLElement;
        const add = [...host.querySelectorAll('button')].find(button => button.textContent.includes('RECIPE_DETAIL.ADD_TO_SHOPPING_LIST'));
        expect(add, 'Personal recipe should have an add-to-shopping-list button').toBeDefined();
        add?.click();

        expect(mockShopping.setScope).toHaveBeenCalledWith(`${mockRecipe.id}:r1`, mockRecipe.name);
        expect(mockShopping.addAllAsync).toHaveBeenCalledExactlyOnceWith([
            {
                index: 0,
                requiredAmount: BASE_AMOUNT,
                item: { name: 'Flour', productId: 'p1', amount: BASE_AMOUNT, unit: 'G', isChecked: false },
            },
            {
                index: 1,
                requiredAmount: SUGAR_AMOUNT,
                item: { name: 'Sugar', productId: 'p2', amount: SUGAR_AMOUNT, unit: 'G', isChecked: false },
            },
            { index: 2, item: { name: 'Salt', note: 'to taste', isChecked: false } },
        ]);
        expect(mockDialogRef.close).not.toHaveBeenCalled();

        shoppingTarget.set({ name: 'Groceries' });
        fixture.detectChanges();
        expect(add?.disabled).toBe(true);
        expect(host.querySelector('.ingredients [role="status"]')?.textContent).toContain('RECIPE_DETAIL.ADDED_TO_SHOPPING_LIST');
    });

    it('should emit edit action', () => {
        component['onEdit']();

        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Edit' }));
    });

    it('should emit delete action after confirmation', () => {
        component['onDelete']();

        expect(mockFdDialogService.open).toHaveBeenCalled();
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Delete' }));
    });

    it('should not emit delete when delete is disabled', () => {
        Object.defineProperty(component, 'canModify', { value: signal(false) });

        component['onDelete']();

        expect(mockFdDialogService.open).not.toHaveBeenCalled();
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('should not emit edit when edit is disabled', () => {
        Object.defineProperty(component, 'canModify', { value: signal(false) });

        component['onEdit']();

        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });

    it('opens a draft from the current recipe without persisting a copy', () => {
        component['onDuplicate']();
        expect(mockRecipeService.duplicate).not.toHaveBeenCalled();
        expect(mockDialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: '1', action: 'Duplicate' }));
    });

    it('should detect canModify based on ownership and usage', () => {
        expect(component['canModify']()).toBe(true);
    });

    it('should build macro blocks', () => {
        expect(component['viewModel']().macroBlocks).toHaveLength(EXPECTED_MACRO_BLOCK_COUNT);
    });
});

describe('Portion controls in the recipe dialog', () => {
    it('switches from mobile cooking to the portion tab before attempting to add anything', async () => {
        mobile.set(true);
        component['activeTab'].set('cook');
        expect(requiredItem(component['tabs'](), 2)).toMatchObject({ value: 'cook', icon: undefined });
        await component['onAddToMealAsync']();
        expect(component['inPortion']()).toBe(true);
        expect(mockRecipeService.getById).not.toHaveBeenCalled();
    });
    it('disables confirmation on empty input and steps in grams from a blank field', async () => {
        const portion = component['portion'];
        const measured = { ...mockRecipe, cookedWeightGrams: 800 };
        portion.recipe.set(measured);
        portion.input.set(null);
        portion.switchUnit('grams');
        fixture.detectChanges();
        const picker = fixture.debugElement.query(By.directive(RecipePortionComponent)).injector.get(RecipePortionComponent);
        expect(picker['decreaseDisabled']()).toBe(true);
        expect(picker['choices']()[0]?.label).toBe(BASE_AMOUNT);
        expect(portion.selectedLabel()).toBe('—');
        expect(portion.error()).toBe('RECIPE_PORTION.INVALID');
        await component['onAddToMealAsync']();
        await portion.applyAsync();
        expect(mockRecipeService.getById).not.toHaveBeenCalled();
        portion.stepBy(1);
        const step = 10;
        expect(portion.input()).toBe(step);
        portion.stepBy(1);
        expect(picker['decreaseDisabled']()).toBe(false);
        expect(portion.input()).toBe(step * 2);
        portion.recipe.set({ ...measured, servings: 0 });
        expect(portion.grams()).toBeNull();
        expect(portion.amount()).toBe(step * 2);
        const half = 0.5;
        expect(picker['choices']()[0]?.label).toBe(half);
        expect(portion.draft.valid()).toBe(false);
    });
    it('reports a conflict if the open recipe no longer matches the captured draft', () => {
        const portion = component['portion'];
        portion.recipe.set({ ...mockRecipe, id: entityId<'recipe'>('other') });
        fixture.detectChanges();
        expect(portion.error()).toBe('RECIPE_PORTION.CONFLICT');
        expect(component['disabled']()).toBe(true);
    });
});

describe('Validating a recipe snapshot on submit', () => {
    it('does not submit a selection modified while fetching the current recipe', async () => {
        const portion = component['portion'];
        const pending = new Subject<Recipe>();
        const apply = vi.spyOn(portion.draft, 'apply');
        mockRecipeService.getById.mockReturnValueOnce(pending);
        const saving = portion.applyAsync();
        portion.choose(2);
        pending.next(mockRecipe);
        await saving;
        expect(apply).not.toHaveBeenCalled();
        expect(portion.checking()).toBe(false);
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });
    it('cancels a pending lookup when its dialog is destroyed', async () => {
        const pending = new Subject<Recipe>();
        mockRecipeService.getById.mockReturnValueOnce(pending);
        const portion = component['portion'];
        const apply = vi.spyOn(portion.draft, 'apply');
        const saving = portion.applyAsync();
        fixture.destroy();
        await saving;
        expect(apply).not.toHaveBeenCalled();
        expect(pending.observed).toBe(false);
        expect(portion.checking()).toBe(false);
    });
    it('reports invalid server snapshots and draft conflicts without closing the dialog', async () => {
        const portion = component['portion'];
        const apply = vi.spyOn(portion.draft, 'apply').mockReturnValue(false);
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        mockRecipeService.getById.mockReturnValueOnce(of({ ...mockRecipe, servingRevision: '' }));
        await portion.applyAsync();
        expect(error).toHaveBeenCalledWith('ERRORS.LOAD_FAILED_MESSAGE');
        expect(apply).not.toHaveBeenCalled();
        await portion.applyAsync();
        expect(error).toHaveBeenLastCalledWith('RECIPE_PORTION.CONFLICT');
        expect(mockDialogRef.close).not.toHaveBeenCalled();
    });
});

it('keeps the reviewed servings and requires replacement when a saved draft recipe loses its cooked weight', async () => {
    const draft = TestBed.inject(QuickMealService);
    const measured = { ...mockRecipe, cookedWeightGrams: 800 };
    expect(draft.addRecipe(measured)).toBe(true);
    draft.updateDetails({ date: '2026-01-12', time: '12:00' });
    const second = TestBed.createComponent(RecipeDetailComponent);
    const portion = second.componentInstance['portion'];
    vi.spyOn(portion.draft, 'mealType').mockReturnValue(undefined);
    portion.recipe.set(measured);
    portion.switchUnit('grams');
    const chosen = 1.5;
    portion.choose(chosen);
    second.detectChanges();
    const control = second.debugElement.query(By.directive(RecipePortionComponent)).injector.get(RecipePortionComponent);
    expect(control['meal']()).toBe('');
    expect(control['date']()).toBe('2026-01-12');
    expect(portion.mode()).toBe('add');
    mockRecipeService.getById.mockReturnValueOnce(of({ ...mockRecipe, servingRevision: 'recalculated' }));
    await portion.applyAsync();
    expect(portion.unit()).toBe('servings');
    expect(portion.input()).toBe(chosen);
    expect(portion.mode()).toBe('replace');
    expect(draft.items()[0]?.amount).toBe(1);
    expect(mockDialogRef.close).not.toHaveBeenCalled();
    draft.clear();
});

it('opens a restored draft at its original amount and labels the replacement with the current meal type', () => {
    const draft = TestBed.inject(QuickMealService);
    expect(draft.addRecipe({ ...mockRecipe, servingRevision: 'archived' }, 2)).toBe(true);
    draft.updateDetails({ mealType: 'DINNER' });
    const restored = TestBed.createComponent(RecipeDetailComponent);
    restored.detectChanges();
    const portion = restored.componentInstance['portion'];
    expect(portion.draft.stale()).toBe(true);
    expect(portion.amount()).toBe(2);
    expect(portion.mode()).toBe('replace');
    expect(restored.componentInstance['actionLabel']()).toBe('RECIPE_PORTION.REPLACE_WITH');
    expect((restored.nativeElement as HTMLElement).querySelector('.existing')?.textContent).toContain('MEAL_TYPES.DINNER');
    draft.clear();
});
