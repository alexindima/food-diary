import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { ItemSelectDialogComponent } from '../../../shared/dialogs/item-select-dialog/item-select-dialog';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { INGREDIENT_PRODUCTS } from '../../products/contracts/product-lookup';
import { INGREDIENT_RECIPES, type IngredientRecipes } from '../../recipes/contracts/recipe-lookup';
import { PlanRecipePickerComponent } from './plan-recipe-picker';

it('returns only the chosen recipe ID from the embedded picker', () => {
    const close = vi.fn();
    const products = vi.fn();
    const recipes = vi.fn<IngredientRecipes>().mockReturnValue(
        of({
            allRecipes: { data: [], limit: 10, page: 1, totalPages: 0, totalItems: 0 },
            recentItems: [],
        }),
    );
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            provideRouter([]),
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: INGREDIENT_PRODUCTS, useValue: products },
            { provide: INGREDIENT_RECIPES, useValue: recipes },
        ],
    });
    const fixture = TestBed.createComponent(PlanRecipePickerComponent);
    fixture.detectChanges();
    const picker = fixture.debugElement.query(By.directive(ItemSelectDialogComponent));
    expect(picker.injector.get(ItemSelectDialogComponent).options()).toMatchObject({
        initialTab: 'Recipe',
        lockInitialTab: true,
        hideAmount: true,
    });
    expect(products).not.toHaveBeenCalled();
    expect(recipes).toHaveBeenCalledOnce();
    const id = entityId<'recipe'>('soup');
    picker.triggerEventHandler('foodSelected', { type: 'Product', product: {}, amount: 1 });
    expect(close).not.toHaveBeenCalled();
    picker.triggerEventHandler('foodSelected', { type: 'Recipe', recipe: { id, name: 'Soup' }, amount: 1 });
    expect(close).toHaveBeenCalledExactlyOnceWith(id);
});
