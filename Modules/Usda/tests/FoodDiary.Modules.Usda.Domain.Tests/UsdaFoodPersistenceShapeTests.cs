using FoodDiary.Modules.Usda.Domain.Entities;

namespace FoodDiary.Modules.Usda.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class UsdaFoodPersistenceShapeTests {
    [Fact]
    public void Initialize_TrimsFoodAndCategoryNamesAndStartsWithNoNutrientsOrPortions() {
        var food = new UsdaFood {
            FdcId = 1,
            Description = " Apple ",
            FoodCategoryId = 10,
            FoodCategory = " Fruit ",
        };

        Assert.Multiple(
            () => Assert.Equal(1, food.FdcId),
            () => Assert.Equal("Apple", food.Description),
            () => Assert.Equal(10, food.FoodCategoryId),
            () => Assert.Equal("Fruit", food.FoodCategory),
            () => Assert.Empty(food.FoodNutrients),
            () => Assert.Empty(food.FoodPortions));
    }
}
