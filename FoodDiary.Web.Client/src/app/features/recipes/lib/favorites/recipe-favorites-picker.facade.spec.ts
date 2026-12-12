import { describe } from 'vitest';

import { registerFavoritesPickerTests } from '../../../../../testing/favorites-picker.contract';
import type { FavoriteRecipe } from '../../../../shared/models/recipe.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteRecipeService } from '../../api/favorite-recipe.service';
import { RecipeFavoritesPickerFacade } from './recipe-favorites-picker.facade';

describe('RecipeFavoritesPickerFacade', () => {
    registerFavoritesPickerTests<FavoriteRecipe>(
        RecipeFavoritesPickerFacade,
        FavoriteRecipeService,
        entityId<'favorite-recipe'>('unknown'),
    );
});
