import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { RecipeService } from '../api/recipe.service';
import { RecipeNavigationService } from '../lib/recipe-navigation.service';
import { recipeResolver } from './recipe.resolver';
import { recipeCopyResolver } from './recipe-copy.resolver';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class RecipeDestination {}

const list = '/recipes?scope=recent';
const edit = '/recipes/r1/edit?scope=recent';
const recipe = { id: 'r1', isOwnedByCurrentUser: true, usageCount: 0, steps: [] };

describe('recipeResolver', () => {
    const getForEdit = vi.fn();
    beforeEach(() => {
        getForEdit.mockReset();
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { path: 'recipes', component: RecipeDestination },
                    { path: 'recipes/:id/edit', component: RecipeDestination, resolve: { recipe: recipeResolver } },
                    { path: 'recipes/:id/copy', component: RecipeDestination },
                    { path: 'missing', component: RecipeDestination, resolve: { recipe: recipeResolver } },
                ]),
                { provide: RecipeService, useValue: { getForEdit } },
                { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            ],
        });
    });

    it('resolves an editable recipe', async () => {
        getForEdit.mockReturnValue(of(recipe));
        await RouterTestingHarness.create(edit);
        expect(getForEdit).toHaveBeenCalledExactlyOnceWith('r1');
        expect(TestBed.inject(Router).routerState.snapshot.root.firstChild?.data['recipe']).toEqual(recipe);
    });

    it('redirects a missing id without a request', async () => {
        await RouterTestingHarness.create('/missing?scope=recent');
        expect(getForEdit).not.toHaveBeenCalled();
        expect(TestBed.inject(Router).url).toBe(list);
    });

    it.each([
        { response: of({ ...recipe, usageCount: 1, steps: [{ ingredients: [{ kind: 'legacy' }] }] }), key: 'EDIT_INCOMPLETE' },
        {
            response: of({ ...recipe, usageCount: 1, steps: [{ ingredients: [{ kind: 'legacy', textName: 'Salt' }] }] }),
            key: 'EDIT_IN_USE',
        },
        { response: of(null), key: 'EDIT_UNAVAILABLE' },
        { response: of({ ...recipe, isOwnedByCurrentUser: false }), key: 'EDIT_UNAVAILABLE' },
        {
            response: of({
                ...recipe,
                revision: 'opaque',
                steps: [{ ingredients: [{ kind: 'legacy', amount: 1, productId: null, textName: null, nestedRecipeId: null }] }],
            }),
            key: 'EDIT_INCOMPLETE',
        },
        { response: of({ ...recipe, revision: null, publicationStatus: 'Pending' }), key: 'EDIT_INCOMPLETE' },
        { response: throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })), key: 'EDIT_UNAVAILABLE' },
        { response: throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Forbidden })), key: 'EDIT_UNAVAILABLE' },
        { response: throwError(() => new HttpErrorResponse({ status: 0 })), key: 'EDIT_LOAD_ERROR' },
    ])('explains $key and refreshes the stale list', async ({ response, key }) => {
        getForEdit.mockReturnValue(response);
        const refresh = vi.fn();
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const subscription = TestBed.inject(RecipeNavigationService).refreshRequested.subscribe(refresh);
        const harness = await RouterTestingHarness.create(list);
        await harness.navigateByUrl(edit);
        expect(TestBed.inject(Router).url).toBe(list);
        expect(refresh).toHaveBeenCalledOnce();
        expect(error).toHaveBeenCalledExactlyOnceWith(`RECIPE_DETAIL.${key}`);
        subscription.unsubscribe();
    });

    it('offers a copy when usage changes but only opens it on request', async () => {
        getForEdit.mockReturnValue(of({ ...recipe, usageCount: 1 }));
        const harness = await RouterTestingHarness.create(list);
        await harness.navigateByUrl(edit);
        const toast = TestBed.inject(FdUiToastService);
        const notice = requiredItem(toast.toasts(), 0);
        expect(notice).toMatchObject({ message: 'RECIPE_DETAIL.EDIT_IN_USE', action: 'RECIPE_DETAIL.COPY_ACTION' });
        expect(TestBed.inject(Router).url).toBe(list);
        toast.triggerAction(notice.id);
        await vi.waitFor(() => {
            expect(TestBed.inject(Router).url).toBe('/recipes/r1/copy?scope=recent');
        });
    });
});

describe('Recipe copy access', () => {
    it.each([
        { path: 'missing', error: false },
        { path: 'r1/copy', error: true },
        { path: 'r2/copy', error: false },
    ])('rejects $path before entering the copy editor', async ({ path, error }) => {
        const getById = vi.fn(() =>
            error ? throwError(() => new Error('unavailable')) : of({ ...recipe, isOwnedByCurrentUser: false, visibility: 'Private' }),
        );
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { path: 'recipes', component: RecipeDestination },
                    { path: 'recipes/missing', component: RecipeDestination, resolve: { recipe: recipeCopyResolver } },
                    { path: 'recipes/:id/copy', component: RecipeDestination, resolve: { recipe: recipeCopyResolver } },
                ]),
                { provide: RecipeService, useValue: { getById } },
                { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            ],
        });
        await RouterTestingHarness.create(`/recipes/${path}?scope=recent`);
        expect(getById).toHaveBeenCalledTimes(path === 'missing' ? 0 : 1);
        expect(TestBed.inject(Router).url).toBe(list);
    });
    it('keeps a copy prompt inert after the recipe list filters change', async () => {
        TestBed.configureTestingModule({
            providers: [
                provideRouter([
                    { path: 'recipes', component: RecipeDestination },
                    { path: 'recipes/:id/edit', component: RecipeDestination, resolve: { recipe: recipeResolver } },
                ]),
                { provide: RecipeService, useValue: { getForEdit: vi.fn().mockReturnValue(of({ ...recipe, usageCount: 1 })) } },
                { provide: TranslateService, useValue: { instant: (key: string): string => key } },
            ],
        });
        const harness = await RouterTestingHarness.create(list);
        await harness.navigateByUrl(edit);
        const toast = TestBed.inject(FdUiToastService);
        const notice = requiredItem(toast.toasts(), 0);
        const router = TestBed.inject(Router);
        const changed = '/recipes?scope=own';
        vi.spyOn(router, 'url', 'get').mockReturnValue(changed);
        const copy = vi.spyOn(TestBed.inject(RecipeNavigationService), 'navigateToRecipeCopyAsync');
        toast.triggerAction(notice.id);
        expect(copy).not.toHaveBeenCalled();
    });
});
