import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { PageOf } from '../../../shared/models/page-of.data';
import type { Recipe, RecipeFilters, RecipeOverview } from '../../../shared/models/recipe.data';

export type RecipeLookup = { getById: (id: string) => Observable<Recipe | null> };
export const RECIPE_LOOKUP = new InjectionToken<RecipeLookup>('RecipeLookup');

export type RecipePicker = {
    scoped: (scope: 'favorites' | 'recent', page: number, limit: number, search?: string) => Observable<PageOf<Recipe>>;
    recipes: (page: number, limit: number, search?: string) => Observable<PageOf<Recipe>>;
};
export const RECIPE_PICKER = new InjectionToken<RecipePicker>('RecipePicker');

export type IngredientRecipes = (query: {
    page: number;
    limit: number;
    filters: RecipeFilters;
    includePublic: boolean;
    recentLimit: number;
    scope?: 'favorites';
    excludedRecipeId?: string;
}) => Observable<Pick<RecipeOverview, 'recentItems' | 'allRecipes'>>;
export const INGREDIENT_RECIPES = new InjectionToken<IngredientRecipes>('IngredientRecipes');
