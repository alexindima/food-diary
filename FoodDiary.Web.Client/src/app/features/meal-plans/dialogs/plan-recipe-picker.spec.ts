import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeSelectDialogComponent } from '../../recipes/contracts/recipe-select-dialog';
import { PlanRecipePickerComponent } from './plan-recipe-picker';

it('returns only the chosen recipe ID from the embedded picker', () => {
    const close = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            provideRouter([]),
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(PlanRecipePickerComponent);
    fixture.detectChanges();
    const picker = fixture.debugElement.query(By.directive(RecipeSelectDialogComponent));
    const id = entityId<'recipe'>('soup');
    picker.triggerEventHandler('recipeSelected', { id, name: 'Soup' });
    expect(close).toHaveBeenCalledExactlyOnceWith(id);
});
