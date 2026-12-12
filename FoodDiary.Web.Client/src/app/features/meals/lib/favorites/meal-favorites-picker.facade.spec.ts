import { describe } from 'vitest';

import { registerFavoritesPickerTests } from '../../../../../testing/favorites-picker.contract';
import type { FavoriteMeal } from '../../../../shared/models/meal.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealFavoritesPickerFacade } from './meal-favorites-picker.facade';

describe('MealFavoritesPickerFacade', () => {
    registerFavoritesPickerTests<FavoriteMeal>(MealFavoritesPickerFacade, FavoriteMealService, entityId<'favorite-meal'>('unknown'));
});
