import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { fdUiAddLocalDays } from 'fd-ui-kit/date/fd-ui-date.utils';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { assert, describe, expect, it, type Mock, onTestFinished, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../testing/async-testing';
import { stubScrollIntoView } from '../../../../../testing/dom-testing';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { RecipeLookupService } from '../../../../shared/api/recipe-lookup.service';
import { DAILY_NUTRITION, type DailyNutrition } from '../../../../shared/lib/daily-nutrition';
import { formatDateInputValue } from '../../../../shared/lib/local-date.utils';
import type { Meal } from '../../../../shared/models/meal.data';
import { MeasurementUnit, type Product, ProductVisibility } from '../../../../shared/models/product.data';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import type { RecipeLookup } from '../../../../shared/models/recipe-lookup.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { MealService } from '../../api/meal.service';
import { QuickMealService } from '../../lib/quick/quick-meal.service';
import { QuickMealDrawerComponent } from './quick-meal-drawer';
import { QuickMealPanelComponent } from './quick-meal-panel';

const INITIAL_SERVINGS = 2;
const EDITED_SERVINGS = 3;
const GRAMS_PER_SERVING = 150;
const RECIPE_SERVINGS = 4;
const RECIPE: Recipe = {
    id: entityId<'recipe'>('prepared-soup'),
    name: 'Prepared soup',
    servings: RECIPE_SERVINGS,
    visibility: RecipeVisibility.Private,
    usageCount: 0,
    createdAt: utcInstant('2026-05-14T08:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    steps: [],
};
const PRODUCT_PORTION_ML = 125;
const EDITED_PRODUCT_ML = 175;
const PRODUCT: Product = {
    id: entityId<'product'>('oat-milk'),
    name: 'Oat milk',
    baseUnit: MeasurementUnit.ML,
    baseAmount: 100,
    defaultPortionAmount: PRODUCT_PORTION_ML,
    caloriesPerBase: 40,
    proteinsPerBase: 1,
    fatsPerBase: 2,
    carbsPerBase: 5,
    fiberPerBase: 0,
    alcoholPerBase: 0,
    usageCount: 0,
    visibility: ProductVisibility.Private,
    createdAt: new Date('2026-05-14T08:00:00Z'),
    isOwnedByCurrentUser: true,
    qualityScore: 80,
    qualityGrade: 'green',
};
const CREATED: Meal = {
    id: entityId<'meal'>('saved-quick-meal'),
    date: utcInstant('2026-05-14T08:00:00Z'),
    mealType: null,
    comment: null,
    totalCalories: 450,
    totalProteins: 10,
    totalFats: 5,
    totalCarbs: 35,
    totalFiber: 4,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    items: [],
    aiSessions: [],
};

describe('Quick meal panel', () => {
    it('keeps an older date identifiable across midnight and distinguishes missing protein from zero', async () => {
        await renderDrawerAsync();
        const draft = TestBed.inject(QuickMealService);
        draft.clear();
        draft.addProduct({ ...PRODUCT, proteinsPerBase: 0, unknownNutrients: ['proteinsPerBase'], fatsPerBase: 0 });
        const today = TestBed.inject(CurrentLocalDayService).today();
        const date = formatDateInputValue(fdUiAddLocalDays(today, -1));
        draft.updateDetails({ date });
        const panel = TestBed.createComponent(QuickMealPanelComponent);
        panel.detectChanges();
        const host = panel.nativeElement as HTMLElement;
        expect(host.querySelector('.draft-panel__count--dated')?.textContent).toContain('QUICK_MEAL.YESTERDAY');
        expect(host.querySelector('.draft-panel__macros')?.textContent).toMatch(/QUICK_MEAL.PROTEIN\s*—/);
        expect(host.querySelector('.draft-panel__macros')?.textContent).toMatch(/QUICK_MEAL.FAT\s*0/);
        draft.updateDetails({ date: '2020-05-11' });
        panel.detectChanges();
        expect(host.querySelector('.draft-panel__date')?.textContent).toContain('2020');
    });
});

describe('Quick meal product quantities in a mixed draft', () => {
    it('edits a product in its units while retaining the recipe servings in the same draft', async () => {
        const { fixture, lookupRecipe, createMeal } = await renderDrawerAsync();
        TestBed.inject(QuickMealService).addProduct(PRODUCT);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const productEdit = requiredElement(
            host.querySelector<HTMLButtonElement>(`button[aria-label="Edit ${PRODUCT.name}"]`),
            'the product edit button',
        );
        const productRow = requiredElement(productEdit.closest('.quick-meal__item'), 'the product draft row');
        expect(productRow.querySelector('.quick-meal__name')?.textContent).toBe(PRODUCT.name);
        expect(productRow.querySelector('img')?.getAttribute('src')).toBe('assets/images/stubs/receipt.png');
        expect(productRow.querySelector('.quick-meal__meta')?.textContent).toContain(`${PRODUCT_PORTION_ML} GENERAL.UNITS.ML`);

        productEdit.focus();
        productEdit.click();
        const dialog = await visibleEditorAsync(fixture);
        expect(amountInput(dialog).valueAsNumber).toBe(PRODUCT_PORTION_ML);
        setAmount(dialog, EDITED_PRODUCT_ML);
        editorAction(dialog, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.textContent).toContain(`${EDITED_PRODUCT_ML} GENERAL.UNITS.ML`);
            expect(document.activeElement, 'Quick Meal Edit regains focus after saving the product').toBe(
                host.querySelector(`button[aria-label="Edit ${PRODUCT.name}"]`),
            );
        });

        draftSaveButton(host).click();
        expect(lookupRecipe).not.toHaveBeenCalled();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                items: [
                    { recipeId: RECIPE.id, productId: null, amount: INITIAL_SERVINGS },
                    {
                        productId: PRODUCT.id,
                        recipeId: null,
                        expectedProductRevision: 0,
                        expectedProductUnit: PRODUCT.baseUnit,
                        amount: EDITED_PRODUCT_ML,
                    },
                ],
            }),
            expect.any(String),
        );
    });
});

describe('Quick meal portion shortcut', () => {
    it('edits the product portion in its original unit without modifying the recipe', async () => {
        const { fixture, lookupRecipe, createMeal } = await renderDrawerAsync();
        const initialAmount = EDITED_PRODUCT_ML;
        const nextAmount = PRODUCT_PORTION_ML;
        TestBed.inject(QuickMealService).addProduct(PRODUCT, initialAmount);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const portion = requiredElement(
            host.querySelector<HTMLButtonElement>('.quick-meal__item:last-child .quick-meal__portion button'),
            'the product portion',
        );
        portion.click();
        TestBed.tick();
        const http = TestBed.inject(HttpTestingController);
        const lookup = await vi.waitFor(() =>
            http.expectOne(request => request.method === 'GET' && request.url.endsWith(`/api/v1/products/${PRODUCT.id}`)),
        );
        lookup.flush(PRODUCT);
        await fixture.whenStable();
        fixture.detectChanges();
        const editor = requiredElement(document.querySelector<HTMLElement>('fd-product-detail'), 'the portion editor');
        expect(editor.textContent).toContain(PRODUCT.name);
        expect(draftSaveButton(host).disabled).toBe(true);
        const input = requiredElement(editor.querySelector<HTMLInputElement>('input'), 'the current product amount');
        const submit = requiredElement(editor.querySelector<HTMLButtonElement>('button[type="submit"]'), 'Save amount');
        expect(submit.textContent).toContain('PRODUCT_PORTION.SAVE');
        expect(submit.disabled).toBe(true);
        expect(input.value).toBe(String(initialAmount));
        input.value = String(nextAmount);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        TestBed.tick();
        expect(submit.disabled).toBe(false);
        submit.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(draftSaveButton(host).disabled).toBe(false);
            expect(host.textContent).toContain(`${nextAmount} GENERAL.UNITS.ML`);
        });
        expect(lookupRecipe).not.toHaveBeenCalled();
        http.verify();
        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                items: [
                    expect.objectContaining({ recipeId: RECIPE.id, amount: INITIAL_SERVINGS }),
                    expect.objectContaining({ productId: PRODUCT.id, amount: nextAmount, expectedProductUnit: PRODUCT.baseUnit }),
                ],
            }),
            expect.any(String),
        );
    });
});

describe('Quick meal discard and recovery', () => {
    it('keeps the draft on cancel and restores both items and details from the collapsed undo after confirmation', async () => {
        const { fixture, createMeal } = await renderDrawerAsync();
        const panel = TestBed.createComponent(QuickMealPanelComponent);
        const panelHost = panel.nativeElement as HTMLElement;
        const host = fixture.nativeElement as HTMLElement;
        const draft = TestBed.inject(QuickMealService);
        draft.updateDetails({ comment: 'Lunch after work', mealType: 'LUNCH' });
        const before = { items: draft.items(), details: draft.details() };
        const clear = requiredElement(host.querySelector<HTMLButtonElement>('button[aria-label="QUICK_MEAL.CLEAR"]'), 'the discard button');
        const confirm = (): HTMLElement =>
            requiredElement(document.querySelector<HTMLElement>('fd-ui-confirm-dialog'), 'the discard confirmation');
        clear.click();
        TestBed.tick();
        expect(confirm().textContent).toContain('QUICK_MEAL.CONFIRM_CLEAR_BODY');
        editorAction(confirm(), 'COMMON.CANCEL').click();
        await vi.waitFor(() => {
            expect(document.querySelector('fd-ui-confirm-dialog')).toBeNull();
        });
        expect(draft.items()).toEqual(before.items);
        expect(draft.details()).toEqual(before.details);
        clear.click();
        TestBed.tick();
        editorAction(confirm(), 'QUICK_MEAL.DISCARD').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            panel.detectChanges();
            expect(host.querySelector('fd-ui-dialog')).toBeNull();
            expect(panelHost.textContent).toContain('QUICK_MEAL.CLEARED');
        });
        expect(draft.hasItems()).toBe(false);
        requiredElement(panelHost.querySelector<HTMLButtonElement>('button[aria-label="QUICK_MEAL.UNDO"]'), 'the undo button').click();
        panel.detectChanges();
        expect(panelHost.querySelector('button[aria-haspopup="dialog"]')).not.toBeNull();
        expect(draft.items()).toEqual(before.items);
        expect(draft.details()).toEqual(before.details);
        expect(createMeal).not.toHaveBeenCalled();
    });
});

describe('Quick meal focus while recipe details load', () => {
    it('keeps the focus restored by the editor after moving it while the recipe details load', async () => {
        const lookup = new Subject<RecipeLookup>();
        const { fixture, lookupRecipe, createMeal } = await renderDrawerAsync();
        lookupRecipe.mockReturnValue(lookup);
        const host = fixture.nativeElement as HTMLElement;
        const originalAmount = requiredElement(host.querySelector('.quick-meal__meta'), 'the recipe amount').textContent;
        const edit = editButton(host);
        const collapse = requiredElement(
            host.querySelector<HTMLButtonElement>('button[aria-label="QUICK_MEAL.COLLAPSE"]'),
            'the Quick Meal collapse button',
        );

        edit.focus();
        edit.click();
        fixture.detectChanges();
        expect(lookupRecipe).toHaveBeenCalledExactlyOnceWith(RECIPE.id);
        expect(edit.disabled).toBe(true);
        expect(document.querySelector('fd-meal-manual-item-dialog')).toBeNull();
        expect(collapse.disabled).toBe(false);
        collapse.focus();
        expect(document.activeElement).toBe(collapse);

        lookup.next({
            id: RECIPE.id,
            servings: RECIPE_SERVINGS,
            steps: [{ ingredients: [{ amount: GRAMS_PER_SERVING * RECIPE_SERVINGS, productBaseUnit: 'G' }] }],
        });
        lookup.complete();
        const dialog = await visibleEditorAsync(fixture);
        const cancel = editorAction(dialog, 'PRODUCT_MANAGE.CANCEL_BUTTON');
        cancel.focus();
        expect(document.activeElement).toBe(cancel);
        cancel.click();

        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(document.querySelector('fd-meal-manual-item-dialog')).toBeNull();
            expect(edit.disabled).toBe(false);
            expect(document.activeElement).toBe(collapse);
        });
        expect(host.querySelector('.quick-meal__meta')?.textContent).toBe(originalAmount);
        expect(createMeal).not.toHaveBeenCalled();
    });
});

describe('Quick meal retry after a lost response', () => {
    it('retains the exact merged servings and operation key when confirming the same grams', async () => {
        const { fixture, createMeal } = await renderDrawerAsync();
        const draft = TestBed.inject(QuickMealService);
        const gramsPerServing = 300;
        const firstGrams = 150;
        const extraGrams = 125;
        const recipe = { ...RECIPE, cookedWeightGrams: gramsPerServing * RECIPE.servings };
        draft.clear();
        draft.addRecipe(recipe, firstGrams / gramsPerServing);
        draft.addRecipe(recipe, extraGrams / gramsPerServing);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        createMeal.mockReturnValueOnce(throwError(() => new Error('Response lost')));
        draftSaveButton(host).click();
        const firstAttempt = requiredItem(createMeal.mock.calls, 0);
        expect(firstAttempt[1]).toMatch(/\S/);
        editButton(host).click();
        const editor = await visibleEditorAsync(fixture);
        expect(editor.textContent).toContain('MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_TITLE');
        expect(amountInput(editor).valueAsNumber).toBe(firstGrams + extraGrams);
        editorAction(editor, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(draftSaveButton(host).disabled).toBe(false);
        });
        draftSaveButton(host).click();
        expect(createMeal.mock.calls).toEqual([firstAttempt, firstAttempt]);
        expect(draft.hasItems()).toBe(false);
    });
});

describe('Quick meal quantity editing with the real dialog', () => {
    it('waits for recipe mass, edits in grams and only stores servings when saving the meal', async () => {
        const lookup = new Subject<RecipeLookup>();
        const { fixture, lookupRecipe, createMeal } = await renderDrawerAsync();
        lookupRecipe.mockReturnValue(lookup);
        const host = fixture.nativeElement as HTMLElement;

        editButton(host).click();
        fixture.detectChanges();
        expect(lookupRecipe).toHaveBeenCalledWith(RECIPE.id);
        expect(editButton(host).disabled).toBe(true);
        expect(draftSaveButton(host).disabled).toBe(true);
        expect(document.querySelector('fd-meal-manual-item-dialog')).toBeNull();
        expect(createMeal).not.toHaveBeenCalled();

        lookup.next({
            id: RECIPE.id,
            servings: RECIPE_SERVINGS,
            steps: [{ ingredients: [{ amount: GRAMS_PER_SERVING * RECIPE_SERVINGS, productBaseUnit: 'G' }] }],
        });
        const dialog = await visibleEditorAsync(fixture);
        expect(amountInput(dialog).valueAsNumber).toBe(INITIAL_SERVINGS * GRAMS_PER_SERVING);
        setAmount(dialog, EDITED_SERVINGS * GRAMS_PER_SERVING);
        editorAction(dialog, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(host.querySelector('.quick-meal__meta')?.textContent).toContain(`${EDITED_SERVINGS} servings`);
        });
        expect(createMeal).not.toHaveBeenCalled();

        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ items: [{ recipeId: RECIPE.id, productId: null, amount: EDITED_SERVINGS }] }),
            expect.any(String),
        );
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-dialog')).toBeNull();
    });

    it('retains the draft after dismissing an edit and a failed save, then retries the same request', async () => {
        const { fixture, lookupRecipe, createMeal, showError } = await renderDrawerAsync();
        lookupRecipe.mockReturnValue(throwError(() => new Error('Recipe details unavailable')));
        createMeal.mockReturnValueOnce(throwError(() => new Error('Temporary save failure')));
        const host = fixture.nativeElement as HTMLElement;
        editButton(host).click();
        const dialog = await visibleEditorAsync(fixture);
        expect(amountInput(dialog).valueAsNumber).toBe(INITIAL_SERVINGS);
        setAmount(dialog, EDITED_SERVINGS);
        editorAction(dialog, 'PRODUCT_MANAGE.CANCEL_BUTTON').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(draftSaveButton(host).disabled).toBe(false);
        });

        draftSaveButton(host).click();
        fixture.detectChanges();
        expect(showError).toHaveBeenCalledWith('QUICK_MEAL.SAVE_ERROR');
        expect(host.querySelector('.quick-meal__meta')?.textContent).toContain(`${INITIAL_SERVINGS} servings`);
        expect(createMeal).toHaveBeenCalledTimes(1);
        const originalCall = requiredItem(createMeal.mock.calls, 0);
        expect(originalCall[0].items).toEqual([{ recipeId: RECIPE.id, productId: null, amount: INITIAL_SERVINGS }]);

        draftSaveButton(host).click();
        fixture.detectChanges();
        expect(createMeal).toHaveBeenCalledTimes(2);
        expect(createMeal.mock.calls[1]).toEqual(originalCall);
        expect(host.querySelector('fd-ui-dialog')).toBeNull();
    });
});

describe('Quick meal serving mass after a temporary lookup failure', () => {
    it('reopens a recipe in recovered grams and still saves its original servings', async () => {
        const { fixture, lookupRecipe, createMeal } = await renderDrawerAsync();
        const host = fixture.nativeElement as HTMLElement;
        lookupRecipe.mockReturnValueOnce(throwError(() => new Error('Temporary recipe lookup failure'))).mockReturnValueOnce(
            of({
                id: RECIPE.id,
                servings: RECIPE_SERVINGS,
                steps: [{ ingredients: [{ amount: GRAMS_PER_SERVING * RECIPE_SERVINGS, productBaseUnit: 'G' }] }],
            }),
        );

        editButton(host).focus();
        editButton(host).click();
        const fallback = await visibleEditorAsync(fixture);
        expect(amountInput(fallback).getAttribute('aria-label')).toBe('MEAL_MANAGE.AMOUNT_LABEL_RECIPE_SERVINGS');
        expect(amountInput(fallback).valueAsNumber).toBe(INITIAL_SERVINGS);
        editorAction(fallback, 'PRODUCT_MANAGE.CANCEL_BUTTON').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(editButton(host).disabled).toBe(false);
            expect(document.activeElement).toBe(editButton(host));
        });

        editButton(host).click();
        const recovered = await visibleEditorAsync(fixture);
        expect(lookupRecipe.mock.calls).toEqual([[RECIPE.id], [RECIPE.id]]);
        expect(amountInput(recovered).valueAsNumber).toBe(INITIAL_SERVINGS * GRAMS_PER_SERVING);
        editorAction(recovered, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(draftSaveButton(host).disabled).toBe(false);
        });

        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ items: [{ recipeId: RECIPE.id, productId: null, amount: INITIAL_SERVINGS }] }),
            expect.any(String),
        );
    });
});

describe('Quick meal with recipes that have no computable serving mass', () => {
    const editedServings = 2.5;
    const recipes = [
        { kind: 'an instruction-only step', ingredients: [] },
        {
            kind: 'a mix of weight and volume',
            ingredients: [
                { amount: GRAMS_PER_SERVING, productBaseUnit: 'G' },
                { amount: GRAMS_PER_SERVING, productBaseUnit: 'ML' },
            ],
        },
    ];

    it.each(recipes)('corrects and saves decimal servings for a recipe with $kind', async ({ ingredients }) => {
        const { fixture, lookupRecipe, createMeal, showError } = await renderDrawerAsync();
        const host = fixture.nativeElement as HTMLElement;
        lookupRecipe.mockReturnValueOnce(of({ id: RECIPE.id, servings: RECIPE_SERVINGS, steps: [{ ingredients }] }));

        editButton(host).click();
        const dialog = await visibleEditorAsync(fixture);
        const amount = amountInput(dialog);
        expect(amount.getAttribute('aria-label')).toBe('MEAL_MANAGE.AMOUNT_LABEL_RECIPE_SERVINGS');
        expect(amount.valueAsNumber).toBe(INITIAL_SERVINGS);

        const confirm = editorAction(dialog, 'MEAL_MANAGE.MANUAL_ITEM_DIALOG_EDIT_SAVE');
        setAmount(dialog, 0);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(confirm.disabled).toBe(true);
        });
        confirm.click();
        expect(dialog.isConnected).toBe(true);
        expect(createMeal).not.toHaveBeenCalled();

        setAmount(dialog, editedServings);
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(confirm.disabled).toBe(false);
        });
        confirm.click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(editButton(host).disabled).toBe(false);
            expect(host.querySelector('.quick-meal__meta')?.textContent).toContain('2.5 servings');
        });

        editButton(host).click();
        const reopened = await visibleEditorAsync(fixture);
        expect(amountInput(reopened).getAttribute('aria-label')).toBe('MEAL_MANAGE.AMOUNT_LABEL_RECIPE_SERVINGS');
        expect(amountInput(reopened).valueAsNumber).toBe(editedServings);
        expect(lookupRecipe).toHaveBeenCalledExactlyOnceWith(RECIPE.id);
        editorAction(reopened, 'PRODUCT_MANAGE.CANCEL_BUTTON').click();
        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(draftSaveButton(host).disabled).toBe(false);
        });

        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ items: [{ recipeId: RECIPE.id, productId: null, amount: editedServings }] }),
            expect.any(String),
        );
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-dialog')).toBeNull();
        expect(showError).not.toHaveBeenCalled();
    });
});

describe('Quick meal draft actions during a pending save', () => {
    it.each([
        { action: 'clear', selector: 'button[aria-label="QUICK_MEAL.CLEAR"]', accepted: true },
        { action: 'remove', selector: '.quick-meal__item-action--danger button', accepted: false },
    ])('keeps the pending request and submitted draft when the user tries to $action it', async scenario => {
        const { fixture, createMeal, showError } = await renderDrawerAsync();
        const pending = new Subject<Meal>();
        createMeal.mockReturnValueOnce(pending);
        const host = fixture.nativeElement as HTMLElement;
        const action = requiredElement(host.querySelector<HTMLButtonElement>(scenario.selector), `the draft ${scenario.action} button`);

        draftSaveButton(host).click();
        fixture.detectChanges();
        expect(pending.observed).toBe(true);
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ items: [{ recipeId: RECIPE.id, productId: null, amount: INITIAL_SERVINGS }] }),
            expect.any(String),
        );
        action.click();
        fixture.detectChanges();
        expect(pending.observed).toBe(true);
        expect(host.querySelector('.quick-meal__name')?.textContent).toBe(RECIPE.name);
        expect(action.disabled).toBe(true);
        expect(action.title).toBe('QUICK_MEAL.SAVING');

        if (scenario.accepted) {
            pending.next(CREATED);
            pending.complete();
            fixture.detectChanges();
            expect(host.querySelector('fd-ui-dialog')).toBeNull();
            expect(showError).not.toHaveBeenCalled();
        } else {
            pending.error(new Error('Meal save failed'));
            fixture.detectChanges();
            expect(showError).toHaveBeenCalledExactlyOnceWith('QUICK_MEAL.SAVE_ERROR');
            expect(host.querySelector('.quick-meal__name')?.textContent).toBe(RECIPE.name);
            expect(action.disabled).toBe(false);
            action.click();
            fixture.detectChanges();
            expect(host.querySelector('fd-ui-dialog')).toBeNull();
        }
        expect(createMeal).toHaveBeenCalledOnce();
    });
});

describe('Quick meal detail fields during a pending save', () => {
    it('keeps the submitted comment read-only until the successful write removes the draft', async () => {
        const { fixture, createMeal } = await renderDrawerAsync();
        const pending = new Subject<Meal>();
        createMeal.mockReturnValueOnce(pending);
        const host = fixture.nativeElement as HTMLElement;
        const submittedComment = 'Lunch with a friend';
        openMealDetails(host);
        const comment = quickMealComment(host);
        comment.focus();
        expect(document.activeElement).toBe(comment);
        setQuickMealComment(comment, submittedComment);

        draftSaveButton(host).click();
        TestBed.tick();
        expect(pending.observed).toBe(true);
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ comment: submittedComment }), expect.any(String));

        comment.blur();
        comment.focus();
        if (document.activeElement === comment) {
            setQuickMealComment(comment, 'Correction made while saving');
        }
        const commentWhenSaved = TestBed.inject(QuickMealService).details().comment;

        pending.next(CREATED);
        pending.complete();
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-dialog')).toBeNull();
        expect(commentWhenSaved).toBe(submittedComment);
    });

    it('locks the editable controls during the write and restores them after failure', async () => {
        const { fixture, createMeal, showError } = await renderDrawerAsync();
        const pending = new Subject<Meal>();
        createMeal.mockReturnValueOnce(pending);
        const host = fixture.nativeElement as HTMLElement;
        const originalComment = 'Dinner after work';
        const revisedComment = 'Dinner at home';
        openMealDetails(host);
        const controls = quickMealDetailControls(host);
        const details = requiredElement(host.querySelector('fieldset.quick-meal__details'), 'the meal details fieldset');
        const comment = quickMealComment(host);
        expect(controls.every(control => !control.matches(':disabled'))).toBe(true);
        setQuickMealComment(comment, originalComment);

        draftSaveButton(host).click();
        TestBed.tick();
        expect(controls.filter(control => !control.matches(':disabled'))).toHaveLength(0);
        expect(details.getAttribute('aria-busy')).toBe('true');

        pending.error(new Error('Could not save the draft'));
        TestBed.tick();
        expect(showError).toHaveBeenCalledExactlyOnceWith('QUICK_MEAL.SAVE_ERROR');
        expect(controls.every(control => !control.matches(':disabled'))).toBe(true);
        expect(comment.value).toBe(originalComment);
        expect(details.getAttribute('aria-busy')).toBe('false');

        setQuickMealComment(comment, revisedComment);
        draftSaveButton(host).click();
        TestBed.tick();
        expect(createMeal).toHaveBeenCalledTimes(2);
        expect(createMeal).toHaveBeenLastCalledWith(expect.objectContaining({ comment: revisedComment }), expect.any(String));
        expect(host.querySelector('fd-ui-dialog')).toBeNull();
    });
});

function quickMealComment(drawer: HTMLElement): HTMLTextAreaElement {
    return requiredElement(drawer.querySelector<HTMLTextAreaElement>('fd-meal-details-fields textarea'), 'the meal comment');
}

function quickMealDetailControls(drawer: HTMLElement): Array<HTMLButtonElement | HTMLInputElement | HTMLTextAreaElement> {
    return [
        requiredElement(drawer.querySelector<HTMLButtonElement>('fd-ui-select button[aria-haspopup="listbox"]'), 'the meal type picker'),
        requiredElement(drawer.querySelector<HTMLButtonElement>('fd-ui-date-input button[aria-haspopup="dialog"]'), 'the meal date picker'),
        quickMealTimeControl(drawer),
        quickMealComment(drawer),
        requiredElement(drawer.querySelector<HTMLButtonElement>('button[aria-label^="HUNGER_BEFORE_SCALE.LEVEL_2.TITLE."]'), 'hunger'),
        requiredElement(drawer.querySelector<HTMLButtonElement>('button[aria-label^="SATIETY_AFTER_SCALE.LEVEL_4.TITLE."]'), 'satiety'),
    ];
}

function setQuickMealComment(input: HTMLTextAreaElement, comment: string): void {
    input.value = comment;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    TestBed.tick();
}

describe('Quick meal inline hunger and satiety', () => {
    it('clears a hunger choice without dropping the independent satiety answer when saving', async () => {
        const satiety = 4;
        const { fixture, createMeal } = await renderDrawerAsync();
        const host = fixture.nativeElement as HTMLElement;
        openMealDetails(host);
        const fields = requiredElement(host.querySelector('fd-meal-satiety-fields'), 'the inline meal details controls');
        const hungerOption = requiredElement(
            fields.querySelector<HTMLButtonElement>('button[role="radio"][aria-label^="HUNGER_BEFORE_SCALE.LEVEL_2.TITLE."]'),
            'the hunger option',
        );
        const satietyOption = requiredElement(
            fields.querySelector<HTMLButtonElement>('button[role="radio"][aria-label^="SATIETY_AFTER_SCALE.LEVEL_4.TITLE."]'),
            'the satiety option',
        );
        hungerOption.click();
        satietyOption.click();
        fixture.detectChanges();
        expect(hungerOption.getAttribute('aria-checked')).toBe('true');
        expect(satietyOption.getAttribute('aria-checked')).toBe('true');

        editorAction(host, 'MEAL_DETAILS.CLEAR_HUNGER').click();
        fixture.detectChanges();
        expect(hungerOption.getAttribute('aria-checked')).toBe('false');
        expect(satietyOption.getAttribute('aria-checked')).toBe('true');

        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ preMealSatietyLevel: null, postMealSatietyLevel: satiety }),
            expect.any(String),
        );
    });
});

describe('Meal type after changing the quick draft clock', () => {
    it.each([
        { choice: null, expected: 'BREAKFAST' },
        { choice: 'LUNCH', expected: 'BREAKFAST' },
        { choice: 'DINNER', expected: 'DINNER' },
    ])('saves $expected at the new time with meal type choice $choice', async ({ choice, expected }) => {
        const localDate = '2026-05-14';
        const localTime = '08:30';
        setDrawerCalendarMonth(localDate);
        stubScrollIntoView();
        const { fixture, createMeal } = await renderDrawerAsync();
        const host = fixture.nativeElement as HTMLElement;
        const type = requiredElement(
            host.querySelector<HTMLButtonElement>('fd-ui-select button[aria-haspopup="listbox"]'),
            'the meal type',
        );
        expect(type.textContent).toContain('MEAL_TYPES.LUNCH');
        if (choice !== null) {
            selectDraftMealType(type, choice);
        }
        openMealDetails(host);
        selectQuickMealDate(host, localDate);
        selectQuickMealTime(host, localTime);
        expect(quickMealTimeControl(host).value).toBe(localTime);

        const visibleType = type.textContent.trim();
        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledOnce();
        const submitted = createMeal.mock.lastCall?.[0];
        expect({ visibleType, submittedDate: submitted?.date, submittedType: submitted?.mealType }).toEqual({
            visibleType: `MEAL_TYPES.${expected}`,
            submittedDate: new Date(`${localDate}T${localTime}`),
            submittedType: expected,
        });
    });
});

function selectDraftMealType(trigger: HTMLButtonElement, type: string): void {
    trigger.click();
    TestBed.tick();
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="listbox"] button'));
    const option = requiredElement(
        options.find(button => button.textContent.trim() === `MEAL_TYPES.${type}`) ?? null,
        `the ${type} option`,
    );
    option.click();
    TestBed.tick();
}

describe('Quick meal local date and time', () => {
    it('submits the selected local date and time near midnight', async () => {
        const localDate = '2026-05-14';
        const localTime = '23:45';
        setDrawerCalendarMonth(localDate);
        const { fixture, createMeal, showError } = await renderDrawerAsync();
        const host = fixture.nativeElement as HTMLElement;
        openMealDetails(host);
        selectQuickMealDate(host, localDate);
        selectQuickMealTime(host, localTime);
        expect(quickMealTimeControl(host).value).toBe(localTime);

        draftSaveButton(host).click();
        expect(createMeal).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ date: new Date(`${localDate}T${localTime}`) }),
            expect.any(String),
        );
        expect(showError).not.toHaveBeenCalled();
    });

    const missingTimes: Partial<Record<string, { date: string; missing: string; corrected: string; expected: string }>> = {
        'America/Los_Angeles': { date: '2026-03-08', missing: '02:30', corrected: '03:30', expected: '2026-03-08T10:30:00.000Z' },
        'America/St_Johns': { date: '2026-03-08', missing: '02:30', corrected: '03:30', expected: '2026-03-08T06:00:00.000Z' },
        'Asia/Tbilisi': { date: '2005-03-27', missing: '02:30', corrected: '03:30', expected: '2005-03-26T23:30:00.000Z' },
        'Europe/Berlin': { date: '2026-03-29', missing: '02:30', corrected: '03:30', expected: '2026-03-29T01:30:00.000Z' },
        'Australia/Lord_Howe': { date: '2026-10-04', missing: '02:15', corrected: '02:45', expected: '2026-10-03T15:45:00.000Z' },
    };
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    const gap = missingTimes[zone];
    if (gap !== undefined) {
        it(`keeps the draft when ${gap.missing} does not exist in ${zone} and saves the corrected time`, async () => {
            setDrawerCalendarMonth(gap.date);
            const { fixture, createMeal, showError } = await renderDrawerAsync();
            const host = fixture.nativeElement as HTMLElement;
            openMealDetails(host);
            selectQuickMealDate(host, gap.date);
            selectQuickMealTime(host, gap.missing);

            draftSaveButton(host).click();
            TestBed.tick();
            expect(createMeal).not.toHaveBeenCalled();
            expect(showError).toHaveBeenCalledExactlyOnceWith('MEAL_MANAGE.NONEXISTENT_TIME');
            expect(host.querySelector('.quick-meal__name')?.textContent).toBe(RECIPE.name);
            expect(quickMealTimeControl(host).value).toBe(gap.missing);

            selectQuickMealTime(host, gap.corrected);
            draftSaveButton(host).click();
            TestBed.tick();
            expect(createMeal).toHaveBeenCalledExactlyOnceWith(
                expect.objectContaining({ date: new Date(gap.expected) }),
                expect.any(String),
            );
            expect(host.querySelector('fd-ui-dialog')).toBeNull();
        });
    }
});

function setDrawerCalendarMonth(date: string): void {
    const [year, month] = date.split('-');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${year}-${month}-01T12:00:00`));
    onTestFinished(() => {
        vi.useRealTimers();
    });
}

function openMealDetails(drawer: HTMLElement): void {
    requiredElement(drawer.querySelector<HTMLButtonElement>('button[aria-label="MEAL_DETAILS.ADD"]'), 'the meal details action').click();
    TestBed.tick();
}

function selectQuickMealDate(drawer: HTMLElement, date: string): void {
    requiredElement(drawer.querySelector<HTMLButtonElement>('fd-ui-date-input button[aria-haspopup="dialog"]'), 'the date picker').click();
    TestBed.tick();
    requiredElement(document.querySelector<HTMLButtonElement>(`button[data-date="${date}"]`), `calendar date ${date}`).click();
    TestBed.tick();
}

function selectQuickMealTime(drawer: HTMLElement, time: string): void {
    const [hour, minute] = time.split(':');
    assert.isDefined(hour);
    assert.isDefined(minute);
    quickMealTimeControl(drawer).click();
    TestBed.tick();
    timeOption('HOURS', hour).click();
    TestBed.tick();
    timeOption('MINUTES', minute).click();
    TestBed.tick();
}

function quickMealTimeControl(drawer: HTMLElement): HTMLInputElement {
    return requiredElement(drawer.querySelector<HTMLInputElement>('fd-ui-time-input input[role="combobox"]'), 'the time picker');
}

function timeOption(part: 'HOURS' | 'MINUTES', value: string): HTMLButtonElement {
    const choice = Array.from(document.querySelectorAll<HTMLButtonElement>(`[aria-label="MEAL_DETAILS.${part}"] button`)).find(
        option => option.textContent.trim() === value,
    );
    return requiredElement(choice ?? null, `time option ${value}`);
}

async function renderDrawerAsync(): Promise<{
    fixture: ComponentFixture<QuickMealDrawerComponent>;
    lookupRecipe: Mock<RecipeLookupService['getById']>;
    createMeal: Mock<MealService['create']>;
    showError: Mock<FdUiToastService['error']>;
}> {
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    const lookupRecipe = vi.fn<RecipeLookupService['getById']>();
    const createMeal = vi.fn<MealService['create']>().mockReturnValue(of(CREATED));
    const showError = vi.fn<FdUiToastService['error']>();
    TestBed.configureTestingModule({
        imports: [QuickMealDrawerComponent],
        providers: [
            provideRouter([]),
            provideLocationMocks(),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: DAILY_NUTRITION, useValue: vi.fn<DailyNutrition>().mockReturnValue(of(null)) },
            { provide: AuthService, useValue: { isPremium: signal(false), isAuthenticated: signal(false) } },
            { provide: MealService, useValue: { create: createMeal } },
            { provide: RecipeLookupService, useValue: { getById: lookupRecipe } },
            { provide: FdUiToastService, useValue: { success: vi.fn(), error: showError } },
        ],
    });
    const dialogs = TestBed.inject(FdUiDialogService);
    onTestFinished(() => {
        dialogs.closeAll();
        vi.unstubAllGlobals();
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { QUICK_MEAL: { EDIT_ITEM_NAMED: 'Edit {{name}}', SERVINGS_OTHER: 'servings' } });
    await firstValueFrom(translate.use('en'));
    TestBed.inject(QuickMealService).addRecipe(RECIPE, INITIAL_SERVINGS);
    const fixture = TestBed.createComponent(QuickMealDrawerComponent);
    fixture.detectChanges();
    return { fixture, lookupRecipe, createMeal, showError };
}

function editButton(host: HTMLElement): HTMLButtonElement {
    return requiredElement(host.querySelector<HTMLButtonElement>(`button[aria-label="Edit ${RECIPE.name}"]`), 'the recipe edit button');
}

function draftSaveButton(host: HTMLElement): HTMLButtonElement {
    return requiredElement(host.querySelector<HTMLButtonElement>('button[aria-label="QUICK_MEAL.SAVE_ARIA"]'), 'the draft save button');
}

async function visibleEditorAsync(fixture: ComponentFixture<QuickMealDrawerComponent>): Promise<HTMLElement> {
    await waitForAsyncTasksAsync();
    await fixture.whenStable();
    fixture.detectChanges();
    return requiredElement(document.querySelector<HTMLElement>('fd-meal-manual-item-dialog'), 'the quick meal editor');
}

function amountInput(editor: HTMLElement): HTMLInputElement {
    return requiredElement(editor.querySelector<HTMLInputElement>('input[type="number"]'), 'the recipe amount input');
}

function setAmount(editor: HTMLElement, amount: number): void {
    const input = amountInput(editor);
    input.value = String(amount);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    TestBed.tick();
}

function editorAction(editor: HTMLElement, label: string): HTMLButtonElement {
    const button = Array.from(editor.querySelectorAll<HTMLButtonElement>('button')).find(
        action => action.querySelector('.fd-ui-button__label')?.textContent.trim() === label,
    );
    if (button === undefined) {
        throw new Error(`Expected ${label} in the quick meal editor`);
    }
    return button;
}

function requiredElement<ElementType extends Element>(element: ElementType | null, label: string): ElementType {
    if (element === null) {
        throw new Error(`Expected ${label} in the quick meal flow`);
    }
    return element;
}
