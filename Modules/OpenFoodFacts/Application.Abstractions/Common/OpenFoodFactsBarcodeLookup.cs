using FoodDiary.Modules.OpenFoodFacts.Contracts.Models;

namespace FoodDiary.Modules.OpenFoodFacts.Application.Abstractions.Common;

public readonly record struct OpenFoodFactsBarcodeLookup {
    private OpenFoodFactsBarcodeLookup(OpenFoodFactsProductModel? product) {
        IsAvailable = true;
        Product = product;
    }

    public bool IsAvailable { get; }
    public OpenFoodFactsProductModel? Product { get; }

    public static OpenFoodFactsBarcodeLookup Found(OpenFoodFactsProductModel product) {
        ArgumentNullException.ThrowIfNull(product);
        return new OpenFoodFactsBarcodeLookup(product);
    }

    public static OpenFoodFactsBarcodeLookup NotFound => new(product: null);
    public static OpenFoodFactsBarcodeLookup Unavailable => default;
}
