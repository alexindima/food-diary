using FoodDiary.Modules.Recipes.Domain.Nutrition;

namespace FoodDiary.Modules.Recipes.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecipePortionPolicyTests {
    private static readonly RecipeServingBasis Serving = new() { Calories = 320, Protein = 20, Fat = 10, Carbs = 30 };
    private static readonly RecipePortionPolicy Budget = new(Calories: 480, MinimumProtein: 0, Protein: 30,
        Fat: 15, Carbs: 45, SnackCalories: 200);

    [Theory]
    [InlineData(30, 15, 45, 1.5, true, "protein")]
    [InlineData(25, 15, 45, 1.25, true, "protein")]
    [InlineData(20, 15, 45, 1, true, "standard")]
    [InlineData(10, 15, 45, 1, true, "standard")]
    [InlineData(0, 15, 45, 1, false, "standard")]
    [InlineData(31, 15, 45, 1, false, "standard")]
    [InlineData(30, 14, 45, 1, false, "standard")]
    [InlineData(25, 15, 37, 1, false, "standard")]
    [InlineData(30, 7.5, 45, 0.75, false, "macros")]
    [InlineData(10, 15, 15, 0.5, true, "macros")]
    public void Meal_PrefersOneUnlessAUsefulAdjustmentFitsAllBounds(
        double protein, double fat, double carbs, double expected, bool covers, string reason) {
        RecipePortionPolicy policy = Budget with { Protein = protein, Fat = fat, Carbs = carbs };
        RecipePortion result = Assert.Single(policy.Select<RecipeServingBasis>(snack: false).Compile()(Serving));
        Assert.Multiple(
            () => Assert.Equal(expected, result.Amount),
            () => Assert.Equal(covers, result.MeetsProtein),
            () => Assert.False(result.ExceedsMacros),
            () => Assert.Equal(reason, policy.Reason(Serving, result, snack: false)));
    }

    [Theory]
    [InlineData(0, 0, 0.5, "energy")]
    [InlineData(0, 14, 0.75, "energy")]
    [InlineData(0, 24, 1.25, "energy")]
    [InlineData(15, 21, 1.25, "minimum")]
    [InlineData(15, 26, 1.5, "minimum")]
    public void HardProteinFilterAppliesEvenWhenEveryCandidateExceedsFat(
        double fat, double minimumProtein, double expected, string reason) {
        RecipePortionPolicy policy = Budget with { Protein = 0, Fat = fat, MinimumProtein = minimumProtein };
        RecipePortion result = Assert.Single(policy.Select<RecipeServingBasis>(snack: false).Compile()(Serving));
        Assert.Multiple(
            () => Assert.Equal(expected, result.Amount),
            () => Assert.Equal(reason, policy.Reason(Serving, result, snack: false)));
    }

    [Theory]
    [InlineData(false, 160, 400, 0, 0.5, "calories")]
    [InlineData(true, 159.99, 160, 0, 0.25, "calories")]
    [InlineData(true, 480, 80, 5, 0.25, "snack")]
    [InlineData(true, 480, 240, 0, 0.75, "snack")]
    [InlineData(true, 480, 400, 0, 1d, "standard")]
    [InlineData(true, 480, 79.99, 0, null, null)]
    [InlineData(true, 480, 80, 5.01, null, null)]
    [InlineData(false, 159.99, 200, 0, null, null)]
    [InlineData(false, 480, 200, 31, null, null)]
    [InlineData(false, 0, 200, 0, null, null)]
    public void BoundariesRespectMealMinimumSnackCapAndExactUnroundedThresholds(
        bool snack, double calories, double cap, double minimumProtein, double? expected, string? reason) {
        RecipePortionPolicy policy = Budget with { Calories = calories, SnackCalories = cap, MinimumProtein = minimumProtein };
        RecipePortion? result = policy.Select<RecipeServingBasis>(snack).Compile()(Serving).SingleOrDefault();
        Assert.Multiple(
            () => Assert.Equal(expected, result?.Amount),
            () => Assert.Equal(reason, result is null ? null : policy.Reason(Serving, result, snack)));
    }
}
