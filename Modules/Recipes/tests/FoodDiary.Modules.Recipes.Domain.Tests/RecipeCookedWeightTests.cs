using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Recipes.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class RecipeCookedWeightTests {
    [Theory]
    [InlineData(0)]
    [InlineData(0.09)]
    [InlineData(1_000_001)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NaN)]
    public void InvalidCookedWeight_FailsCreationAndLeavesExistingRecipeUnchanged(double grams) {
        var recipe = Recipe.Create(UserId.New(), "Rice", 2, cookedWeightGrams: 800);

        Assert.Throws<ArgumentOutOfRangeException>(() => Recipe.Create(UserId.New(), "Rice", 2, cookedWeightGrams: grams));
        Assert.Throws<ArgumentOutOfRangeException>(() => recipe.SetCookedWeight(grams));
        Assert.Multiple(
            () => Assert.Equal(800, recipe.CookedWeightGrams),
            () => Assert.Null(recipe.ModifiedOnUtc));
    }

    [Fact]
    public void CookedWeight_TracksOnlyActualChanges() {
        var recipe = Recipe.Create(UserId.New(), "Rice", 2, cookedWeightGrams: 800);
        recipe.SetCookedWeight(800);
        Assert.Null(recipe.ModifiedOnUtc);

        recipe.SetCookedWeight(grams: null);

        Assert.Multiple(
            () => Assert.Null(recipe.CookedWeightGrams),
            () => Assert.NotNull(recipe.ModifiedOnUtc),
            () => Assert.Equal(2, recipe.Servings));
    }

    [Fact]
    public void IngredientGroup_RequiresPrivateRecipeUntilItsInstructionIsSet() {
        var recipe = Recipe.Create(UserId.New(), "Rice", 2, visibility: Visibility.Private);
        RecipeStep group = recipe.AddIngredientGroup();
        group.AddTextIngredient("Rice", "One cup");
        Assert.Throws<InvalidOperationException>(() => recipe.AddIngredientGroup());
        Assert.Throws<InvalidOperationException>(() => recipe.ChangeVisibility(Visibility.Public));
        Assert.Throws<InvalidOperationException>(() => recipe.Update(new RecipeUpdate(Name: "Published", Visibility: Visibility.Public)));
        Assert.Multiple(
            () => Assert.Equal("Rice", recipe.Name),
            () => Assert.Equal(Visibility.Private, recipe.Visibility));

        group.Update("Boil");
        recipe.ChangeVisibility(Visibility.Public);
        Assert.Multiple(
            () => Assert.Equal(Visibility.Public, recipe.Visibility),
            () => Assert.Equal("Boil", group.Instruction),
            () => Assert.Single(group.Ingredients));
    }
}
