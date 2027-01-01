import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { MeasurementUnit, Product, ProductType, ProductVisibility } from '../../../../../shared/models/product.data';
import type { OpenFoodFactsProduct } from '../../../models/open-food-facts.data';

export type ProductFormValues = {
    name: string;
    barcode: string | null;
    brand: string | null;
    productType: ProductType;
    description: string | null;
    comment: string | null;
    imageUrl: ImageSelection | null;
    images?: ImageSelection[];
    baseAmount: number;
    defaultPortionAmount: number;
    baseUnit: MeasurementUnit;
    caloriesPerBase: number | null;
    proteinsPerBase: number | null;
    fatsPerBase: number | null;
    carbsPerBase: number | null;
    fiberPerBase: number | null;
    alcoholPerBase: number | null;
    visibility: ProductVisibility;
    usdaFdcId: number | null;
};

export type NutritionMode = 'base' | 'portion';

export type ProductManageMode = 'page' | 'dialog';

export type ProductManagePrefill = {
    initialName?: string;
    copyFrom?: Product;
    barcode?: string | null;
    skipBarcodeLookup?: boolean;
    offProduct?: OpenFoodFactsProduct | null;
};
