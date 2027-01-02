using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Favorites.Domain.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Favorites.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class PreferredProductQuantityTests {
    [Fact]
    public void PreferredQuantity_RetainsMaximumAndUpdatesRevisionForTheSameQuantity() {
        var favorite = FavoriteProduct.CreateWithPreferredQuantity(UserId.New(), ProductId.New(), quantity: PreferredProductQuantity.FromAmount(1_000_000));
        Assert.Equal(1_000_000, favorite.PreferredPortionAmount);
        favorite.UpdatePreferredQuantity(PreferredProductQuantity.FromAmount(1_000_000), 2);
        Assert.Equal(2, favorite.PreferredMeasurementRevision);
        favorite.UpdatePreferredQuantity(quantity: null);
        Assert.Null(favorite.PreferredMeasurementRevision);
        Assert.Null(favorite.PreferredPortionAmount);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1_000_001)]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    public void PreferredQuantity_RejectsInvalidValues(double value) => Assert.Throws<ArgumentOutOfRangeException>(() => PreferredProductQuantity.FromAmount(value));

}
