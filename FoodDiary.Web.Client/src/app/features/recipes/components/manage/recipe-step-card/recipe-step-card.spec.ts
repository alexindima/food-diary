import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { type Observable, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import type { StepFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeIngredientValue, createRecipeStepValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeStepCardComponent, type RecipeStepCardState } from './recipe-step-card';

describe('RecipeStepCardComponent', () => {
    it('derives first-step state from step index', () => {
        const { component, fixture } = setupComponent();

        expect(component['isFirst']()).toBe(true);

        fixture.componentRef.setInput('stepIndex', 1);
        fixture.detectChanges();

        expect(component['isFirst']()).toBe(false);
    });

    it('trims title when title editing is committed', () => {
        const { component } = setupComponent(
            createRecipeStepValue({ title: '  Cook rice  ', imageUrl: null, description: '', ingredients: [] }),
        );
        const titleChanges: Array<string | null> = [];
        component['stepTitleChange'].subscribe(value => {
            titleChanges.push(value);
        });

        component['toggleStepTitleEdit']();
        component['toggleStepTitleEdit']();

        expect(titleChanges).toContain('Cook rice');
    });
});

function setupComponent(
    step = createRecipeStepValue({ title: null, imageUrl: null, description: '', ingredients: [createRecipeIngredientValue()] }),
): {
    component: RecipeStepCardComponent;
    fixture: ComponentFixture<RecipeStepCardComponent>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeStepCardComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: ImageUploadFacade, useValue: { getOwnerPreview: (): Observable<string> => of('data:image/webp;base64,UklGRg==') } },
        ],
    });

    const fixture = TestBed.createComponent(RecipeStepCardComponent);
    fixture.componentRef.setInput('step', createStepCardState(step));
    fixture.componentRef.setInput('stepIndex', 0);
    fixture.componentRef.setInput('isExpanded', true);
    fixture.componentRef.setInput('dragDisabled', false);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

describe('Recipe step menu accessibility', () => {
    it('names the step title editor', () => {
        const { component, fixture } = setupComponent();
        component['toggleStepTitleEdit']();
        fixture.detectChanges();
        const input = (fixture.nativeElement as HTMLElement).querySelector('.recipe-step-card__title-input input');
        expect(input?.getAttribute('aria-label')).toBe('RECIPE_MANAGE.EDIT_STEP_TITLE');
    });

    it('only moves steps with an available destination while uploads are idle', () => {
        const { component, fixture } = setupComponent();
        const moved = vi.fn();
        component.moveStep.subscribe(moved);
        component['onMoveStep'](-1);
        component['onMoveStep'](1);
        expect(moved).not.toHaveBeenCalled();
        fixture.componentRef.setInput('canMoveDown', true);
        component['onMoveStep'](1);
        expect(moved).toHaveBeenCalledWith(1);
        fixture.componentRef.setInput('busy', true);
        component['onMoveStep'](1);
        expect(moved).toHaveBeenCalledOnce();
    });
});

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

describe('RecipeStepCardComponent editing boundaries', () => {
    it('commits a blank title on blur and exits editing', () => {
        const { component } = setupComponent(createRecipeStepValue({ title: '  ', imageUrl: null, description: '', ingredients: [] }));
        const changed = vi.fn();
        component.stepTitleChange.subscribe(changed);
        component['toggleStepTitleEdit']();
        component['onStepTitleBlur']();
        expect(changed).toHaveBeenCalledExactlyOnceWith(null);
        expect(component['isStepTitleEditing']()).toBe(false);
    });

    it('protects a sole step and lets the user remove the first step when another follows it', () => {
        const { component, fixture } = setupComponent();
        const toggle = vi.fn();
        const remove = vi.fn();
        component.toggleExpanded.subscribe(toggle);
        component.removeStep.subscribe(remove);
        const buttons: HTMLButtonElement[] = [
            ...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.recipe-step-card__header-actions button'),
        ];
        requiredItem(buttons, 0).click();
        requiredItem(buttons, 1).click();
        fixture.detectChanges();
        const removeButton = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(button =>
            button.textContent.includes('RECIPE_MANAGE.REMOVE_STEP'),
        );
        if (removeButton === undefined) {
            throw new Error('Expected the step removal action');
        }
        expect(removeButton.disabled).toBe(true);
        removeButton.click();
        expect(toggle).toHaveBeenCalledTimes(1);
        expect(remove).not.toHaveBeenCalled();
        fixture.componentRef.setInput('canMoveDown', true);
        fixture.detectChanges();
        expect(removeButton.disabled).toBe(false);
        removeButton.click();
        expect(remove).toHaveBeenCalledTimes(1);
    });
});

describe('RecipeStepCardComponent gallery', () => {
    it('emits all photos in the selected cover order and preserves upload state', () => {
        const photos = [imageSelection('/first.jpg', 'first'), imageSelection('/second.jpg', 'second')];
        const { component } = setupComponent({ ...createRecipeStepValue(), images: photos });
        const changed = vi.fn();
        const uploading = vi.fn();
        component.stepPhotosChange.subscribe(changed);
        component.photosUploading.subscribe(uploading);
        component['onCoverChange'](requiredItem(photos, 1));
        expect(changed).toHaveBeenCalledWith([photos[1], photos[0]]);
        component['onPhotosChange']([]);
        expect(changed).toHaveBeenLastCalledWith([]);
        component['onUploadingChange'](true);
        expect(uploading).toHaveBeenCalledWith(true);
        expect(component['uploading']()).toBe(true);
    });
});

describe('Recipe step presentation', () => {
    it('marks an empty description in the collapsed summary', () => {
        const { component, fixture } = setupComponent();
        fixture.componentRef.setInput('isExpanded', false);
        fixture.detectChanges();
        expect(component['descriptionMissing']()).toBe(true);
        expect(
            (fixture.nativeElement as HTMLElement).querySelector('.recipe-step-card__summary-description--empty')?.textContent,
        ).toContain('RECIPE_MANAGE.STEP_NO_DESCRIPTION');
    });
});

describe('Recipe step title focus', () => {
    it('focuses and selects the title when editing starts', async () => {
        const { component, fixture } = setupComponent(
            createRecipeStepValue({ title: 'Cook rice', imageUrl: null, description: '', ingredients: [] }),
        );
        component['toggleStepTitleEdit']();
        fixture.detectChanges();
        await fixture.whenStable();
        const title = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.recipe-step-card__title-input input');
        expect(title).not.toBeNull();
        expect(document.activeElement).toBe(title);
        expect(title?.selectionStart).toBe(0);
        expect(title?.selectionEnd).toBe('Cook rice'.length);
    });
});
