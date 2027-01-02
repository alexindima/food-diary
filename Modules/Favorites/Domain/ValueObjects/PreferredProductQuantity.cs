using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;

namespace FoodDiary.Modules.Favorites.Domain.ValueObjects;

public sealed record PreferredProductQuantity {
    public double Value { get; }
    private PreferredProductQuantity(double value) => Value = value;

    public static PreferredProductQuantity FromAmount(double value) {
        return new PreferredProductQuantity(ProductUnitQuantity.FromUnits(value).Value);
    }
}
