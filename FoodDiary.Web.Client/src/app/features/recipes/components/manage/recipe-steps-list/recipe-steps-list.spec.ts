import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { RecipeIngredientsComponent } from '../recipe-ingredients/recipe-ingredients';
import type { StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeIngredientValue, createRecipeStepValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeStepCardComponent } from '../recipe-step-card/recipe-step-card';
import { type RecipeStepListItem, RecipeStepsListComponent } from './recipe-steps-list';

describe('RecipeStepsListComponent', () => {
    it('keeps saving blocked until every step finishes uploading', () => {
        const { component } = setupComponent(new Set([0]));
        const uploading = vi.fn();
        component.photosUploading.subscribe(uploading);
        component['onPhotosUploading'](0, true);
        component['onPhotosUploading'](1, true);
        component['onPhotosUploading'](0, false);
        expect(uploading).toHaveBeenLastCalledWith(true);
        component['onPhotosUploading'](1, false);
        expect(uploading).toHaveBeenLastCalledWith(false);
    });

    it('checks expanded state from readonly expanded steps input', () => {
        const { fixture } = setupComponent(new Set([0]));
        const cards = fixture.debugElement
            .queryAll(By.directive(RecipeStepCardComponent))
            .map(element => element.injector.get(RecipeStepCardComponent));
        expect(cards.map(card => card.isExpanded())).toEqual([true, false]);
        fixture.componentRef.setInput('expandedSteps', new Set([1]));
        fixture.detectChanges();
        expect(cards.map(card => card.isExpanded())).toEqual([false, true]);
    });

    it('emits step toggle instead of mutating expanded steps input', () => {
        const expandedSteps = new Set([0]);
        const { component } = setupComponent(expandedSteps);
        const toggled: number[] = [];
        component['stepExpandedToggle'].subscribe(index => {
            toggled.push(index);
        });

        component['onToggleStepExpanded'](0);

        expect(toggled).toEqual([0]);
        expect(expandedSteps.has(0)).toBe(true);
    });

    it('emits ingredient events with step and ingredient indexes', () => {
        const { component } = setupComponent(new Set([0]));
        const removed: Array<{ stepIndex: number; ingredientIndex: number }> = [];
        component['removeIngredient'].subscribe(event => {
            removed.push(event);
        });

        component['onRemoveIngredient'](1, 2);

        expect(removed).toEqual([{ stepIndex: 1, ingredientIndex: 2 }]);
    });

    it('emits ingredient selection events with requested item type', () => {
        const { component } = setupComponent(new Set([0]));
        const selected: Array<{ stepIndex: number; ingredientIndex: number; itemType: string }> = [];
        component['selectProduct'].subscribe(event => {
            selected.push(event);
        });

        component['onSelectProduct'](1, { ingredientIndex: 2, itemType: 'Recipe' });

        expect(selected).toEqual([{ stepIndex: 1, ingredientIndex: 2, itemType: 'Recipe' }]);
    });

    it('emits step drop event without mutating supplied steps', () => {
        const { component } = setupComponent(new Set([0]));
        const handler = vi.fn();
        component['stepDrop'].subscribe(handler);

        const dropEvent = {
            previousIndex: 0,
            currentIndex: 1,
        };

        component['onStepDrop'](dropEvent);

        expect(handler).toHaveBeenCalledWith({ previousIndex: 0, currentIndex: 1 });
    });
});

function setupComponent(expandedSteps: ReadonlySet<number>): {
    component: RecipeStepsListComponent;
    fixture: ComponentFixture<RecipeStepsListComponent>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeStepsListComponent],
        providers: [provideRouter([]), provideTranslateTesting()],
    });

    const fixture = TestBed.createComponent(RecipeStepsListComponent);
    fixture.componentRef.setInput('steps', [createRecipeStepListItem(), createRecipeStepListItem()]);
    fixture.componentRef.setInput('expandedSteps', expandedSteps);
    fixture.componentRef.setInput('section', 'steps');
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

describe('Recipe step keyboard movement', () => {
    it('focuses the moved step actions after rendering the new order', async () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        const host = fixture.nativeElement as HTMLElement;
        const movedCard = host.querySelectorAll('fd-recipe-step-card')[1];
        component.stepDrop.subscribe(({ previousIndex, currentIndex }) => {
            const reordered = [...component.steps()];
            const moved = requiredItem(reordered.splice(previousIndex, 1), 0);
            reordered.splice(currentIndex, 0, moved);
            fixture.componentRef.setInput(
                'steps',
                reordered.map(item => ({ ...item })),
            );
        });
        component['onMoveStep'](1, -1);
        fixture.detectChanges();
        await fixture.whenStable();
        const first = host.querySelector('fd-recipe-step-card');
        expect(first).toBe(movedCard);
        expect(document.activeElement).toBe(first?.querySelector('button[aria-haspopup="menu"]'));
        expect(component['focusRequest']()).toBeNull();
    });

    it('focuses the description of a newly added step', async () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        component.addStep.subscribe(() => {
            fixture.componentRef.setInput('steps', [...component.steps(), createRecipeStepListItem()]);
            fixture.componentRef.setInput('expandedSteps', new Set([0, 1, 2]));
        });
        component['onAddStep']();
        fixture.detectChanges();
        await fixture.whenStable();
        const steps = (fixture.nativeElement as HTMLElement).querySelectorAll('fd-recipe-step-card');
        expect(document.activeElement).toBe(requiredItem(steps, 2).querySelector('textarea'));
        expect(component['focusRequest']()).toBeNull();
    });

    it('routes the second-step menu movement through the existing reorder contract', () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        const moved = vi.fn();
        component.stepDrop.subscribe(moved);
        const second = requiredItem(fixture.debugElement.queryAll(By.directive(RecipeStepCardComponent)), 1)
            .componentInstance as RecipeStepCardComponent;
        second.moveStep.emit(-1);
        expect(moved).toHaveBeenCalledWith({ previousIndex: 1, currentIndex: 0 });
    });

    it('keeps boundary moves and uploading steps in their current order', () => {
        const { component } = setupComponent(new Set([0, 1]));
        const moved = vi.fn();
        component.stepDrop.subscribe(moved);
        component['onMoveStep'](0, -1);
        component['onMoveStep'](1, 1);
        component['onPhotosUploading'](0, true);
        component['onMoveStep'](1, -1);
        expect(moved).not.toHaveBeenCalled();
    });
});

function createRecipeStepListItem(step: StepFormValues = createRecipeStepValue()): RecipeStepListItem {
    const key = TestBed.runInInjectionContext(() => form(signal([step]))[0]);
    assert.isDefined(key);
    return {
        key,
        state: {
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
        },
    };
}

describe('RecipeStepsListComponent child event wiring', () => {
    it('relays native blur events with the actual step and ingredient indexes', () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        const second = { ...createRecipeStepValue(), ingredients: [createRecipeIngredientValue()] };
        fixture.componentRef.setInput('steps', [createRecipeStepListItem(), createRecipeStepListItem(second)]);
        fixture.detectChanges();
        const blurred = vi.fn();
        component.fieldBlur.subscribe(blurred);
        const host = fixture.nativeElement as HTMLElement;
        for (const [section, selector] of [
            ['steps', '[data-step="1"] textarea'],
            ['ingredients', '[data-group="1"] .recipe-ingredient__name input'],
            ['ingredients', '[data-group="1"] .recipe-ingredient__amount input'],
        ] as const) {
            fixture.componentRef.setInput('section', section);
            fixture.detectChanges();
            const field = host.querySelector(selector);
            if (!(field instanceof HTMLElement)) {
                throw new Error(`Missing recipe step field ${selector}`);
            }
            field.focus();
            expect(document.activeElement).toBe(field);
            field.blur();
        }

        expect(blurred.mock.calls).toEqual([
            [{ stepIndex: 1, field: 'description' }],
            [{ stepIndex: 1, field: 'foodName', ingredientIndex: 0 }],
            [{ stepIndex: 1, field: 'amount', ingredientIndex: 0 }],
        ]);
    });

    it('routes edited fields from the second step with its actual index', () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        const child: RecipeStepCardComponent = requiredItem(
            fixture.debugElement.queryAll(By.directive(RecipeStepCardComponent)),
            1,
        ).injector.get(RecipeStepCardComponent);
        const group = requiredItem(fixture.debugElement.queryAll(By.directive(RecipeIngredientsComponent)), 1).injector.get(
            RecipeIngredientsComponent,
        );
        const title = vi.fn();
        const description = vi.fn();
        const amount = vi.fn();
        const removed = vi.fn();
        component.stepTitleChange.subscribe(title);
        component.stepDescriptionChange.subscribe(description);
        component.ingredientAmountChange.subscribe(amount);
        component.removeStep.subscribe(removed);
        child.stepTitleChange.emit('Bake');
        child.stepDescriptionChange.emit('Bake until ready');
        group.ingredientAmountChange.emit({ ingredientIndex: 0, amount: 25 });
        child.removeStep.emit();
        expect(title).toHaveBeenCalledExactlyOnceWith({ stepIndex: 1, value: 'Bake' });
        expect(description).toHaveBeenCalledExactlyOnceWith({ stepIndex: 1, value: 'Bake until ready' });
        expect(amount).toHaveBeenCalledExactlyOnceWith({ stepIndex: 1, ingredientIndex: 0, amount: 25 });
        expect(removed).toHaveBeenCalledExactlyOnceWith(1);
    });

    it('ignores a drop that leaves the order unchanged', () => {
        const { component } = setupComponent(new Set([0]));
        const dropped = vi.fn();
        component.stepDrop.subscribe(dropped);
        component['onStepDrop']({ previousIndex: 0, currentIndex: 0 });
        expect(dropped).not.toHaveBeenCalled();
    });
});

describe('Recipe composition and step assignments', () => {
    it('separates the picker from text entry and removes a newly added text ingredient at its own index', () => {
        const { component, fixture } = setupComponent(new Set([0]));
        const host = fixture.nativeElement as HTMLElement;
        const rice = createRecipeIngredientValue({ textName: 'Rice' });
        const salt = createRecipeIngredientValue({ textName: 'Salt' });
        const step = { ...createRecipeStepValue(), ingredients: [rice] };
        fixture.componentRef.setInput('section', 'ingredients');
        fixture.componentRef.setInput('steps', [createRecipeStepListItem(step)]);
        fixture.detectChanges();
        const picked = vi.fn();
        const added = vi.fn();
        const removed = vi.fn();
        component.pickIngredient.subscribe(picked);
        component.addIngredient.subscribe(index => {
            added(index);
            fixture.componentRef.setInput('steps', [createRecipeStepListItem({ ...step, ingredients: [rice, salt] })]);
        });
        component.removeIngredient.subscribe(event => {
            removed(event);
            fixture.componentRef.setInput('steps', [createRecipeStepListItem(step)]);
        });
        const actions = host.querySelectorAll<HTMLButtonElement>('.add-actions button');
        const names = (): string[] =>
            [...host.querySelectorAll<HTMLInputElement>('.recipe-ingredient__name input')].map(input => input.value);
        requiredItem(actions, 0).click();
        expect(picked).toHaveBeenCalledOnce();
        expect(added).not.toHaveBeenCalled();
        requiredItem(actions, 1).click();
        fixture.detectChanges();
        expect(added).toHaveBeenCalledExactlyOnceWith(0);
        expect(names()).toEqual(['Rice', 'Salt']);
        requiredItem(host.querySelectorAll<HTMLButtonElement>('.recipe-ingredient button[aria-label="COMMON.DELETE"]'), 1).click();
        fixture.detectChanges();
        expect(removed).toHaveBeenCalledExactlyOnceWith({ stepIndex: 0, ingredientIndex: 1 });
        expect(names()).toEqual(['Rice']);
    });

    it('offers only ingredients owned by another step and uses their new indexes after a reorder', () => {
        const { component, fixture } = setupComponent(new Set([0, 1]));
        const host = fixture.nativeElement as HTMLElement;
        const first = createRecipeStepListItem({
            ...createRecipeStepValue(),
            ingredients: [createRecipeIngredientValue({ textName: 'Rice' })],
        });
        const second = createRecipeStepListItem({
            ...createRecipeStepValue(),
            ingredients: [createRecipeIngredientValue(), createRecipeIngredientValue({ textName: 'Salt' })],
        });
        fixture.componentRef.setInput('steps', [first, second]);
        fixture.detectChanges();
        const assign = vi.fn();
        component.assign.subscribe(assign);
        const riceCard = requiredItem(host.querySelectorAll('fd-recipe-step-card'), 0);
        expect(riceCard.querySelector('.step-tag')?.textContent.trim()).toBe('Rice');
        const actions = riceCard.querySelectorAll<HTMLButtonElement>('.recipe-step-card__tags button');
        expect(actions).toHaveLength(1);
        const addSalt = requiredItem(actions, 0);
        expect(addSalt.textContent).toContain('Salt');
        addSalt.click();
        expect(assign).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ stepIndex: 1, ingredientIndex: 1, target: 0 }));

        fixture.componentRef.setInput('steps', [second, first]);
        fixture.detectChanges();
        expect(requiredItem(host.querySelectorAll('fd-recipe-step-card'), 1)).toBe(riceCard);
        requiredItem(riceCard.querySelectorAll<HTMLButtonElement>('.recipe-step-card__tags button'), 0).click();
        expect(assign).toHaveBeenLastCalledWith(expect.objectContaining({ stepIndex: 0, ingredientIndex: 1, target: 1 }));
    });
});
