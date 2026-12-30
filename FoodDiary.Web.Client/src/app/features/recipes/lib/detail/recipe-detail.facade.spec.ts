import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type FavoriteRecipe, type Recipe, RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteRecipeService } from '../../api/favorite-recipe.service';
import { RecipeService } from '../../api/recipe.service';
import { RecipeDetailActionResult } from '../../components/detail/recipe-detail-lib/recipe-detail.types';
import { RecipeDetailFacade } from './recipe-detail.facade';

const RECIPE_ID = 'recipe-1';
const toastError = vi.fn();
const FAVORITE_ID = 'favorite-1';

let facade: RecipeDetailFacade;
let recipeService: { duplicate: ReturnType<typeof vi.fn>; getById: ReturnType<typeof vi.fn> };
let favoriteRecipeService: {
    add: ReturnType<typeof vi.fn>;
    getLookupPage: ReturnType<typeof vi.fn>;
    isFavorite: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
};
let dialogRef: { close: ReturnType<typeof vi.fn> };
let dialogService: { open: ReturnType<typeof vi.fn> };

beforeEach(() => {
    toastError.mockClear();
    recipeService = {
        duplicate: vi.fn(),
        getById: vi.fn().mockReturnValue(of(createRecipe({ visibility: RecipeVisibility.Public }))),
    };
    favoriteRecipeService = {
        add: vi.fn().mockReturnValue(of(createFavoriteRecipe())),
        getLookupPage: vi.fn().mockReturnValue(of([createFavoriteRecipe()])),
        isFavorite: vi.fn().mockReturnValue(of(false)),
        remove: vi.fn().mockReturnValue(of(null)),
    };
    dialogRef = {
        close: vi.fn(),
    };
    dialogService = {
        open: vi.fn().mockReturnValue({ afterClosed: () => of(true) }),
    };

    TestBed.configureTestingModule({
        providers: [
            RecipeDetailFacade,
            { provide: FdUiToastService, useValue: { error: toastError } },
            { provide: RecipeService, useValue: recipeService },
            { provide: FavoriteRecipeService, useValue: favoriteRecipeService },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FdUiDialogService, useValue: dialogService },
            {
                provide: TranslateService,
                useValue: {
                    instant: vi.fn((key: string) => key),
                },
            },
        ],
    });

    facade = TestBed.inject(RecipeDetailFacade);
});

describe('RecipeDetailFacade initialization and close', () => {
    it('refreshes an owner publication from pending to published', () => {
        const recipe = createRecipe({ publicationStatus: 'Pending' });
        facade.initialize(recipe);
        TestBed.tick();
        expect(facade.publicationStatus()).toBe('Pending');

        facade.refreshPublication(recipe);
        TestBed.tick();

        expect(recipeService.getById).toHaveBeenCalledWith(RECIPE_ID, false);
        expect(facade.publicationStatus()).toBe('Published');
        expect(facade.publicationLoading()).toBe(false);
    });

    it('initializes favorite state from API', () => {
        favoriteRecipeService.isFavorite.mockReturnValueOnce(of(true));

        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();

        expect(favoriteRecipeService.isFavorite).toHaveBeenCalledWith(RECIPE_ID);
        expect(facade.isFavorite()).toBe(true);
    });

    it('closes without action when favorite state is unchanged', () => {
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();

        facade.close(createRecipe());

        expect(dialogRef.close).toHaveBeenCalledWith();
    });

    it('reports a saved plan even if the favorite flag has not changed', () => {
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();

        facade.planSaved(createRecipe());

        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'PlanChanged'));
    });

    it('signals a new cooked weight and keeps any favorite change when closing', () => {
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();
        facade.toggleFavorite(createRecipe());

        facade.weightSaved(createRecipe());

        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'WeightChanged', true));
    });

    it('closes with FavoriteChanged action when favorite state changed', () => {
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();
        facade.toggleFavorite(createRecipe());

        facade.close(createRecipe());

        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'FavoriteChanged', true));
    });
});

describe('RecipeDetailFacade actions', () => {
    it('closes with edit action', () => {
        facade.initialize(createRecipe());
        TestBed.tick();

        facade.edit(createRecipe());

        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'Edit', false));
    });

    it('confirms before closing with delete action', () => {
        facade.initialize(createRecipe());
        TestBed.tick();

        facade.delete(createRecipe());

        expect(dialogService.open).toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'Delete', false));
    });

    it('does not close with delete action when confirmation is cancelled', () => {
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        facade.initialize(createRecipe());
        TestBed.tick();

        facade.delete(createRecipe());

        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it.each([true, false])('passes the source id to a private draft without saving a duplicate (owned %s)', isOwnedByCurrentUser => {
        const recipe = createRecipe({ isOwnedByCurrentUser });
        facade.initialize(recipe);
        TestBed.tick();
        facade.duplicate(recipe);
        expect(recipeService.duplicate).not.toHaveBeenCalled();
        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'Duplicate', false));
    });
});

describe('RecipeDetailFacade favorites', () => {
    it('adds recipe to favorites and stores favorite id', () => {
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();

        facade.toggleFavorite(createRecipe());

        expect(favoriteRecipeService.add).toHaveBeenCalledWith(RECIPE_ID);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('refreshes stale favorite identifiers after removing and restoring the same recipe', () => {
        const changed = vi.fn();
        const original = createRecipe({ isFavorite: true, favoriteRecipeId: entityId<'favorite-recipe'>('before-restore') });
        favoriteRecipeService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(original, changed);
        TestBed.tick();
        facade.toggleFavorite(original);
        facade.toggleFavorite(original);
        facade.close(original);
        expect(changed).toHaveBeenLastCalledWith(true);
        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'FavoriteChanged', true));
    });

    it('removes favorite by existing favorite id', () => {
        favoriteRecipeService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(createRecipe({ isFavorite: true, favoriteRecipeId: entityId<'favorite-recipe'>(FAVORITE_ID) }));
        TestBed.tick();

        facade.toggleFavorite(createRecipe({ isFavorite: true, favoriteRecipeId: entityId<'favorite-recipe'>(FAVORITE_ID) }));

        expect(favoriteRecipeService.remove).toHaveBeenCalledWith(FAVORITE_ID);
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('looks up favorite id before removing when recipe has no favorite id', () => {
        favoriteRecipeService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(createRecipe({ isFavorite: true, favoriteRecipeId: null }));
        TestBed.tick();

        facade.toggleFavorite(createRecipe({ isFavorite: true, favoriteRecipeId: null }));

        expect(favoriteRecipeService.getLookupPage).toHaveBeenCalled();
        expect(favoriteRecipeService.remove).toHaveBeenCalledWith(FAVORITE_ID);
    });

    it('ignores favorite toggle while loading', () => {
        const pendingAdd$ = new Subject<FavoriteRecipe>();
        favoriteRecipeService.add.mockReturnValueOnce(pendingAdd$);
        facade.initialize(createRecipe({ isFavorite: false }));
        TestBed.tick();

        facade.toggleFavorite(createRecipe());
        facade.toggleFavorite(createRecipe());

        expect(favoriteRecipeService.add).toHaveBeenCalledTimes(1);
    });
});

function createRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: entityId<'recipe'>(RECIPE_ID),
        name: 'Recipe',
        servings: 1,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        isOwnedByCurrentUser: true,
        isNutritionAutoCalculated: true,
        isFavorite: false,
        favoriteRecipeId: null,
        steps: [],
        ...overrides,
    };
}

function createFavoriteRecipe(): FavoriteRecipe {
    return {
        id: entityId<'favorite-recipe'>(FAVORITE_ID),
        recipeId: entityId<'recipe'>(RECIPE_ID),
        name: 'Recipe',
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
        recipeName: 'Recipe',
        servings: 1,
        totalTimeMinutes: null,
        ingredientCount: 0,
    };
}

describe('RecipeDetailFacade request lifecycle', () => {
    it('does not overwrite a user toggle with a delayed initial favorite check', () => {
        const check = new Subject<boolean>();
        favoriteRecipeService.isFavorite.mockReturnValue(check);
        facade.initialize(createRecipe());
        TestBed.tick();
        facade.toggleFavorite(createRecipe());
        check.next(false);
        expect(facade.isFavorite()).toBe(true);
        facade.close(createRecipe());
        expect(dialogRef.close).toHaveBeenCalledWith(new RecipeDetailActionResult(RECIPE_ID, 'FavoriteChanged', true));
    });

    it('announces changes for backdrop dismissal and clears the change if the action is reverted', () => {
        const changed = vi.fn();
        facade.initialize(createRecipe(), changed);
        TestBed.tick();
        expect(changed).not.toHaveBeenCalled();
        facade.toggleFavorite(createRecipe());
        expect(changed).toHaveBeenLastCalledWith(true);
        facade.toggleFavorite(createRecipe());
        expect(changed).toHaveBeenLastCalledWith(false);
    });
});

describe('RecipeDetailFacade favorite failures', () => {
    it.each([false, true])('preserves state and permits retry after mutation failure: %s', isFavorite => {
        favoriteRecipeService.isFavorite.mockReturnValue(of(isFavorite));
        facade.initialize(createRecipe({ isFavorite, favoriteRecipeId: entityId<'favorite-recipe'>(FAVORITE_ID) }));
        TestBed.tick();
        const mutation = isFavorite ? favoriteRecipeService.remove : favoriteRecipeService.add;
        mutation.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.toggleFavorite(createRecipe());
        expect(facade.isFavorite()).toBe(isFavorite);
        expect(toastError).toHaveBeenCalledExactlyOnceWith('RECIPE_LIST.FAVORITE_ERROR');
        expect(facade.isFavoriteLoading()).toBe(false);
        facade.toggleFavorite(createRecipe());
        expect(facade.isFavorite()).toBe(!isFavorite);
    });

    it('handles an already removed favorite without issuing a delete', () => {
        favoriteRecipeService.isFavorite.mockReturnValue(of(true));
        favoriteRecipeService.getLookupPage.mockReturnValue(of([]));
        facade.initialize(createRecipe());
        TestBed.tick();
        facade.toggleFavorite(createRecipe());
        expect(favoriteRecipeService.remove).not.toHaveBeenCalled();
        expect(facade.isFavorite()).toBe(false);
    });
});

describe('RecipeDetailFacade failed favorite discovery', () => {
    it('preserves the known favorite state when the status check fails', () => {
        favoriteRecipeService.isFavorite.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.initialize(createRecipe({ isFavorite: true }));
        TestBed.tick();
        expect(facade.isFavorite()).toBe(true);
    });

    it('preserves favorite state after a failed lookup and permits retrying removal', () => {
        const item = createRecipe({ isFavorite: true, favoriteRecipeId: null });
        favoriteRecipeService.isFavorite.mockReturnValueOnce(of(true));
        facade.initialize(item);
        TestBed.tick();
        favoriteRecipeService.getLookupPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.toggleFavorite(item);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(favoriteRecipeService.remove).not.toHaveBeenCalled();
        facade.toggleFavorite(item);
        expect(favoriteRecipeService.remove).toHaveBeenCalledTimes(1);
        expect(facade.isFavorite()).toBe(false);
    });
});
