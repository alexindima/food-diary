import { isRecipeCategory } from '../../../shared/models/recipe-category';
import type { PublicRecipeFilters } from '../models/public-recipe.data';

export const CATALOG_SEARCH_LIMIT = 128;
export const TIME_PRESETS = ['15', '30', '60'];
export const CALORIE_PRESETS = ['250', '350', '400', '500', '600'];
export const PROTEIN_PRESETS = ['15', '25', '30', '40'];
const MAX_TIME = 2147483647;

export type CatalogFilters = {
    search: string;
    category: string;
    maxTotalTime: string;
    sortBy: string;
    language: string;
    maxCalories: string;
    minProtein: string;
    saved: boolean;
    match: boolean;
};

export function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

export function normalizeFilters(source: CatalogFilters, fallback: string): CatalogFilters {
    const category = source.category.trim().toLowerCase();
    const time = Number(source.maxTotalTime);
    return {
        ...source,
        search: source.search.slice(0, CATALOG_SEARCH_LIMIT).replace(/[\uD800-\uDBFF]$/, ''),
        category: isRecipeCategory(category) ? category : '',
        maxTotalTime: Number.isInteger(time) && time > 0 && time <= MAX_TIME ? String(time) : '',
        maxCalories: CALORIE_PRESETS.includes(source.maxCalories) ? source.maxCalories : '',
        minProtein: PROTEIN_PRESETS.includes(source.minProtein) ? source.minProtein : '',
        sortBy: Object.hasOwn(CATALOG_SORTS, source.sortBy) ? source.sortBy : 'newest',
        language: source.language === 'all' ? '' : ['ru', 'en'].includes(source.language) ? source.language : fallback,
    };
}

export function queryFilters(filters: CatalogFilters): Omit<PublicRecipeFilters, 'page'> {
    return {
        search: filters.search.trim().slice(0, CATALOG_SEARCH_LIMIT),
        category: filters.category,
        sortBy: filters.sortBy,
        language: filters.language.length > 0 ? filters.language : undefined,
        maxTotalTime: filters.maxTotalTime.length > 0 ? Number(filters.maxTotalTime) : undefined,
        ...(filters.maxCalories.length > 0 ? { maxCaloriesPerServing: Number(filters.maxCalories) } : {}),
        ...(filters.minProtein.length > 0 ? { minProteinPerServing: Number(filters.minProtein) } : {}),
        ...(filters.saved ? { favoritesOnly: true } : {}),
    };
}

export function filtersKey(filters: CatalogFilters): string {
    return JSON.stringify([queryFilters(filters), filters.match]);
}

export function catalogParams(filters: CatalogFilters, page: number): Record<string, string | number | null> {
    const query = queryFilters(filters);
    return {
        search: optionalFilter(query.search),
        category: optionalFilter(query.category),
        sortBy: filters.sortBy === 'newest' ? null : filters.sortBy,
        language: query.language ?? 'all',
        page: page > 1 ? page : null,
        maxTotalTime: query.maxTotalTime ?? null,
        maxCalories: query.maxCaloriesPerServing ?? null,
        minProtein: query.minProteinPerServing ?? null,
        saved: filters.saved ? '1' : null,
        match: filters.match ? null : '0',
    };
}

function optionalFilter(value: string): string | null {
    return value.length > 0 ? value : null;
}

export const CATALOG_SORTS = {
    newest: 'PUBLIC_RECIPES.NEWEST',
    oldest: 'PUBLIC_RECIPES.OLDEST',
    fastest: 'PUBLIC_RECIPES.FASTEST',
    slowest: 'PUBLIC_RECIPES.SLOWEST',
    name: 'PUBLIC_RECIPES.BY_NAME',
    name_desc: 'PUBLIC_RECIPES.BY_NAME_DESC',
};

export function hasCatalogCriteria(filters: CatalogFilters, defaultLanguage: string): boolean {
    return (
        filters.language !== defaultLanguage ||
        [filters.search, filters.category, filters.minProtein, filters.maxCalories, filters.maxTotalTime].some(
            value => value.trim().length > 0,
        )
    );
}
