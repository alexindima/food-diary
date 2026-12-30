import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { describe, expect, it, vi } from 'vitest';

import { stubScrollIntoView } from '../../../../../../testing/dom-testing';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import type { StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeIngredientValue, createRecipeStepValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import type { RecipeStepCardState } from '../recipe-step-card/recipe-step-card';
import { RecipeIngredientsComponent } from './recipe-ingredients';

describe('Recipe ingredients', () => {
    it('builds ingredient row metadata from ingredient form state', () => {
        const { component } = setupComponent(
            createRecipeStepValue({
                title: null,
                imageUrl: null,
                description: '',
                ingredients: [
                    {
                        food: {
                            id: entityId<'product'>('product-1'),
                            name: 'Rice',
                            baseUnit: MeasurementUnit.G,
                            baseAmount: 100,
                            defaultPortionAmount: 100,
                            productType: ProductType.Grain,
                            caloriesPerBase: 100,
                            proteinsPerBase: 2,
                            fatsPerBase: 1,
                            carbsPerBase: 20,
                            fiberPerBase: 1,
                            alcoholPerBase: 0,
                            usageCount: 0,
                            visibility: ProductVisibility.Private,
                            createdAt: new Date('2026-01-01T00:00:00Z'),
                            isOwnedByCurrentUser: true,
                            qualityScore: 50,
                            qualityGrade: 'yellow',
                        },
                        productId: 'product-1',
                        foodName: 'Rice',
                        amount: 100,
                        nestedRecipe: null,
                        nestedRecipeId: null,
                        nestedRecipeName: null,
                    },
                ],
            }),
        );

        expect(component['ingredientRows']()[0]).toEqual(
            expect.objectContaining({
                prefixIcon: 'restaurant',
                amountLabel: 'RECIPE_MANAGE.INGREDIENT_AMOUNT',
                itemType: 'Product',
                amountUnit: 'PRODUCT_AMOUNT_UNITS_SHORT.G',
                selected: true,
            }),
        );
    });
});

describe('Recipe ingredient selection', () => {
    it('switches a product placeholder to a text ingredient through its rendered select', () => {
        stubScrollIntoView();
        const { component, fixture } = setupComponent();
        const host = fixture.nativeElement as HTMLElement;
        const selected = vi.fn();
        component.selectProduct.subscribe(event => {
            selected(event);
            if (event.itemType === 'Text') {
                const ingredient = createRecipeIngredientValue({ textName: 'Sea salt', amountText: 'to taste' });
                fixture.componentRef.setInput('step', createStepCardState({ ...createRecipeStepValue(), ingredients: [ingredient] }));
            }
        });
        const picker = (): HTMLButtonElement =>
            requiredItem(host.querySelectorAll<HTMLButtonElement>('button[aria-label="RECIPE_MANAGE.INGREDIENT_TYPE"]'), 0);
        expect(picker().textContent.trim()).toBe('MEAL_MANAGE.ITEM_TYPE_OPTIONS.Product');
        picker().click();
        fixture.detectChanges();
        const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
            button => button.textContent.trim() === 'RECIPE_MANAGE.TEXT_INGREDIENT',
        );
        if (option === undefined) {
            throw new Error('Expected the rendered text ingredient option');
        }
        option.click();
        fixture.detectChanges();

        expect(selected).toHaveBeenCalledExactlyOnceWith({ ingredientIndex: 0, itemType: 'Text' });
        expect(picker().textContent.trim()).toBe('RECIPE_MANAGE.TEXT_INGREDIENT');
        expect(host.querySelector<HTMLInputElement>('.recipe-ingredient__name input')?.value).toBe('Sea salt');
        expect(host.querySelector<HTMLInputElement>('.recipe-ingredient__amount input')?.value).toBe('to taste');
    });

    it('restores only the second row when the requested ingredient kind has not been committed', () => {
        stubScrollIntoView();
        const ingredients = [createRecipeIngredientValue({ textName: 'Black pepper' }), createRecipeIngredientValue()];
        const { component, fixture } = setupComponent(createRecipeStepValue({ title: null, imageUrl: null, description: '', ingredients }));
        const host = fixture.nativeElement as HTMLElement;
        const selected = vi.fn();
        component.selectProduct.subscribe(selected);
        const controls = [...host.querySelectorAll<HTMLButtonElement>('button[aria-label="RECIPE_MANAGE.INGREDIENT_TYPE"]')];
        const first = controls.at(0);
        const second = controls.at(1);
        if (first === undefined || second === undefined) {
            throw new Error('Expected two rendered ingredient kind controls');
        }

        for (let attempt = 0; attempt < 2; attempt++) {
            second.click();
            fixture.detectChanges();
            const recipe = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
                option => option.textContent.trim() === 'MEAL_MANAGE.ITEM_TYPE_OPTIONS.Recipe',
            );
            if (recipe === undefined) {
                throw new Error('Expected the rendered recipe ingredient option');
            }
            recipe.click();
            fixture.detectChanges();

            expect(first.textContent.trim()).toBe('RECIPE_MANAGE.TEXT_INGREDIENT');
            expect(second.textContent.trim()).toBe('MEAL_MANAGE.ITEM_TYPE_OPTIONS.Product');
        }
        expect(selected.mock.calls).toEqual([[{ ingredientIndex: 1, itemType: 'Recipe' }], [{ ingredientIndex: 1, itemType: 'Recipe' }]]);
    });

    it('emits ingredient selection with requested item type', () => {
        const { component, fixture } = setupComponent();
        const select = fixture.debugElement.query(By.directive(FdUiSelectComponent)).componentInstance as FdUiSelectComponent<string>;
        const selections: Array<{ ingredientIndex: number; itemType: string }> = [];
        component['selectProduct'].subscribe(event => {
            selections.push(event);
        });

        select.value.set('Recipe');
        component['onProductSelectClick'](0, 'Product');

        expect(selections).toEqual([
            { ingredientIndex: 0, itemType: 'Recipe' },
            { ingredientIndex: 0, itemType: 'Product' },
        ]);
    });
});

function setupComponent(
    step = createRecipeStepValue({ title: null, imageUrl: null, description: '', ingredients: [createRecipeIngredientValue()] }),
): {
    component: RecipeIngredientsComponent;
    fixture: ComponentFixture<RecipeIngredientsComponent>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeIngredientsComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(RecipeIngredientsComponent);
    fixture.componentRef.setInput('step', createStepCardState(step));
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

function createStepCardState(step: StepFormValues): RecipeStepCardState {
    return {
        title: { value: step.title, error: null },
        imageUrl: { value: step.imageUrl, error: null },
        images: step.images,
        description: { value: step.description, error: null },
        ingredients: step.ingredients.map(ingredient => ({
            textName: ingredient.textName,
            amountText: ingredient.amountText,
            amount: { value: ingredient.amount, error: null },
            food: ingredient.food,
            foodName: { value: ingredient.foodName, error: null },
            nestedRecipeId: ingredient.nestedRecipeId,
        })),
    };
}

const FRACTIONAL_AMOUNT = 12.5;
const MISSING_INGREDIENT_INDEX = 10;
describe('Ingredient editing', () => {
    it.each([
        ['', null],
        ['  ', null],
        ['12.5', FRACTIONAL_AMOUNT],
        ['bad', null],
        ['Infinity', null],
        ['0', 0],
    ])('normalizes ingredient amount %s', (value, expected) => {
        const { component } = setupComponent();
        const changed = vi.fn();
        component.ingredientAmountChange.subscribe(changed);
        component['onIngredientAmountInput'](0, value);
        expect(changed).toHaveBeenCalledExactlyOnceWith({ ingredientIndex: 0, amount: expected });
    });

    it('ignores input for an ingredient that no longer exists', () => {
        const { component } = setupComponent();
        const changed = vi.fn();
        component.ingredientAmountChange.subscribe(changed);
        component['onIngredientAmountInput'](-1, '10');
        component['onIngredientAmountInput'](MISSING_INGREDIENT_INDEX, '10');
        expect(changed).not.toHaveBeenCalled();
    });

    it('renders editable text ingredients and emits free-form amounts', () => {
        const { component, fixture } = setupComponent({
            ...createRecipeStepValue(),
            ingredients: [createRecipeIngredientValue({ textName: 'Salt', amountText: 'to taste' })],
        });
        const changed = vi.fn();
        component.ingredientTextChange.subscribe(changed);
        expect(requiredItem(component['ingredientRows'](), 0).itemType).toBe('Text');
        expect((fixture.nativeElement as HTMLElement).querySelector('input[type="number"]')).toBeNull();
        component['onIngredientTextInput'](0, 'amountText', 'a pinch');
        expect(changed).toHaveBeenCalledWith({ ingredientIndex: 0, field: 'amountText', value: 'a pinch' });
    });
    it('shows servings for a nested recipe and no unit before selection', () => {
        const { component, fixture } = setupComponent();
        expect(requiredItem(component['ingredientRows'](), 0).amountUnit).toBeUndefined();
        const state = component.step();
        fixture.componentRef.setInput('step', { ...state, ingredients: [{ ...state.ingredients[0], nestedRecipeId: 'nested-1' }] });
        fixture.detectChanges();
        expect(requiredItem(component['ingredientRows'](), 0).amountUnit).toBe('RECIPE_MANAGE.STEP_SERVINGS_UNIT');
        expect(requiredItem(component['ingredientRows'](), 0).selected).toBe(true);
    });
});
