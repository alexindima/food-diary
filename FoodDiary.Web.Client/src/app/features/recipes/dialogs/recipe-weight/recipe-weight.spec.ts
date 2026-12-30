import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { RecipeService } from '../../api/recipe.service';
import { RecipeWeightFacade } from '../../lib/recipe-weight.facade';
import { RecipeWeightDialogComponent } from './recipe-weight';

const cookedGrams = 500.5;
const originalPortion = 210;
const updatedPortion = 250.25;
const tooSmall = 0.09;
const tooLarge = 1_000_001;

function setup(overrides: Partial<Recipe> = {}): {
    fixture: ComponentFixture<RecipeWeightDialogComponent>;
    component: RecipeWeightFacade;
    recipe: Recipe;
    api: { getForEdit: Mock<() => Observable<Recipe>>; updateCookedWeight: Mock<() => Observable<Recipe>> };
    close: Mock;
    response: Subject<Recipe>;
} {
    const recipe: Recipe = {
        id: entityId<'recipe'>('dish'),
        revision: 'original',
        name: 'Soup',
        servings: 2,
        cookedWeightGrams: 420,
        isOwnedByCurrentUser: true,
        visibility: RecipeVisibility.Private,
        usageCount: 0,
        isNutritionAutoCalculated: true,
        steps: [],
        createdAt: utcInstant('2026-01-01'),
        ...overrides,
    };
    const close = vi.fn();
    const response = new Subject<Recipe>();
    const api = { getForEdit: vi.fn(() => of(recipe)), updateCookedWeight: vi.fn(() => response.asObservable()) };
    const toast = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
        imports: [RecipeWeightDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FD_UI_DIALOG_DATA, useValue: { recipeId: recipe.id } },
            { provide: RecipeService, useValue: api },
            { provide: FdUiToastService, useValue: toast },
        ],
    });
    const fixture = TestBed.createComponent(RecipeWeightDialogComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.debugElement.injector.get(RecipeWeightFacade), recipe, api, close, response };
}

describe('RecipeWeightDialogComponent', () => {
    it('loads the editable version, previews one serving and submits once', async () => {
        const { fixture, component, recipe, api, close, response } = setup();
        await fixture.whenStable();
        expect(api.getForEdit).toHaveBeenCalledWith(recipe.id);
        expect(component.perServing()).toBe(originalPortion);
        component.save();
        expect(api.updateCookedWeight).not.toHaveBeenCalled();
        component.grams.set(cookedGrams);
        expect(component.perServing()).toBe(updatedPortion);
        component.save();
        component.save();
        expect(api.updateCookedWeight).toHaveBeenCalledExactlyOnceWith(recipe, cookedGrams, 'original');
        expect(close).not.toHaveBeenCalled();
        response.next({ ...recipe, cookedWeightGrams: 500.5 });
        expect(close).toHaveBeenCalledWith(true);
    });

    it('allows weighing a planned dish without editing its steps or portions', async () => {
        const { fixture, component, api, recipe } = setup({ usageCount: 1, cookedWeightGrams: null });
        await fixture.whenStable();
        component.grams.set(cookedGrams);
        expect(component.perServing()).toBe(updatedPortion);
        component.save();
        expect(api.updateCookedWeight).toHaveBeenCalledExactlyOnceWith(recipe, cookedGrams, 'original');
    });

    it.each([{ usageCount: 1, publicationStatus: 'Pending' as const }, { isOwnedByCurrentUser: false }, { revision: null }])(
        'refuses a non-editable snapshot %o',
        async overrides => {
            const { fixture, component, api } = setup(overrides);
            await fixture.whenStable();
            component.grams.set(cookedGrams);
            component.save();
            expect(api.updateCookedWeight).not.toHaveBeenCalled();
        },
    );

    it('rejects invalid input and never retries a conflicting revision silently', async () => {
        const { fixture, component, api, close } = setup({ cookedWeightGrams: null });
        await fixture.whenStable();
        for (const value of [null, 0, tooSmall, tooLarge, Number.NaN]) {
            component.grams.set(value);
            component.save();
        }
        expect(api.updateCookedWeight).not.toHaveBeenCalled();
        api.updateCookedWeight.mockReturnValue(throwError(() => ({ status: 409 })));
        component.grams.set(cookedGrams);
        component.save();
        component.save();
        expect(component.stale()).toBe(true);
        expect(api.updateCookedWeight).toHaveBeenCalledTimes(1);
        expect(close).not.toHaveBeenCalled();
    });
});
