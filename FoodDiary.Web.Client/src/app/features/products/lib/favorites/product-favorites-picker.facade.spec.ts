import { describe } from 'vitest';

import { registerFavoritesPickerTests } from '../../../../../testing/favorites-picker.contract';
import type { FavoriteProduct } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteProductService } from '../../api/favorite-product.service';
import { ProductFavoritesPickerFacade } from './product-favorites-picker.facade';

describe('ProductFavoritesPickerFacade', () => {
    registerFavoritesPickerTests<FavoriteProduct>(
        ProductFavoritesPickerFacade,
        FavoriteProductService,
        entityId<'favorite-product'>('unknown'),
    );
});
