using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Theory]
    [InlineData(null, null, true, "MealPlan.RecipeUnavailable")]
    [InlineData(1, 1, true, "MealPlan.RecipeUnavailable")]
    [InlineData(null, null, false, "MealPlan.NoIngredients")]
    [InlineData(1, 1, false, "MealPlan.NoIngredients")]
    public async Task Shopping_RejectsIncompleteAndEmptyListsBeforeCreation(
        int? first, int? count, bool hidden, string code) {
        var owner = UserId.New();
        var plan = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Rice", 1, hidden
            ? [new MealPlanRecipeIngredientSnapshot(ProductId.New(), 100, "Rice", MeasurementUnit.G, Category: null)]
            : []);
        MealPlanDay day = plan.AddDay(1);
        day.AddMeal(MealType.Lunch, recipe.Id, 1).SetRecipeSnapshot(recipe);
        var repository = new StubMealPlanRepository(plan);
        // Viewer projections omit hidden meal details, unlike generation's private aggregate.
        MealPlanReadModel model = (await repository.GetReadModelByIdAsync(plan.Id, owner))!;
        if (hidden) {
            day.AddMeal(MealType.Breakfast, RecipeId.New(), 1);
            model = model with { Days = [Assert.Single(model.Days) with { HasUnavailableMeals = true }] };
        }
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();
        reader.GetReadModelByIdAsync(plan.Id, owner, Arg.Any<CancellationToken>()).Returns(model);
        reader.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), owner, Arg.Any<CancellationToken>())
            .Returns(new Dictionary<RecipeId, MealPlanRecipeSnapshot> { [recipe.Id] = recipe });
        var lists = new RecordingShoppingListRepository();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var preview = new PreviewShoppingListQueryHandler(reader, access, new TestReadSnapshot());
        var generate = new GenerateShoppingListCommandHandler(repository, lists, access, new InlineCatalogTransaction());

        ResultAssert.Failure(await preview.Handle(
            new PreviewShoppingListQuery(owner.Value, plan.Id.Value, first, count), CancellationToken.None), code);
        ResultAssert.Failure(await generate.Handle(
            new GenerateShoppingListCommand(owner.Value, plan.Id.Value, first, count), CancellationToken.None), code);
        Assert.Null(lists.Added);
    }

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
    public async Task PreviewShoppingList_MergesSelectedProductsAfterScaledRecipeIngredientsAsync() {
        var owner = UserId.New();
        var planId = MealPlanId.New();
        var oats = new MealPlanProductSnapshot(ProductId.New(), "Rolled oats", Category: null, MeasurementUnit.G, 100, 1, 320, 10, 5, 60);
        var milk = new MealPlanProductSnapshot(ProductId.New(), "Milk", Category: null, MeasurementUnit.Ml, 100, 1, 60, 3, 3, 5);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Porridge", 2, [
            new MealPlanRecipeIngredientSnapshot(oats.Id, 150, "Oats", MeasurementUnit.G, Category: null),
        ]);
        var excluded = new MealPlanDayReadModel(Guid.NewGuid(), 1, []) {
            Products = [new MealPlanProductReadModel(Guid.NewGuid(), "Lunch", 500, milk)],
        };
        var selected = new MealPlanDayReadModel(Guid.NewGuid(), 2, [
            new MealPlanMealReadModel(Guid.NewGuid(), "Breakfast", recipe.Id.Value, recipe.Name, 1, 2,
                recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs),
        ]) {
            Products = [
                new MealPlanProductReadModel(Guid.NewGuid(), "Lunch", 125, milk),
                new MealPlanProductReadModel(Guid.NewGuid(), "Snack", 25, oats),
            ],
        };
        var model = new MealPlanReadModel(planId.Value, owner.Value, "Plan", Description: null, "Balanced", 2,
            TargetCaloriesPerDay: null, IsCurated: false, [excluded, selected]);
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();
        reader.GetReadModelByIdAsync(planId, owner, Arg.Any<CancellationToken>()).Returns(model);
        reader.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), owner, Arg.Any<CancellationToken>())
            .Returns(new Dictionary<RecipeId, MealPlanRecipeSnapshot> { [recipe.Id] = recipe });
        var preview = new PreviewShoppingListQueryHandler(reader, CreateCurrentUserAccessService(), new TestReadSnapshot());

        IReadOnlyList<PlannedIngredientModel> items = ResultAssert.Success(await preview.Handle(
            new PreviewShoppingListQuery(owner.Value, planId.Value, 2, 1), CancellationToken.None));

        Assert.Collection(items,
            first => Assert.Equal(new PlannedIngredientModel("Oats", 100, "G", Note: null), first),
            second => Assert.Equal(new PlannedIngredientModel("Milk", 125, "Ml", Note: null), second));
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
