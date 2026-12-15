namespace FoodDiary.Modules.Products.Domain.Contracts.Enums;

public static class ProductNutrientFields {
    public const ProductNutrient All = ProductNutrient.Calories | ProductNutrient.Proteins | ProductNutrient.Fats |
        ProductNutrient.Carbs | ProductNutrient.Fiber | ProductNutrient.Alcohol;

    private static readonly Dictionary<string, ProductNutrient> Fields = new(StringComparer.Ordinal) {
        ["caloriesPerBase"] = ProductNutrient.Calories,
        ["proteinsPerBase"] = ProductNutrient.Proteins,
        ["fatsPerBase"] = ProductNutrient.Fats,
        ["carbsPerBase"] = ProductNutrient.Carbs,
        ["fiberPerBase"] = ProductNutrient.Fiber,
        ["alcoholPerBase"] = ProductNutrient.Alcohol,
    };

    public static bool TryGetNutrient(string field, out ProductNutrient nutrient) =>
        Fields.TryGetValue(field, out nutrient);

    public static IReadOnlyList<string>? Format(ProductNutrient unknown) =>
        unknown == ProductNutrient.None ? null : [.. Fields.Where(field => unknown.HasFlag(field.Value)).Select(field => field.Key)];
}
