using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Theory]
    [InlineData(128)]
    [InlineData(129)]
    [InlineData(256)]
    public async Task GenerateShoppingList_FitsOnlyTheDerivedNameAndPreservesSmallPortions(int length) {
        string name = new('a', length);
        MealPlan plan = CreatePlanWithIngredient(name, 0.1);
        Result<ShoppingListModel> result = await GenerateAsync(plan, new RecordingShoppingListRepository());

        ResultAssert.Success(result);
        Assert.Equal(length <= 128 ? name : name[..127] + "…", result.Value.Name);
        Assert.Equal(name, plan.Name);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Equal(0.025, item.Amount);
        Assert.Equal(0.025, Assert.Single(item.Sources).Amount);
    }

    [Fact]
    public async Task GenerateShoppingList_UsesWholeTextElementsAndKeepsTinySourcesOfRoundedTotal() {
        string prefix = new('a', 126);
        MealPlan plan = CreatePlanWithIngredient(prefix + "🥗 plan", 0.1, 4.9);
        Result<ShoppingListModel> result = await GenerateAsync(plan, new RecordingShoppingListRepository());

        ResultAssert.Success(result);
        Assert.Equal(prefix + "…", result.Value.Name);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Equal(1.2, item.Amount);
        Assert.Equal(new[] { 0.025, 1.2 }, item.Sources.Select(source => source.Amount).Order());
    }

    [Fact]
    public async Task GenerateShoppingList_WhenAggregateExceedsTheLimit_ReturnsValidationWithoutSaving() {
        MealPlan plan = CreatePlanWithIngredient("Large plan", ShoppingQuantity.MaximumAmount);
        MealPlanMeal meal = Assert.Single(Assert.Single(plan.Days).Meals);
        plan.AddDay(2).AddMeal(MealType.Dinner, meal.RecipeId, 4).SetRecipeSnapshot(meal.RecipeSnapshot);
        var repository = new RecordingShoppingListRepository();

        Result<ShoppingListModel> result = await GenerateAsync(plan, repository);

        ResultAssert.Failure(result);
        Assert.Equal(ShoppingListErrors.InvalidGeneratedQuantity, result.Error);
        Assert.Null(repository.Added);
    }

    [Theory]
    [InlineData(500_000.02, true)]
    [InlineData(500_000.03, false)]
    public async Task GenerateShoppingList_UsesTheCatalogRoundedTotalAcrossDifferentServingSizes(double grams, bool fits) {
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 2, [new(ProductId: null, grams, "Salt", MeasurementUnit.G, Category: null)]);
        MealPlanDay day = plan.AddDay(1);
        day.AddMeal(MealType.Lunch, recipe.Id, servings: 1).SetRecipeSnapshot(recipe);
        day.AddMeal(MealType.Dinner, recipe.Id, servings: 3).SetRecipeSnapshot(recipe);
        var repository = new RecordingShoppingListRepository();

        Result<ShoppingListModel> result = await GenerateAsync(plan, repository);

        if (fits) {
            ShoppingListItemModel item = Assert.Single(ResultAssert.Success(result).Items);
            Assert.Equal(ShoppingQuantity.MaximumAmount, item.Amount);
            Assert.Equal(2, item.Sources.Count);
        } else {
            ResultAssert.Failure(result, "ShoppingList.InvalidGeneratedQuantity");
            Assert.Null(repository.Added);
        }
    }

    private static MealPlan CreatePlanWithIngredient(string name, params double[] amounts) {
        var plan = MealPlan.CreateCurated(name, description: null, DietType.Balanced, 2, targetCaloriesPerDay: null);
        var id = RecipeId.New();
        var product = ProductId.New();
        var recipe = new MealPlanRecipeSnapshot(id, "Salted dish", 4, [.. amounts.Select(amount =>
            new MealPlanRecipeIngredientSnapshot(product, amount, "Salt", MeasurementUnit.G, Category: null))]);
        plan.AddDay(1).AddMeal(MealType.Lunch, id).SetRecipeSnapshot(recipe);
        return plan;
    }

    private static Task<Result<ShoppingListModel>> GenerateAsync(MealPlan plan, RecordingShoppingListRepository repository) {
        var handler = new GenerateShoppingListCommandHandler(new StubMealPlanRepository(plan),
            repository, CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        return handler.Handle(new GenerateShoppingListCommand(UserId.New().Value, plan.Id.Value), CancellationToken.None);
    }
}
