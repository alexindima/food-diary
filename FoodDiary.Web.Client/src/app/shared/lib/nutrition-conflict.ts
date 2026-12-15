export function nutritionConflictKey(code: string | undefined): string | undefined {
    if (code === 'Recipe.ServingConflict') {
        return 'NUTRITION_COMPLETENESS.SERVING_CHANGED';
    }
    return code === 'Product.MeasurementConflict' ? 'NUTRITION_COMPLETENESS.PRODUCT_CHANGED' : undefined;
}
