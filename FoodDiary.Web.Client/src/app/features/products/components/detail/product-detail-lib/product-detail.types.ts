import type { Product } from '../../../../../shared/models/product.data';

export class ProductDetailActionResult {
    public constructor(
        public id: string,
        public action: ProductDetailAction,
        public favoriteChanged = false,
        public copyFrom?: Product,
    ) {}
}

export type ProductDetailAction = 'Edit' | 'Delete' | 'Duplicate' | 'FavoriteChanged';

export type ProductDetailTab = 'summary' | 'nutrients';
