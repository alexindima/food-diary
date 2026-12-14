using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Application.Abstractions.Common;
using FoodDiary.Modules.Recipes.Application.Commands.DuplicateRecipe;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Recipes.Application.Tests.CentralRelocated;

public partial class RecipesFeatureTests {
    [Fact]
    public async Task DuplicateRecipe_WithPublishedPrivateProduct_KeepsTextAndMarksAutomaticTotalsPartial() {
        var owner = User.Create("recipe-owner@example.com", "hash");
        var caller = User.Create("recipe-reader@example.com", "hash");
        var original = Recipe.Create(owner.Id, "Grain bowl", 1, visibility: Visibility.Public);
        RecipeStep step = original.AddStep(1, "Mix");
        var grain = new RecipeIngredientProductSnapshot(
            ProductId.New(), "Grain", MeasurementUnit.G, 100, 200, 0, 0, 0, 0, 0, Visibility.Public);
        var sauce = new RecipeIngredientProductSnapshot(
            ProductId.New(), "Hidden", MeasurementUnit.G, 100, 150, 0, 0, 0, 0, 0, Visibility.Private) {
            OwnerUserId = owner.Id.Value,
        };
        RecipeIngredient visible = step.AddProductIngredient(grain.Id, ProductUnitQuantity.FromUnits(100));
        visible.SetProductSnapshot(grain);
        visible.SetPublicDescription("Whole grain", "g");
        RecipeIngredient hidden = step.AddProductIngredient(sauce.Id, ProductUnitQuantity.FromUnits(100));
        hidden.SetProductSnapshot(sauce);
        hidden.SetPublicDescription("Sauce", "g");
        original.EnableAutoNutrition();
        original.ApplyComputedNutrition(350, 0, 0, 0, 0, 0);
        IRecipeRepository repository = Substitute.For<IRecipeRepository>();
        repository.GetByIdAsync(original.Id, caller.Id, includeSteps: true, cancellationToken: CancellationToken.None)
            .Returns(original);
        Recipe? persisted = null;
        repository.AddAsync(Arg.Any<Recipe>(), Arg.Any<CancellationToken>()).Returns(call => {
            Recipe added = call.Arg<Recipe>();
            persisted = added;
            added.Steps.Single().Ingredients.Single(item => item.ProductId == grain.Id).SetProductSnapshot(grain);
            return added;
        });
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository, new StubUserRepository(caller));

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(caller.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(persisted);
        Assert.Equal(200, result.Value.TotalCalories);
        Assert.Equal(1, result.Value.MissingIngredientCount);
        Assert.Collection(Assert.Single(persisted.Steps).Ingredients,
            linked => {
                Assert.Equal(grain.Id, linked.ProductId);
                Assert.Equal("Whole grain", linked.PublicName);
                Assert.Equal("g", linked.PublicUnit);
            },
            text => {
                Assert.Null(text.ProductId);
                Assert.Null(text.ProductSnapshot);
                Assert.Equal("Sauce", text.TextName);
                Assert.Equal("100 g", text.AmountText);
            });
        await repository.Received(1).UpdateNutritionAsync(persisted, CancellationToken.None);
    }

    [Fact]
    public async Task DuplicateRecipe_WithLongPublicUnit_PreservesOriginalUnitAndFitsAmountAtTextBoundary() {
        var owner = User.Create("recipe-owner@example.com", "hash");
        var caller = User.Create("recipe-reader@example.com", "hash");
        var original = Recipe.Create(owner.Id, "Cake", 1, visibility: Visibility.Public);
        RecipeStep step = original.AddStep(1, "Mix");
        string prefix = new('a', RecipeIngredient.AmountTextMaxLength - 4);
        string unit = prefix + "🥄🥄";
        step.AddProductIngredient(ProductId.New(), ProductUnitQuantity.FromUnits(1))
            .SetPublicDescription("Cream", unit);
        step.AddProductIngredient(ProductId.New(), ProductUnitQuantity.FromUnits(2))
            .SetPublicDescription("Eggs", unit: null);
        original.SetManualNutrition(250, 20, 8, 30, 5, 1);
        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository, new StubUserRepository(caller));

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(caller.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.LastAddedRecipe);
        Assert.Collection(Assert.Single(repository.LastAddedRecipe.Steps).Ingredients,
            first => {
                Assert.Equal(unit, first.PublicUnit);
                Assert.Equal($"1 {prefix}…", first.AmountText);
            },
            second => Assert.Equal("2", second.AmountText));
    }

    [Fact]
    public async Task DuplicateRecipe_WithUnavailableNestedRecipe_UsesPublishedFractionAndKeepsManualTotals() {
        var owner = User.Create("recipe-owner@example.com", "hash");
        var caller = User.Create("recipe-reader@example.com", "hash");
        var original = Recipe.Create(owner.Id, "Cake", 1, visibility: Visibility.Public);
        RecipeIngredient ingredient = original.AddStep(1, "Mix")
            .AddNestedRecipeIngredient(RecipeId.New(), RecipeServingQuantity.FromServings(0.25));
        ingredient.SetPublicDescription("Cream", "serving");
        original.SetManualNutrition(250, 20, 8, 30, 5, 1);
        var repository = new SingleRecipeRepository(original);
        DuplicateRecipeCommandHandler handler = DuplicateRecipeHandler(repository, new StubUserRepository(caller));

        Result<RecipeModel> result = await handler.Handle(
            new DuplicateRecipeCommand(caller.Id.Value, original.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(250, result.Value.TotalCalories);
        Assert.Equal(0, result.Value.MissingIngredientCount);
        Assert.NotNull(repository.LastAddedRecipe);
        RecipeIngredient copy = Assert.Single(Assert.Single(repository.LastAddedRecipe.Steps).Ingredients);
        Assert.Null(copy.NestedRecipeId);
        Assert.Equal("Cream", copy.TextName);
        Assert.Equal("0.25 serving", copy.AmountText);
    }
}
