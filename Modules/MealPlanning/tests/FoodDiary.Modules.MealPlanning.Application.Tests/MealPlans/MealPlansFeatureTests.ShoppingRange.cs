using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Theory]
    [InlineData(0, 1)]
    [InlineData(2, 2)]
    [InlineData(1, int.MaxValue)]
    [InlineData(int.MaxValue, 1)]
    [InlineData(null, 1)]
    [InlineData(1, null)]
    public async Task GenerateShoppingList_RejectsPartialOrOutOfBoundsRangesBeforeCreatingAList(int? first, int? count) {
        var owner = UserId.New();
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 2, targetCaloriesPerDay: null);
        var lists = new RecordingShoppingListRepository();
        var handler = new GenerateShoppingListCommandHandler(new StubMealPlanRepository(plan),
            lists, CreateCurrentUserAccessService(), new InlineCatalogTransaction());
        Result<ShoppingListModel> result = await handler.Handle(
            new GenerateShoppingListCommand(owner.Value, plan.Id.Value, first, count), CancellationToken.None);
        ResultAssert.Failure(result, "MealPlan.InvalidShoppingRange");
        Assert.Null(lists.Added);
    }

    [Fact]
    public async Task PreviewAndGeneration_AgreeOnSelectedServingsAndExcludeOtherDays() {
        var owner = UserId.New();
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 3, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Lunch", 2, [
            new MealPlanRecipeIngredientSnapshot(ProductId.New(), 250, "Rice", MeasurementUnit.G, Category: null),
        ]);
        plan.AddDay(1).AddMeal(MealType.Dinner, RecipeId.New(), 7);
        plan.AddDay(2).AddMeal(MealType.Lunch, recipe.Id, 1).SetRecipeSnapshot(recipe);
        plan.AddDay(3).AddMeal(MealType.Lunch, recipe.Id, 2).SetRecipeSnapshot(recipe);
        var repository = new StubMealPlanRepository(plan);
        var lists = new RecordingShoppingListRepository();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var generate = new GenerateShoppingListCommandHandler(repository, lists, access, new InlineCatalogTransaction());
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();
        MealPlanReadModel? model = await repository.GetReadModelByIdAsync(plan.Id, owner);
        reader.GetReadModelByIdAsync(plan.Id, owner, Arg.Any<CancellationToken>()).Returns(model);
        reader.GetRecipeSnapshotsAsync(Arg.Is<IReadOnlyCollection<RecipeId>>(ids => ids.Count == 1 && ids.Contains(recipe.Id)),
            owner, Arg.Any<CancellationToken>()).Returns(new Dictionary<RecipeId, MealPlanRecipeSnapshot> { [recipe.Id] = recipe });
        var preview = new PreviewShoppingListQueryHandler(reader, access, new TestReadSnapshot());

        Result<IReadOnlyList<PlannedIngredientModel>> projected = await preview.Handle(
            new PreviewShoppingListQuery(owner.Value, plan.Id.Value, 2, 2), CancellationToken.None);
        ResultAssert.Success(projected);
        PlannedIngredientModel ingredient = Assert.Single(projected.Value);
        Assert.Null(lists.Added);
        Result<ShoppingListModel> result = await generate.Handle(
            new GenerateShoppingListCommand(owner.Value, plan.Id.Value, 2, 2), CancellationToken.None);
        ResultAssert.Success(result);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Multiple(
            () => Assert.Equal(375, ingredient.Amount),
            () => Assert.Equal(ingredient.Amount, item.Amount),
            () => Assert.Equal(ingredient.Unit, item.Unit),
            () => Assert.Equal(ingredient.Name, item.Name),
            () => Assert.Equal([2, 3], item.Sources.Select(source => source.DayNumber).Order()));
    }
}
