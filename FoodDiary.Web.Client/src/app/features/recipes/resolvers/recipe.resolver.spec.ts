import { TestBed } from '@angular/core/testing';
import type { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { type Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Recipe } from '../../../shared/models/recipe.data';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { RecipeNavigationService } from '../lib/recipe-navigation.service';
import { recipeResolver } from './recipe.resolver';

describe('recipeResolver', () => {
    let recipeServiceSpy: { getById: ReturnType<typeof vi.fn> };
    let navSpy: { navigateToRecipeListAsync: ReturnType<typeof vi.fn> };

    const mockRecipe: Partial<Recipe> = { id: entityId<'recipe'>('recipe-1'), isOwnedByCurrentUser: true, usageCount: 0 };

    const mockState = {} as unknown as RouterStateSnapshot;

    beforeEach(() => {
        recipeServiceSpy = { getById: vi.fn() };
        navSpy = { navigateToRecipeListAsync: vi.fn().mockResolvedValue(void 0) };

        TestBed.configureTestingModule({
            providers: [
                { provide: RecipeService, useValue: recipeServiceSpy },
                { provide: RecipeNavigationService, useValue: navSpy },
            ],
        });
    });

    it('should resolve recipe by id', () => {
        recipeServiceSpy.getById.mockReturnValue(of(mockRecipe));

        let resolved: Recipe | null = null;

        const mockRoute = {
            paramMap: { get: vi.fn().mockReturnValue('recipe-1') },
        } as unknown as ActivatedRouteSnapshot;

        TestBed.runInInjectionContext(() => {
            const result$ = recipeResolver(mockRoute, mockState) as Observable<Recipe | null>;
            result$.subscribe(result => {
                resolved = result;
            });
        });

        expect(resolved).toEqual(mockRecipe);
        expect(recipeServiceSpy.getById).toHaveBeenCalledWith('recipe-1', false);
    });

    it('should navigate to recipe list when id is missing', () => {
        const mockRoute = {
            paramMap: { get: vi.fn().mockReturnValue(null) },
        } as unknown as ActivatedRouteSnapshot;

        let resolved: Recipe | null | undefined;

        TestBed.runInInjectionContext(() => {
            const result$ = recipeResolver(mockRoute, mockState) as Observable<Recipe | null>;
            result$.subscribe(result => {
                resolved = result;
            });
        });

        expect(resolved).toBeNull();
        expect(navSpy.navigateToRecipeListAsync).toHaveBeenCalled();
    });

    it('should navigate to recipe list when service throws error', () => {
        recipeServiceSpy.getById.mockReturnValue(throwError(() => new Error('not found')));

        const mockRoute = {
            paramMap: { get: vi.fn().mockReturnValue('recipe-1') },
        } as unknown as ActivatedRouteSnapshot;

        let resolved: Recipe | null | undefined;

        TestBed.runInInjectionContext(() => {
            const result$ = recipeResolver(mockRoute, mockState) as Observable<Recipe | null>;
            result$.subscribe(result => {
                resolved = result;
            });
        });

        expect(resolved).toBeNull();
        expect(navSpy.navigateToRecipeListAsync).toHaveBeenCalled();
    });

    it('should navigate to recipe list when recipe cannot be edited', () => {
        recipeServiceSpy.getById.mockReturnValue(of({ ...mockRecipe, usageCount: 1 }));

        const mockRoute = {
            paramMap: { get: vi.fn().mockReturnValue('recipe-1') },
        } as unknown as ActivatedRouteSnapshot;

        let resolved: Recipe | null | undefined;

        TestBed.runInInjectionContext(() => {
            const result$ = recipeResolver(mockRoute, mockState) as Observable<Recipe | null>;
            result$.subscribe(result => {
                resolved = result;
            });
        });

        expect(resolved).toBeNull();
        expect(navSpy.navigateToRecipeListAsync).toHaveBeenCalled();
    });
});
