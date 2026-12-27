using FluentValidation.Results;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Commands.UpdateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Fact]
    public async Task GenerateShoppingList_AtCapacity_AllowsFullUpdate() {
        MealPlan plan = CreatePlanWithTextIngredients(ShoppingList.MaximumItemCount);
        Result<ShoppingListModel> result = await GenerateAsync(plan, new RecordingShoppingListRepository());

        ResultAssert.Success(result);
        ShoppingListModel list = result.Value;
        Assert.Equal(ShoppingList.MaximumItemCount, list.Items.Count);
        ShoppingListItemInput[] items = [.. list.Items.Select(item => new ShoppingListItemInput(
            item.Id, item.ProductId, item.Name, item.Amount, item.Unit, item.Category, item.Aisle, item.Note,
            item.IsChecked, item.CheckedOnUtc, item.SortOrder))];
        var command = new UpdateShoppingListCommand(Guid.NewGuid(), list.Id, list.Name, items, list.Revision);
        ValidationResult validation = await new UpdateShoppingListCommandValidator().ValidateAsync(command, CancellationToken.None);

        Assert.Empty(validation.Errors);
    }

    [Fact]
    public async Task GenerateShoppingList_WhenTextRowsExceedLimit_RejectsWithoutSavingAPartialList() {
        MealPlan plan = CreatePlanWithTextIngredients(ShoppingList.MaximumItemCount + 1);
        var repository = new RecordingShoppingListRepository();

        Result<ShoppingListModel> result = await GenerateAsync(plan, repository);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Null(repository.Added);
    }

    [Fact]
    public async Task GenerateShoppingList_WhenProductFollowsFullTextList_RejectsWithoutSavingAPartialList() {
        MealPlan plan = CreatePlanWithTextIngredients(ShoppingList.MaximumItemCount);
        MealPlan productPlan = CreatePlanWithIngredient("Soup", 4);
        MealPlanMeal productMeal = Assert.Single(Assert.Single(productPlan.Days).Meals);
        Assert.Single(plan.Days).AddMeal(MealType.Dinner, productMeal.RecipeId).SetRecipeSnapshot(productMeal.RecipeSnapshot);
        var repository = new RecordingShoppingListRepository();

        Result<ShoppingListModel> result = await GenerateAsync(plan, repository);

        ResultAssert.Failure(result);
        Assert.Equal("Validation.Invalid", result.Error.Code);
        Assert.Null(repository.Added);
    }

    [Fact]
    public async Task GenerateShoppingList_CountsProductGroupsInsteadOfSources() {
        const int count = ShoppingList.MaximumItemCount + 1;
        MealPlan plan = CreatePlanWithIngredient("Salt", [.. Enumerable.Repeat(4d, count)]);

        Result<ShoppingListModel> result = await GenerateAsync(plan, new RecordingShoppingListRepository());

        ResultAssert.Success(result);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Equal(count, item.Sources.Count);
        Assert.Equal(count, item.Amount);
    }

    [Fact]
    public async Task GenerateShoppingList_RepeatedRecipeOverWorkLimit_FailsEvenWhenAllRowsGroupIntoOneItem() {
        const int rows = (MealPlanIngredientBudget.MaximumIngredientUses / 2) + 1;
        MealPlan plan = CreatePlanWithIngredient("Salt", [.. Enumerable.Repeat(4d, rows)]);
        MealPlanDay day = Assert.Single(plan.Days);
        MealPlanMeal first = Assert.Single(day.Meals);
        day.AddMeal(MealType.Dinner, first.RecipeId).SetRecipeSnapshot(first.RecipeSnapshot);
        var repository = new RecordingShoppingListRepository();

        Result<ShoppingListModel> result = await GenerateAsync(plan, repository);

        ResultAssert.Failure(result, "MealPlan.TooManyIngredientUses");
        Assert.Null(repository.Added);
    }

    private static MealPlan CreatePlanWithTextIngredients(int count) {
        var plan = MealPlan.CreateCurated("Weekly", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var id = RecipeId.New();
        var text = new MealPlanRecipeIngredientSnapshot(ProductId: null, 0, "Salt", BaseUnit: null, Category: null) {
            IsText = true,
            AmountText = "1 spoon",
        };
        var recipe = new MealPlanRecipeSnapshot(id, "Dish", 1, [.. Enumerable.Repeat(text, count)]);
        plan.AddDay(1).AddMeal(MealType.Lunch, id).SetRecipeSnapshot(recipe);
        return plan;
    }
}
