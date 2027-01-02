import type { RecipeListQuery } from '../../../lib/list/recipe-list-query';

export type RecipeListFiltersDialogData = {
    perServing?: boolean;
    onlyMine: boolean;
    category: string | null;
    maxTotalTime: number | null;
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};

export type RecipeListFiltersDialogResult = {
    onlyMine: boolean;
    category: string | null;
    maxTotalTime: number | null;
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
};

export type RecipeLibraryFiltersData = Omit<RecipeListQuery, 'page' | 'search'>;
export type RecipeLibraryFiltersResult = Omit<RecipeLibraryFiltersData, 'scope'>;
