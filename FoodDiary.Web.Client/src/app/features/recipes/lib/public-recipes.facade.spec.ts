import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, expect, it, vi } from 'vitest';

import { AuthService } from '../../../services/auth.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { type Recipe, RecipeVisibility } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { QuickMealService } from '../../meals/contracts/quick-meal';
import { FavoriteRecipeService } from '../api/favorite-recipe.service';
import { PublicRecipeService } from '../api/public-recipe.service';
import { RecipeService } from '../api/recipe.service';
import { publicRecipeFixture } from './public-recipe.test-helper';
import { PublicRecipesFacade } from './public-recipes.facade';

const api = { query: vi.fn(), getCategories: vi.fn() };
const recipes = { getById: vi.fn() };
const favorites = { add: vi.fn(), isFavorite: vi.fn() };
const quickMeal = { addRecipe: vi.fn() };
const owner = signal<string | null>('owner');
let facade: PublicRecipesFacade;
beforeEach(() => {
    vi.resetAllMocks();
    owner.set('owner');
    quickMeal.addRecipe.mockReturnValue(true);
    TestBed.configureTestingModule({
        providers: [
            PublicRecipesFacade,
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: PublicRecipeService, useValue: api },
            { provide: RecipeService, useValue: recipes },
            { provide: FavoriteRecipeService, useValue: favorites },
            { provide: QuickMealService, useValue: quickMeal },
        ],
    });
    facade = TestBed.inject(PublicRecipesFacade);
});

it('preserves public catalog filters, results and language-specific categories', async () => {
    const filters = { page: 2, search: 'Soup', category: 'soups', maxTotalTime: 30, sortBy: 'fastest', language: 'ru' };
    const page = { data: [publicRecipeFixture()], page: 2, limit: 20, totalPages: 2, totalItems: 21 };
    api.query.mockReturnValue(of(page));
    api.getCategories.mockReturnValue(of(['soups']));
    expect(await firstValueFrom(facade.query(filters))).toEqual(page);
    expect(api.query).toHaveBeenCalledWith(filters);
    expect(await firstValueFrom(facade.getCategories('Soup', 'ru'))).toEqual(['soups']);
    expect(api.getCategories).toHaveBeenCalledWith('Soup', 'ru');
});

it('reads the current favorite state and waits for the save request', async () => {
    favorites.isFavorite.mockReturnValue(of(true));
    expect(await firstValueFrom(facade.isFavorite(entityId<'recipe'>('recipe')))).toBe(true);
    expect(favorites.isFavorite).toHaveBeenCalledWith('recipe');
    const saved = new Subject<void>();
    favorites.add.mockReturnValue(saved);
    const completed = vi.fn();
    const saving = facade.saveAsync(publicRecipeFixture()).then(completed);
    expect(favorites.add).toHaveBeenCalledWith('recipe', 'Soup');
    expect(completed).not.toHaveBeenCalled();
    saved.next();
    saved.complete();
    await saving;
    expect(completed).toHaveBeenCalledOnce();
});

it('propagates a failed favorite write', async () => {
    favorites.add.mockReturnValue(throwError(() => new Error('Favorite write failed')));
    await expect(facade.saveAsync(publicRecipeFixture())).rejects.toThrow('Favorite write failed');
});

it('loads the complete recipe before opening the quick meal flow', async () => {
    const recipe: Recipe = {
        id: entityId<'recipe'>('recipe'),
        name: 'Soup',
        servings: 2,
        visibility: RecipeVisibility.Public,
        usageCount: 0,
        createdAt: utcInstant('2026-09-01T00:00:00Z'),
        isOwnedByCurrentUser: false,
        isNutritionAutoCalculated: true,
        steps: [],
    };
    const response = new Subject<Recipe>();
    recipes.getById.mockReturnValue(response);
    const chosenServings = 0.5;
    const adding = facade.addToDiaryAsync(entityId<'recipe'>('recipe'), chosenServings);
    expect(recipes.getById).toHaveBeenCalledWith('recipe');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
    response.next(recipe);
    response.complete();
    await adding;
    expect(quickMeal.addRecipe).toHaveBeenCalledWith(recipe, chosenServings);
});

it('does not fetch a private serving draft after the session has ended', async () => {
    owner.set(null);
    await expect(facade.addToDiaryAsync(entityId<'recipe'>('signed-out'))).rejects.toThrow('Session required');
    expect(recipes.getById).not.toHaveBeenCalled();
});

it('does not open the quick meal flow for an unavailable recipe', async () => {
    recipes.getById.mockReturnValue(of(null));
    await expect(facade.addToDiaryAsync(entityId<'recipe'>('deleted'))).rejects.toThrow('Recipe unavailable');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
});

it('propagates recipe lookup errors without opening the quick meal flow', async () => {
    recipes.getById.mockReturnValue(throwError(() => new Error('Offline')));
    await expect(facade.addToDiaryAsync(entityId<'recipe'>('recipe'))).rejects.toThrow('Offline');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
});

it.each(['notifySessionEnded', 'notifyAuthenticated', 'notifyLocalSessionInvalidating'] as const)(
    'cancels a pending diary lookup on %s',
    async event => {
        const response = new Subject<Recipe>();
        recipes.getById.mockReturnValue(response);
        const adding = facade.addToDiaryAsync(entityId<'recipe'>('recipe'));
        expect(response.observed).toBe(true);
        TestBed.inject(SessionEventsService)[event]();
        expect(response.observed).toBe(false);
        await expect(adding).rejects.toThrow('Recipe unavailable');
        expect(quickMeal.addRecipe).not.toHaveBeenCalled();
    },
);

it('rejects a resolved lookup when the owner changes before the continuation', async () => {
    recipes.getById.mockReturnValue(of({ id: 'recipe' }));
    const adding = facade.addToDiaryAsync(entityId<'recipe'>('recipe'));
    owner.set('second-owner');
    await expect(adding).rejects.toThrow('Recipe unavailable');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
});

it('never claims a refused serving count was added to the draft', async () => {
    recipes.getById.mockReturnValue(of({ id: 'recipe' }));
    quickMeal.addRecipe.mockReturnValue(false);
    await expect(facade.addToDiaryAsync(entityId<'recipe'>('recipe'))).rejects.toThrow('Recipe amount rejected');
});

it.each(['new', undefined])('refuses a different or missing serving revision (%s) before touching the draft', async servingRevision => {
    const id = entityId<'recipe'>('recipe');
    recipes.getById.mockReturnValue(of({ id, servingRevision }));
    const selection = { revision: 'shown', isCurrent: (): boolean => true };
    await expect(facade.addToDiaryAsync(id, 1, selection)).resolves.toBe('changed');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
});

it.each(['shown', undefined])('accepts matching and legacy displayed serving revisions (%s)', async revision => {
    const recipe = { id: entityId<'recipe'>('recipe'), servingRevision: 'shown' };
    recipes.getById.mockReturnValue(of(recipe));
    await expect(facade.addToDiaryAsync(recipe.id, 1, { revision, isCurrent: () => true })).resolves.toBe('added');
    expect(quickMeal.addRecipe).toHaveBeenCalledExactlyOnceWith(recipe, 1);
});

it('ignores a lookup that completes after the detail route has switched recipes', async () => {
    const id = entityId<'recipe'>('recipe');
    const pending = new Subject<Pick<Recipe, 'id' | 'servingRevision'>>();
    const current = signal(true);
    recipes.getById.mockReturnValue(pending);
    const adding = facade.addToDiaryAsync(id, 1, { revision: 'shown', isCurrent: current });
    current.set(false);
    pending.next({ id, servingRevision: 'shown' });
    await expect(adding).rejects.toThrow('Recipe unavailable');
    expect(quickMeal.addRecipe).not.toHaveBeenCalled();
});
