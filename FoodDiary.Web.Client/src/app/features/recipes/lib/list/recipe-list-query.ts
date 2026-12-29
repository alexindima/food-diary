import type { ParamMap } from '@angular/router';

import type { RecipeFilters } from '../../../../shared/models/recipe.data';
import { isRecipeCategory } from '../../../../shared/models/recipe-category';
import { readPaginationPage } from '../../../../shared/navigation/pagination-query.utils';

export const RECIPE_SEARCH_MAX_LENGTH = 256;
export const RECIPE_FILTER_MAX_TOTAL_TIME = 2_147_483_647;

export type RecipeScope = 'mine' | 'favorites' | 'recent';
export type RecipeSort = 'newest' | 'fastest' | 'name';
export type RecipeListFilters = RecipeFilters & { sortBy?: RecipeSort };

export function recipeSort(value: string | null): RecipeSort {
    return value === 'fastest' || value === 'name' ? value : 'newest';
}

export function recipeSortOptions(recent: boolean): Array<{ value: RecipeSort; labelKey: string }> {
    return [
        { value: 'newest', labelKey: recent ? 'RECIPE_LIST.LAST_USED' : 'RECIPE_LIST.NEWEST' },
        { value: 'fastest', labelKey: 'RECIPE_LIST.FASTEST' },
        { value: 'name', labelKey: 'RECIPE_LIST.NAME_SORT' },
    ];
}

export type RecipeListQuery = {
    page: number;
    search: string | null;
    scope: RecipeScope;
    sortBy: RecipeSort;
    category: string | null;
    maxTotalTime: number | null;
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};

export function readRecipeListQuery(params: ParamMap): RecipeListQuery {
    const category = params.get('category');
    const scope = params.get('scope');
    const hasImage = params.get('hasImage');
    return {
        page: readPaginationPage(params.get('page')),
        search: normalizeRecipeSearch(params.get('search')),
        scope: scope === 'favorites' || scope === 'recent' ? scope : 'mine',
        sortBy: recipeSort(params.get('sortBy')),
        category: isRecipeCategory(category) ? category : null,
        maxTotalTime: readRecipeTime(params.get('maxTotalTime')),
        caloriesFrom: readNumber(params.get('caloriesFrom')),
        caloriesTo: readNumber(params.get('caloriesTo')),
        hasImage: hasImage === 'true' || hasImage === 'false' ? hasImage === 'true' : null,
    };
}

export function writeRecipeListQuery(query: RecipeListQuery): Record<string, string | null> {
    return {
        page: query.page === 1 ? null : String(query.page),
        search: normalizeRecipeSearch(query.search),
        onlyMine: null,
        scope: query.scope === 'mine' ? null : query.scope,
        sortBy: query.sortBy === 'newest' ? null : query.sortBy,
        category: query.category,
        maxTotalTime: query.maxTotalTime === null ? null : String(query.maxTotalTime),
        caloriesFrom: query.caloriesFrom === null ? null : String(query.caloriesFrom),
        caloriesTo: query.caloriesTo === null ? null : String(query.caloriesTo),
        hasImage: query.hasImage === null ? null : String(query.hasImage),
    };
}

export function recipeListQueryKey(query: RecipeListQuery): string {
    return JSON.stringify(writeRecipeListQuery(query));
}

export function recipeQueryFilters(query: RecipeListQuery): RecipeListFilters {
    return {
        search: query.search,
        sortBy: query.sortBy,
        category: query.category ?? undefined,
        maxTotalTime: query.maxTotalTime ?? undefined,
        caloriesFrom: query.caloriesFrom ?? undefined,
        caloriesTo: query.caloriesTo ?? undefined,
        hasImage: query.hasImage ?? undefined,
    };
}

export function createRecipeListQuery(page: number, filters: RecipeListFilters, scope: RecipeScope): RecipeListQuery {
    return {
        page,
        search: normalizeRecipeSearch(filters.search ?? null),
        scope,
        sortBy: filters.sortBy ?? 'newest',
        category: filters.category ?? null,
        maxTotalTime: filters.maxTotalTime ?? null,
        caloriesFrom: filters.caloriesFrom ?? null,
        caloriesTo: filters.caloriesTo ?? null,
        hasImage: filters.hasImage ?? null,
    };
}

function normalizeRecipeSearch(value: string | null): string | null {
    // An overlong bookmark can split a surrogate pair at the API boundary.
    const normalized = (value ?? '')
        .trim()
        .slice(0, RECIPE_SEARCH_MAX_LENGTH)
        .replace(/[\uD800-\uDBFF]$/u, '')
        .trimEnd();
    return normalized.length > 0 ? normalized : null;
}

function readNumber(value: string | null, integer = false): number | null {
    if (value === null || value.trim().length === 0) {
        return null;
    }
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 && (!integer || Number.isSafeInteger(number)) ? number : null;
}

function readRecipeTime(value: string | null): number | null {
    const minutes = readNumber(value, true);
    return minutes !== null && minutes > 0 && minutes <= RECIPE_FILTER_MAX_TOTAL_TIME ? minutes : null;
}
