using FoodDiary.Modules.Products.FoodQuality.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;

namespace FoodDiary.Modules.Products.Domain.Tests.ValueObjects;

[ExcludeFromCodeCoverage]
public class FoodQualityScoreTests {
    [Fact]
    public void CalculateIfComplete_DistinguishesIncompleteDataFromZeroAndHiddenType() {
        Assert.Multiple(
            () => Assert.Null(FoodQualityScore.CalculateIfComplete(100, 3, 1, 20, 3, alcoholPerBase: null, ProductType.Vegetable)),
            () => Assert.Equal(50, FoodQualityScore.CalculateIfComplete(0, 0, 0, 0, 0, 0, productType: null)?.Score),
            () => Assert.Equal(57, FoodQualityScore.CalculateIfComplete(100, 3, 1, 20, 3, 0, productType: null)?.Score),
            () => Assert.Equal(72, FoodQualityScore.CalculateIfComplete(100, 3, 1, 20, 3, 0, ProductType.Vegetable)?.Score));
    }

    [Theory]
    [InlineData(19.996)]
    [InlineData(20)]
    [InlineData(20.004)]
    [InlineData(30)]
    [InlineData(40)]
    public void MacroBalance_WithSaturatedProteinDensity_NeverExceedsFifteenPoints(double protein) {
        // 25 for protein density, 18.33 for energy density and 15 for macro balance.
        var score = FoodQualityScore.Calculate(200, protein, 0, 40 - protein, 0, 0);

        Assert.Equal(58, score.Score);
        Assert.Equal(FoodQualityGrade.Yellow, score.Grade);
    }

    // --- FoodQualityScore ---

    [Fact]
    public void FoodQualityScore_Calculate_WithZeroCalories_ReturnsYellow50() {
        var result = FoodQualityScore.Calculate(0, 0, 0, 0, 0, 0);

        Assert.Equal(50, result.Score);
        Assert.Equal(FoodQualityGrade.Yellow, result.Grade);
    }

    [Fact]
    public void FoodQualityScore_Calculate_HighProteinLowCalDensity_ReturnsHighScore() {
        // High protein, high fiber, low calorie density = healthy food
        var result = FoodQualityScore.Calculate(
            caloriesPerBase: 50, proteinsPerBase: 10, fatsPerBase: 1,
            carbsPerBase: 5, fiberPerBase: 5, alcoholPerBase: 0,
            productType: ProductType.Vegetable);

        Assert.True(result.Score >= 67);
        Assert.Equal(FoodQualityGrade.Green, result.Grade);
    }

    [Fact]
    public void FoodQualityScore_Calculate_HighCalDensityWithAlcohol_ReturnsLowScore() {
        var result = FoodQualityScore.Calculate(
            caloriesPerBase: 500, proteinsPerBase: 0, fatsPerBase: 0,
            carbsPerBase: 10, fiberPerBase: 0, alcoholPerBase: 50,
            productType: ProductType.Beverage);

        Assert.True(result.Score < 34);
        Assert.Equal(FoodQualityGrade.Red, result.Grade);
    }

    [Fact]
    public void FoodQualityScore_Calculate_VegetableModifier_IncreasesScore() {
        var withoutType = FoodQualityScore.Calculate(100, 5, 2, 10, 3, 0, ProductType.Unknown);
        var withVegetable = FoodQualityScore.Calculate(100, 5, 2, 10, 3, 0, ProductType.Vegetable);

        Assert.True(withVegetable.Score > withoutType.Score);
    }

    [Fact]
    public void FoodQualityScore_Calculate_DessertModifier_DecreasesScore() {
        var withoutType = FoodQualityScore.Calculate(300, 5, 10, 40, 1, 0, ProductType.Unknown);
        var withDessert = FoodQualityScore.Calculate(300, 5, 10, 40, 1, 0, ProductType.Dessert);

        Assert.True(withDessert.Score < withoutType.Score);
    }

    [Theory]
    [InlineData(ProductType.Fruit)]
    [InlineData(ProductType.Seafood)]
    [InlineData(ProductType.Meat)]
    [InlineData(ProductType.Dairy)]
    [InlineData(ProductType.Grain)]
    public void FoodQualityScore_Calculate_PositiveProductTypeModifiers_IncreaseScore(ProductType productType) {
        var withoutType = FoodQualityScore.Calculate(180, 8, 4, 20, 3, 0, ProductType.Unknown);
        var withType = FoodQualityScore.Calculate(180, 8, 4, 20, 3, 0, productType);

        Assert.True(withType.Score > withoutType.Score);
    }

    [Theory]
    [InlineData(ProductType.Cheese)]
    [InlineData(ProductType.Beverage)]
    public void FoodQualityScore_Calculate_NegativeProductTypeModifiers_DecreaseScore(ProductType productType) {
        var withoutType = FoodQualityScore.Calculate(180, 8, 4, 20, 3, 0, ProductType.Unknown);
        var withType = FoodQualityScore.Calculate(180, 8, 4, 20, 3, 0, productType);

        Assert.True(withType.Score < withoutType.Score);
    }

    [Fact]
    public void FoodQualityScore_Calculate_ScoreIsClampedTo0_100() {
        var result = FoodQualityScore.Calculate(
            caloriesPerBase: 10, proteinsPerBase: 50, fatsPerBase: 0,
            carbsPerBase: 0, fiberPerBase: 50, alcoholPerBase: 0,
            productType: ProductType.Vegetable);

        Assert.InRange(result.Score, 0, 100);
    }

}
