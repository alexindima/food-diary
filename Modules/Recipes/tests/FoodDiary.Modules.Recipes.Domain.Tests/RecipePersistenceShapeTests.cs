using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecipePersistenceShapeTests {
    [Fact]
    public void ApplyComputedNutrition_PreservesRecipeDetailsAndKeepsManualOverridesUnset() {
        var owner = UserId.New();
        var recipe = Recipe.Create(owner, "Recipe", servings: 2, imageUrl: "https://img");

        recipe.ApplyComputedNutrition(calories: 200, proteins: 20, fats: 10, carbs: 30, fiber: 4, alcohol: 2);

        Assert.Multiple(
            () => Assert.Equal(owner, recipe.UserId),
            () => Assert.Equal("Recipe", recipe.Name),
            () => Assert.Equal("https://img", recipe.ImageUrl),
            () => Assert.Equal(2, recipe.Servings),
            () => Assert.True(recipe.IsNutritionAutoCalculated),
            () => Assert.Equal(200, recipe.TotalCalories),
            () => Assert.Equal(20, recipe.TotalProteins),
            () => Assert.Equal(10, recipe.TotalFats),
            () => Assert.Equal(30, recipe.TotalCarbs),
            () => Assert.Equal(4, recipe.TotalFiber),
            () => Assert.Equal(2, recipe.TotalAlcohol),
            () => Assert.Null(recipe.ManualCalories),
            () => Assert.Null(recipe.ManualProteins),
            () => Assert.Null(recipe.ManualFats),
            () => Assert.Null(recipe.ManualCarbs),
            () => Assert.Null(recipe.ManualFiber),
            () => Assert.Null(recipe.ManualAlcohol));
    }
}
