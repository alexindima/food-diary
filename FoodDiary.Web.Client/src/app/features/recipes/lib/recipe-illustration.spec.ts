import { describe, expect, it } from 'vitest';

import { RECIPE_CATEGORIES } from '../../../shared/models/recipe-category';
import { recipeIllustration } from './recipe-illustration';

describe('Recipe illustrations', () => {
    it.each(RECIPE_CATEGORIES)('varies the %s artwork and keeps it stable across renders', category => {
        const original = recipeIllustration(category, 'recipe-a');
        expect(recipeIllustration(category, 'recipe-b')).not.toBe(original);
        expect(recipeIllustration(category, 'recipe-a')).toBe(original);
    });
});
