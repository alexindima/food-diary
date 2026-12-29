import { convertToParamMap } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { readRecipeListQuery, RECIPE_SEARCH_MAX_LENGTH, recipeQueryFilters, writeRecipeListQuery } from './recipe-list-query';

const MAX_RECIPE_TIME = 2_147_483_647;

describe('Recipe list bookmarks', () => {
    it('keeps long recipe names and caps bookmarked searches at a safe UTF-16 boundary', () => {
        const name = 'я'.repeat(RECIPE_SEARCH_MAX_LENGTH - 1);
        expect(readRecipeListQuery(convertToParamMap({ search: `${name}аX` })).search).toBe(`${name}а`);
        expect(readRecipeListQuery(convertToParamMap({ search: `${name}🍕` })).search).toBe(name);
    });

    it.each(['0', '1.5', String(MAX_RECIPE_TIME + 1), 'Infinity'])('normalizes unsupported cooking time %s', maxTotalTime => {
        expect(readRecipeListQuery(convertToParamMap({ maxTotalTime })).maxTotalTime).toBeNull();
    });

    it('preserves the maximum supported integer cooking time', () => {
        expect(readRecipeListQuery(convertToParamMap({ maxTotalTime: String(MAX_RECIPE_TIME) })).maxTotalTime).toBe(MAX_RECIPE_TIME);
    });
    it('preserves all transport filters including false and zero', () => {
        const params = {
            page: '2',
            search: '  Rice  ',
            scope: 'favorites',
            sortBy: 'name',
            category: 'soups',
            maxTotalTime: '1',
            caloriesFrom: '0',
            caloriesTo: '1000',
            hasImage: 'false',
        };
        const query = readRecipeListQuery(convertToParamMap(params));
        expect(query.page).toBe(2);
        expect(query.scope).toBe('favorites');
        expect(recipeQueryFilters(query)).toEqual({
            search: 'Rice',
            sortBy: 'name',
            category: 'soups',
            maxTotalTime: 1,
            caloriesFrom: 0,
            caloriesTo: 1000,
            hasImage: false,
        });
        expect(writeRecipeListQuery(query)).toEqual({ ...params, search: 'Rice', onlyMine: null });
    });

    it('keeps the owned collection default and rejects unsupported page and filter values', () => {
        const query = readRecipeListQuery(
            convertToParamMap({ page: '999999', category: 'invalid', maxTotalTime: '-1', caloriesFrom: 'Infinity', hasImage: 'invalid' }),
        );
        expect(query).toEqual({
            page: 1,
            search: null,
            scope: 'mine',
            sortBy: 'newest',
            category: null,
            maxTotalTime: null,
            caloriesFrom: null,
            caloriesTo: null,
            hasImage: null,
        });
        expect(writeRecipeListQuery(query)['page']).toBeNull();
        expect(writeRecipeListQuery(query)['onlyMine']).toBeNull();
    });
});
