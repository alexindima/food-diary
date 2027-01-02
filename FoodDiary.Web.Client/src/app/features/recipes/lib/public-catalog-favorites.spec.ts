import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { AuthService } from '../../../services/auth.service';
import type { FavoriteRecipe } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { PublicAuthDialogService } from '../../public/contracts/auth-dialog';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { PublicCatalogFavoritesFacade } from './public-catalog-favorites.facade';
import { publicRecipeFixture } from './public-recipe.test-helper';

const authenticated = signal(false);
const account = signal<string | null>('alice');
const api = { getLookupPage: vi.fn(), add: vi.fn(), remove: vi.fn() };
const dialog = { openAsync: vi.fn() };
let favorites: PublicCatalogFavoritesFacade;
beforeEach(() => {
    authenticated.set(false);
    account.set('alice');
    api.getLookupPage.mockReset().mockReturnValue(of([]));
    api.add.mockReset().mockReturnValue(of({ id: 'favorite-id' }));
    api.remove.mockReset().mockReturnValue(of(undefined));
    dialog.openAsync.mockReset().mockResolvedValue(null);
    TestBed.configureTestingModule({
        providers: [
            PublicCatalogFavoritesFacade,
            {
                provide: AuthService,
                useValue: { isAuthenticated: authenticated, getUserId: (): string | null => (authenticated() ? account() : null) },
            },
            { provide: FavoriteRecipeService, useValue: api },
            { provide: PublicAuthDialogService, useValue: dialog },
            { provide: Router, useValue: { url: '/explore?maxTotalTime=30' } },
        ],
    });
    favorites = TestBed.inject(PublicCatalogFavoritesFacade);
    favorites.showRecipes([publicRecipeFixture()]);
    TestBed.tick();
});
describe('PublicCatalogFavoritesFacade discovery recovery', () => {
    it('only checks the visible page and cancels stale lookups on pagination', async () => {
        favorites.showRecipes([]);
        authenticated.set(true);
        TestBed.tick();
        expect(api.getLookupPage).not.toHaveBeenCalled();

        const first = new Subject<FavoriteRecipe[]>();
        api.getLookupPage.mockReturnValueOnce(first).mockReturnValueOnce(of([{ id: 'saved', recipeId: 'second' }]));
        favorites.showRecipes([publicRecipeFixture(), publicRecipeFixture()]);
        TestBed.tick();
        expect(api.getLookupPage).toHaveBeenCalledExactlyOnceWith(['recipe']);
        expect(first.observed).toBe(true);
        const second = { ...publicRecipeFixture(), id: entityId<'recipe'>('second') };
        favorites.showRecipes([second]);
        TestBed.tick();
        expect(first.observed).toBe(false);
        favorites.showRecipes([second]);
        TestBed.tick();
        await waitForAsyncTasksAsync();
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);
        expect(api.getLookupPage).toHaveBeenLastCalledWith(['second']);
        expect([...favorites.savedIds()]).toEqual(['second']);
    });

    it('does not load or write favorites until the authenticated account has an owner ID', async () => {
        account.set(null);
        authenticated.set(true);
        TestBed.tick();

        await favorites.toggleAsync(publicRecipeFixture());

        expect(api.getLookupPage).not.toHaveBeenCalled();
        expect(api.add).not.toHaveBeenCalled();
        expect(favorites.savedIds().size).toBe(0);
        expect(favorites.busyIds().size).toBe(0);
        expect(favorites.message()).toBeNull();
    });

    it('reports an unavailable sign-in dialog and lets the next attempt succeed', async () => {
        dialog.openAsync.mockRejectedValueOnce(new Error('Sign-in dialog unavailable'));

        await favorites.toggleAsync(publicRecipeFixture());
        expect(favorites.message()).toBe('PUBLIC_RECIPES.ACTION_ERROR');
        expect(api.add).not.toHaveBeenCalled();
        expect(favorites.busyIds().size).toBe(0);

        authenticated.set(true);
        TestBed.tick();
        await favorites.toggleAsync(publicRecipeFixture());
        expect(favorites.savedIds().has('recipe')).toBe(true);
    });

    it('preserves save intent while retrying failed discovery', async () => {
        api.getLookupPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        authenticated.set(true);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(favorites.message()).toBe('PUBLIC_RECIPES.ACTION_ERROR');
        });
        api.getLookupPage.mockReturnValueOnce(of([{ id: 'existing', recipeId: 'recipe' }]));
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);
        expect(api.add).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(favorites.savedIds().has('recipe')).toBe(true);
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.remove).toHaveBeenCalledExactlyOnceWith('existing');
        expect(favorites.savedIds().size).toBe(0);
    });
});

describe('PublicCatalogFavoritesFacade delayed Save intent', () => {
    it('preserves the visible Save action when a delayed initial lookup finds an existing favorite', async () => {
        const lookup = new Subject<FavoriteRecipe[]>();
        const recipe = publicRecipeFixture();
        api.getLookupPage.mockReturnValueOnce(lookup);
        authenticated.set(true);
        TestBed.tick();
        expect(lookup.observed).toBe(true);
        expect(favorites.savedIds().has(recipe.id)).toBe(false);

        const save = favorites.toggleAsync(recipe);
        expect(favorites.busyIds().has(recipe.id)).toBe(true);
        lookup.next([
            {
                id: entityId<'favorite-recipe'>('saved'),
                recipeId: recipe.id,
                recipeName: recipe.name,
                createdAtUtc: utcInstant('2026-11-30T07:00:00Z'),
                servings: recipe.servings,
                ingredientCount: 0,
            },
        ]);
        lookup.complete();
        await save;
        expect(api.getLookupPage).toHaveBeenCalledOnce();
        expect(api.add).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(favorites.savedIds().has(recipe.id)).toBe(true);
        expect(favorites.busyIds().has(recipe.id)).toBe(false);
        expect(favorites.message()).toBe('PUBLIC_RECIPES.SAVED');

        await favorites.toggleAsync(recipe);
        expect(api.remove).toHaveBeenCalledExactlyOnceWith('saved');
        expect(favorites.savedIds().has(recipe.id)).toBe(false);
    });
});

describe('PublicCatalogFavoritesFacade lookup ownership', () => {
    it('keeps a refreshed lookup after a second mutation from the old lookup fails', async () => {
        const first = new Subject<FavoriteRecipe>();
        const second = new Subject<FavoriteRecipe>();
        const recipe = publicRecipeFixture();
        const otherRecipe = { ...recipe, id: entityId<'recipe'>('other-recipe') };
        favorites.showRecipes([recipe, otherRecipe]);
        api.add.mockReturnValueOnce(first).mockReturnValueOnce(second);
        authenticated.set(true);
        TestBed.tick();

        const firstSave = favorites.toggleAsync(recipe);
        const secondSave = favorites.toggleAsync(otherRecipe);
        await vi.waitFor(() => {
            expect(first.observed).toBe(true);
            expect(second.observed).toBe(true);
        });
        first.error(new Error('First save failed'));
        await firstSave;
        await favorites.toggleAsync(recipe);
        expect(favorites.savedIds().has(recipe.id)).toBe(true);
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);

        second.error(new Error('Second save failed'));
        await secondSave;
        await favorites.toggleAsync(otherRecipe);

        expect(favorites.savedIds().has('other-recipe')).toBe(true);
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);
    });

    it.each(['success', 'error'] as const)('ignores a lookup %s after the account changes and before its effect runs', async outcome => {
        favorites.showRecipes([{ ...publicRecipeFixture(), id: entityId<'recipe'>('new-recipe') }]);
        const previous = new Subject<FavoriteRecipe[]>();
        api.getLookupPage.mockReturnValueOnce(previous).mockReturnValueOnce(of([{ id: 'new', recipeId: 'new-recipe' }]));
        authenticated.set(true);
        TestBed.tick();

        account.set('bob');
        if (outcome === 'success') {
            previous.next([
                {
                    id: entityId<'favorite-recipe'>('old'),
                    recipeId: entityId<'recipe'>('old-recipe'),
                    createdAtUtc: utcInstant('2026-11-30T07:00:00Z'),
                    recipeName: 'Soup',
                    servings: 1,
                    ingredientCount: 0,
                },
            ]);
            previous.complete();
        } else {
            previous.error(new Error('Previous account unavailable'));
        }
        await waitForAsyncTasksAsync();
        expect(favorites.savedIds().size).toBe(0);
        expect(favorites.message()).toBeNull();

        TestBed.tick();
        await vi.waitFor(() => {
            expect([...favorites.savedIds()]).toEqual(['new-recipe']);
        });
    });
});

describe('PublicCatalogFavoritesFacade account replacement', () => {
    it('replaces the private saved map when the authenticated account changes', async () => {
        favorites.showRecipes([publicRecipeFixture(), { ...publicRecipeFixture(), id: entityId<'recipe'>('bob-recipe') }]);
        api.getLookupPage.mockReturnValueOnce(of([{ id: 'alice-favorite', recipeId: 'recipe' }]));
        authenticated.set(true);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(favorites.savedIds().has('recipe')).toBe(true);
        });
        api.getLookupPage.mockReturnValueOnce(of([{ id: 'bob-favorite', recipeId: 'bob-recipe' }]));
        account.set('bob');
        TestBed.tick();
        await vi.waitFor(() => {
            expect([...favorites.savedIds()]).toEqual(['bob-recipe']);
        });
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.remove).not.toHaveBeenCalled();
        expect(api.add).toHaveBeenCalledExactlyOnceWith('recipe');
    });

    it('does not transfer an action awaiting the previous account lookup to its replacement', async () => {
        const lookup = new Subject<FavoriteRecipe[]>();
        api.getLookupPage.mockReturnValueOnce(lookup);
        authenticated.set(true);
        TestBed.tick();
        const action = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(favorites.busyIds().has('recipe')).toBe(true);
        });
        account.set('bob');
        TestBed.tick();
        expect(lookup.observed).toBe(false);
        lookup.next([]);
        lookup.complete();
        await action;
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);
        expect(api.add).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(favorites.message()).toBeNull();
    });

    it('keeps a replacement account action busy when the previous account request fails late', async () => {
        const previous = new Subject<FavoriteRecipe>();
        const replacement = new Subject<FavoriteRecipe>();
        api.add.mockReturnValueOnce(previous).mockReturnValueOnce(replacement);
        authenticated.set(true);
        TestBed.tick();
        const first = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(api.add).toHaveBeenCalledTimes(1);
        });
        account.set('bob');
        TestBed.tick();
        const second = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(api.add).toHaveBeenCalledTimes(2);
        });
        previous.error(new Error('old account offline'));
        await first;
        expect(favorites.message()).toBeNull();
        expect(favorites.busyIds().has('recipe')).toBe(true);
        replacement.error(new Error('current account offline'));
        await second;
        expect(favorites.message()).toBe('PUBLIC_RECIPES.ACTION_ERROR');
        expect(favorites.busyIds().size).toBe(0);
    });
});

describe('PublicCatalogFavoritesFacade completed removal', () => {
    it('ignores a completed removal for the previous account when both accounts saved the same recipe', async () => {
        const pendingRemoval = new Subject<void>();
        api.getLookupPage
            .mockReturnValueOnce(of([{ id: 'alice-favorite', recipeId: 'recipe' }]))
            .mockReturnValueOnce(of([{ id: 'bob-favorite', recipeId: 'recipe' }]));
        api.remove.mockReturnValueOnce(pendingRemoval);
        authenticated.set(true);
        TestBed.tick();

        const previousRemoval = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(api.remove).toHaveBeenCalledExactlyOnceWith('alice-favorite');
        });
        account.set('bob');
        TestBed.tick();
        await vi.waitFor(() => {
            expect(favorites.savedIds().has('recipe')).toBe(true);
        });
        pendingRemoval.next();
        pendingRemoval.complete();
        await previousRemoval;

        expect(favorites.savedIds().has('recipe')).toBe(true);
        expect(favorites.message()).toBeNull();
        expect(favorites.busyIds().size).toBe(0);
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.remove).toHaveBeenLastCalledWith('bob-favorite');
        expect(favorites.savedIds().size).toBe(0);
    });
});

describe('PublicCatalogFavoritesFacade login ownership', () => {
    it('keeps the authenticated owner when another account replaces it before the save continuation', async () => {
        const lookup = new Subject<FavoriteRecipe[]>();
        api.getLookupPage.mockReturnValue(lookup);
        dialog.openAsync.mockImplementation(() => {
            authenticated.set(true);
            TestBed.tick();
            return { afterClosed: (): Observable<boolean> => of(true) };
        });
        const action = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(api.getLookupPage).toHaveBeenCalledExactlyOnceWith(['recipe']);
        });
        lookup.next([]);
        lookup.complete();
        api.getLookupPage.mockReturnValue(of([]));
        account.set('bob');
        TestBed.tick();
        await action;
        expect(account()).toBe('bob');
        expect(api.add).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(favorites.message()).toBeNull();
    });

    it('does not save for a replacement account while the signed-in favorite lookup is pending', async () => {
        const lookup = new Subject<FavoriteRecipe[]>();
        const loginClosed = new Subject<boolean>();
        api.getLookupPage.mockReturnValue(lookup);
        dialog.openAsync.mockImplementation(() => {
            authenticated.set(true);
            TestBed.tick();
            return { afterClosed: (): Observable<boolean> => loginClosed };
        });
        const action = favorites.toggleAsync(publicRecipeFixture());
        await vi.waitFor(() => {
            expect(loginClosed.observed).toBe(true);
        });
        loginClosed.next(true);
        loginClosed.complete();
        await new Promise<void>(queueMicrotask);

        api.getLookupPage.mockReturnValueOnce(of([]));
        account.set('bob');
        TestBed.tick();
        expect(lookup.observed).toBe(false);
        await action;
        expect(api.getLookupPage).toHaveBeenCalledTimes(2);
        expect(api.add).not.toHaveBeenCalled();
        expect(api.remove).not.toHaveBeenCalled();
        expect(favorites.message()).toBeNull();
    });
});

describe('PublicCatalogFavoritesFacade', () => {
    it('does not request private favorites for guests and preserves the return URL on login', async () => {
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.getLookupPage).not.toHaveBeenCalled();
        expect(api.add).not.toHaveBeenCalled();
        expect(dialog.openAsync).toHaveBeenCalledWith(expect.objectContaining({ returnUrl: '/explore?maxTotalTime=30' }));
    });
    it('continues saving after login and then removes using the favorite ID', async () => {
        dialog.openAsync.mockImplementation(() => {
            authenticated.set(true);
            TestBed.tick();
            return { afterClosed: (): Observable<boolean> => of(true) };
        });
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.add).toHaveBeenCalledWith('recipe');
        expect(api.getLookupPage).toHaveBeenCalledExactlyOnceWith(['recipe']);
        expect(favorites.savedIds().has('recipe')).toBe(true);
        await favorites.toggleAsync(publicRecipeFixture());
        expect(api.remove).toHaveBeenCalledWith('favorite-id');
        expect(favorites.savedIds().size).toBe(0);
    });
    it('loads existing favorites once and clears them on logout', async () => {
        api.getLookupPage.mockReturnValue(of([{ id: 'existing', recipeId: 'recipe' }]));
        authenticated.set(true);
        TestBed.tick();
        await vi.waitFor(() => {
            expect(favorites.savedIds().has('recipe')).toBe(true);
        });
        expect(api.getLookupPage).toHaveBeenCalledTimes(1);
        authenticated.set(false);
        TestBed.tick();
        expect(favorites.savedIds().size).toBe(0);
    });
    it('preserves the saved state when removal fails', async () => {
        authenticated.set(true);
        TestBed.tick();
        await favorites.toggleAsync(publicRecipeFixture());
        api.remove.mockReturnValue(throwError(() => new Error('offline')));
        await favorites.toggleAsync(publicRecipeFixture());
        expect(favorites.savedIds().has('recipe')).toBe(true);
        expect(favorites.message()).toBe('PUBLIC_RECIPES.ACTION_ERROR');
    });
    describe('concurrent operations', () => {
        it('prevents duplicate writes and ignores a response after logout', async () => {
            authenticated.set(true);
            TestBed.tick();
            const pending = new Subject<FavoriteRecipe>();
            api.add.mockReturnValue(pending);
            const action = favorites.toggleAsync(publicRecipeFixture());
            await vi.waitFor(() => {
                expect(api.add).toHaveBeenCalledTimes(1);
            });
            await favorites.toggleAsync(publicRecipeFixture());
            expect(api.add).toHaveBeenCalledTimes(1);
            authenticated.set(false);
            TestBed.tick();
            pending.next({
                id: entityId<'favorite-recipe'>('late'),
                recipeId: entityId<'recipe'>('recipe'),
                recipeName: 'Soup',
                createdAtUtc: utcInstant(''),
                servings: 2,
                ingredientCount: 0,
            });
            pending.complete();
            await action;
            expect(favorites.savedIds().size).toBe(0);
        });
    });
});

describe('Removing an item across an account switch', () => {
    it('does not apply an old removal to a new favorite with a different id', async () => {
        api.getLookupPage
            .mockReturnValueOnce(of([{ id: 'first', recipeId: 'recipe' }]))
            .mockReturnValueOnce(of([{ id: 'second', recipeId: 'recipe' }]));
        authenticated.set(true);
        TestBed.tick();
        await waitForAsyncTasksAsync();
        expect(favorites.savedIds().has('recipe')).toBe(true);
        account.set('bob');
        const toggled = favorites.toggleAsync(publicRecipeFixture());
        TestBed.tick();
        await toggled;
        expect(api.remove).not.toHaveBeenCalled();
        expect(api.add).not.toHaveBeenCalled();
        expect(favorites.savedIds().has('recipe')).toBe(true);
    });
});
