using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Mappings;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Application.Tests.Nutrition;

[ExcludeFromCodeCoverage]
public sealed class NutritionMappingCompatibilityTests {
    [Theory]
    [InlineData(0, 0, 50, "yellow")]
    [InlineData(100, 0.1, 26, "red")]
    [InlineData(100, 0.3, 26, "red")]
    public void RecipesMappings_PreserveSharedQuality(double calories, double fiber, int expectedScore, string expectedGrade) {
        var userId = UserId.New();
        var recipe = Recipe.Create(userId, "Quality sample", 1);
        recipe.SetManualNutrition(calories, 0, 0, 0, fiber, 0);

        RecipeModel recipeModel = recipe.ToModel(0, isOwnedByCurrentUser: true);

        Assert.Multiple(
            () => Assert.Equal(expectedScore, recipeModel.QualityScore),
            () => Assert.Equal(expectedGrade, recipeModel.QualityGrade));
    }

    [Fact]
    public void ServingRevision_UsesCookedWeightEvenWithUnmeasurableIngredientsAndResetsOnClear() {
        var owner = UserId.New();
        var recipe = Recipe.Create(owner, "Stew", servings: 2, cookedWeightGrams: 330.5);
        recipe.SetManualNutrition(500, 10, 20, 70, 0, 0);
        RecipeStep step = recipe.AddStep(1, "Mix");
        step.AddTextIngredient("Salt", "A pinch");
        string measured = recipe.GetServingRevision(owner);
        string original = recipe.GetEditRevision();
        Assert.Multiple(
            () => Assert.Equal(measured, recipe.ToModel(0, isOwnedByCurrentUser: true).ServingRevision),
            () => Assert.Equal(measured, TestRecipeOverview.From(recipe, owner).ServingRevision));

        recipe.SetCookedWeight(250);
        Assert.NotEqual(measured, recipe.GetServingRevision(owner), StringComparer.Ordinal);
        Assert.NotEqual(original, recipe.GetEditRevision(), StringComparer.Ordinal);
        recipe.SetCookedWeight(grams: null);
        string unmeasured = recipe.GetServingRevision(owner);
        Assert.NotEqual(measured, unmeasured, StringComparer.Ordinal);
        Assert.Equal(unmeasured, TestRecipeOverview.From(recipe, owner).ServingRevision);
        recipe.SetCookedWeight(330.5);
        Assert.Equal(measured, recipe.GetServingRevision(owner));
    }

    [Fact]
    public void ServingRevision_RequiresCompleteGramMassAndIgnoresUnrelatedEdits() {
        var owner = UserId.New();
        var recipe = Recipe.Create(owner, "Soup", servings: 4);
        recipe.SetManualNutrition(600, 0, 0, 0, 0, 0);
        RecipeStep step = recipe.AddStep(1, "Mix");
        var productId = ProductId.New();
        var water = new RecipeIngredientProductSnapshot(productId, "Water", MeasurementUnit.G, 100,
            0, 0, 0, 0, 0, 0, Visibility.Public);
        step.AddProductIngredient(productId, ProductUnitQuantity.FromUnits(400.25)).SetProductSnapshot(water);
        string? revision = recipe.ToModel(0, isOwnedByCurrentUser: true).ServingRevision;
        Assert.NotNull(revision);
        Assert.Equal(revision, recipe.GetServingRevision(owner));
        Assert.Equal(revision, TestRecipeOverview.From(recipe, owner).ServingRevision);

        // Usage and an instruction with no ingredients cannot change the mass or nutrition.
        RecipeStep next = recipe.AddStep(2, "Serve");
        Assert.Equal(revision, recipe.ToModel(10, isOwnedByCurrentUser: true).ServingRevision);
        RecipeIngredient extra = next.AddProductIngredient(productId, ProductUnitQuantity.FromUnits(0.25));
        string? unknown = recipe.ToModel(0, isOwnedByCurrentUser: true).ServingRevision;
        Assert.NotEqual(revision, unknown, StringComparer.Ordinal);
        foreach (MeasurementUnit unit in new[] { MeasurementUnit.Ml, MeasurementUnit.Pcs }) {
            extra.SetProductSnapshot(water with { BaseUnit = unit });
            Assert.Equal(unknown, recipe.ToModel(0, isOwnedByCurrentUser: true).ServingRevision);
            Assert.Equal(unknown, TestRecipeOverview.From(recipe, owner).ServingRevision);
        }

        extra.SetProductSnapshot(water);
        string? measured = recipe.ToModel(0, isOwnedByCurrentUser: true).ServingRevision;
        Assert.NotEqual(unknown, measured, StringComparer.Ordinal);
        Assert.NotEqual(revision, measured, StringComparer.Ordinal);
        Assert.Equal(measured, TestRecipeOverview.From(recipe, owner).ServingRevision);
    }
}
