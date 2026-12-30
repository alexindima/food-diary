using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Services;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.GenerateShoppingList;

using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlanById;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Common;

using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public partial class MealPlansFeatureTests {
    private static ShoppingListReadModel ToReadModel(ShoppingList list) =>
        new(
            list.Id.Value,
            list.Name,
            list.CreatedOnUtc,
            [.. list.Items
                .OrderBy(item => item.SortOrder)
                .ThenBy(item => item.Id.Value)
                .Select(item => new ShoppingListItemReadModel(
                    item.Id.Value,
                    item.ShoppingListId.Value,
                    item.ProductId?.Value,
                    item.Name,
                    item.Amount,
                    item.Unit?.ToString(),
                    item.Category,
                    item.Aisle,
                    item.Note,
                    item.IsChecked,
                    item.CheckedOnUtc,
                    item.SortOrder,
                    [.. item.Sources
                        .OrderBy(source => source.DayNumber ?? int.MaxValue)
                        .ThenBy(source => source.Label, StringComparer.Ordinal)
                        .Select(source => new ShoppingListItemSourceReadModel(
                            source.Id.Value,
                            source.SourceType.ToString(),
                            source.MealPlanId?.Value,
                            source.MealPlanMealId?.Value,
                            source.RecipeId?.Value,
                            source.Label,
                            source.DayNumber,
                            source.MealType,
                            source.Amount,
                            source.Unit?.ToString()))]))]);

    private static ShoppingListSummaryReadModel ToSummaryReadModel(ShoppingList list) =>
        new(list.Id.Value, list.Name, list.CreatedOnUtc, list.Items.Count);

    [Fact]
    public async Task AdoptMealPlan_WhenPlanNotFound_ReturnsFailure() {
        var repo = new StubMealPlanRepository(plan: null);
        var handler = new AdoptMealPlanCommandHandler(repo, CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(
            new AdoptMealPlanCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AdoptMealPlan_WhenNotCurated_ReturnsFailure() {
        var userId = UserId.New();
        var plan = MealPlan.CreateForUser(userId, "My Plan", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        var repo = new StubMealPlanRepository(plan);
        var handler = new AdoptMealPlanCommandHandler(repo, CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(
            new AdoptMealPlanCommand(Guid.NewGuid(), plan.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AdoptMealPlan_WithNullUserId_ReturnsFailure() {
        var handler = new AdoptMealPlanCommandHandler(new StubMealPlanRepository(plan: null), CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(
            new AdoptMealPlanCommand(UserId: null, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
    }

    [Fact]
    public async Task AdoptMealPlan_WhenUserCannotAccess_ReturnsInvalidToken() {
        var handler = new AdoptMealPlanCommandHandler(
            new StubMealPlanRepository(plan: null),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(
            new AdoptMealPlanCommand(Guid.NewGuid(), Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task AdoptMealPlan_WithEmptyPlanId_ReturnsValidationFailure() {
        var handler = new AdoptMealPlanCommandHandler(
            new StubMealPlanRepository(plan: null),
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(
            new AdoptMealPlanCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("PlanId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GenerateShoppingList_WithCuratedPlan_AggregatesRecipeIngredients() {
        var userId = UserId.New();
        var product = Product.Create(
            userId,
            "Chicken breast",
            MeasurementUnit.G,
            100,
            defaultPortionAmount: null,
            caloriesPerBase: 165,
            proteinsPerBase: 31,
            fatsPerBase: 3.6,
            carbsPerBase: 0,
            fiberPerBase: 0,
            alcoholPerBase: 0,
            category: "Meat");
        var recipe = Recipe.Create(userId, "Chicken bowl", servings: 2);
        RecipeStep step = recipe.AddStep(1, "Cook chicken.");
        RecipeIngredient ingredient = step.AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(100));
        ingredient.SetProductSnapshot(new RecipeIngredientProductSnapshot(product.Id, product.Name, product.BaseUnit, product.BaseAmount, product.CaloriesPerBase, product.ProteinsPerBase, product.FatsPerBase, product.CarbsPerBase, product.FiberPerBase, product.AlcoholPerBase, product.Visibility, product.Category));
        step.AddProductIngredient(ProductId.New(), ProductUnitQuantity.FromUnits(50));

        var plan = MealPlan.CreateCurated("High protein", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        MealPlanDay day = plan.AddDay(1);
        MealPlanMeal lunch = day.AddMeal(MealType.Lunch, recipe.Id, servings: 3);
        MealPlanMeal dinner = day.AddMeal(MealType.Dinner, recipe.Id, servings: 1);
        lunch.SetRecipeSnapshot(ToRecipeSnapshot(recipe));
        dinner.SetRecipeSnapshot(ToRecipeSnapshot(recipe));

        var shoppingLists = new RecordingShoppingListRepository();
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan),
            shoppingLists,
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<ShoppingListModel> result = await handler.Handle(new GenerateShoppingListCommand(userId.Value, plan.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(shoppingLists.Added);
        Assert.Equal("High protein", result.Value.Name);
        ShoppingListItemModel item = Assert.Single(result.Value.Items);
        Assert.Equal(product.Id.Value, item.ProductId);
        Assert.Equal("Chicken breast", item.Name);
        Assert.Equal(200, item.Amount);
        Assert.Equal(nameof(MeasurementUnit.G), item.Unit);
        Assert.Equal("Meat", item.Category);
    }

    [Fact]
    public async Task GenerateShoppingList_PersonalPlanCombinesDirectProductsWithRecipeIngredients() {
        var owner = UserId.New();
        var plan = MealPlan.CreateForUser(owner, "Menu", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        MealPlanDay day = plan.AddDay(1);
        var milk = new MealPlanProductSnapshot(ProductId.New(), "Milk", Category: null, MeasurementUnit.Ml, 100, 1, 60, 3, 3, 5);
        var porridge = new MealPlanRecipeSnapshot(RecipeId.New(), "Porridge", 2,
            [new MealPlanRecipeIngredientSnapshot(milk.Id, 300, milk.Name, milk.Unit, milk.Category)]);
        day.AddMeal(MealType.Breakfast, porridge.Id, 1).SetRecipeSnapshot(porridge);
        day.AddProduct(MealType.Snack, milk.Id, 125).SetProductSnapshot(milk);
        var handler = new GenerateShoppingListCommandHandler(new StubMealPlanRepository(plan),
            new RecordingShoppingListRepository(), CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        ShoppingListModel list = ResultAssert.Success(await handler.Handle(
            new GenerateShoppingListCommand(owner.Value, plan.Id.Value), CancellationToken.None));
        ShoppingListItemModel item = Assert.Single(list.Items);
        Assert.Equal(milk.Id.Value, item.ProductId);
        Assert.Equal(275, item.Amount);
        Assert.Equal(nameof(MeasurementUnit.Ml), item.Unit);
    }

    [Fact]
    public async Task GenerateShoppingList_WithEmptyUserId_ReturnsInvalidToken() {
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan: null),
            new RecordingShoppingListRepository(),
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<ShoppingListModel> result = await handler.Handle(
            new GenerateShoppingListCommand(Guid.Empty, Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GenerateShoppingList_WithEmptyPlanId_ReturnsValidationFailure() {
        var shoppingLists = new RecordingShoppingListRepository();
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan: null),
            shoppingLists,
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<ShoppingListModel> result = await handler.Handle(
            new GenerateShoppingListCommand(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("PlanId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Null(shoppingLists.Added);
    }

    [Fact]
    public async Task GenerateShoppingList_WhenPlanMissing_ReturnsNotFound() {
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan: null),
            new RecordingShoppingListRepository(),
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());
        var planId = Guid.NewGuid();

        Result<ShoppingListModel> result = await handler.Handle(new GenerateShoppingListCommand(Guid.NewGuid(), planId), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("MealPlan.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task GenerateShoppingList_WhenUserDoesNotOwnPrivatePlan_ReturnsNotFound() {
        var ownerId = UserId.New();
        var plan = MealPlan.CreateForUser(ownerId, "Private plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var shoppingLists = new RecordingShoppingListRepository();
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan),
            shoppingLists,
            CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<ShoppingListModel> result = await handler.Handle(new GenerateShoppingListCommand(Guid.NewGuid(), plan.Id.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("MealPlan.NotFound", result.Error.Code);
        Assert.Null(shoppingLists.Added);
    }

    [Fact]
    public async Task GenerateShoppingList_WhenUserCannotAccess_ReturnsInvalidToken() {
        var handler = new GenerateShoppingListCommandHandler(
            new StubMealPlanRepository(plan: null),
            new RecordingShoppingListRepository(),
            CreateCurrentUserAccessService(AuthenticationErrors.InvalidToken), new InlineCatalogTransaction());

        Result<ShoppingListModel> result = await handler.Handle(
            new GenerateShoppingListCommand(Guid.NewGuid(), Guid.NewGuid()),
            CancellationToken.None);

        ResultAssert.Failure(result, "Authentication.InvalidToken");
    }

    [Fact]
    public async Task GetMealPlanById_WhenUserDoesNotOwnPrivatePlan_ReturnsNotFound() {
        var ownerId = UserId.New();
        var plan = MealPlan.CreateForUser(ownerId, "Private plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        GetMealPlanByIdQueryHandler handler = CreateMealPlanByIdHandler(new StubMealPlanRepository(plan));

        Result<MealPlanModel> result = await handler.Handle(
            new GetMealPlanByIdQuery(Guid.NewGuid(), plan.Id.Value),
            CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Contains("NotFound", result.Error.Code, StringComparison.Ordinal);
    }

    [Fact]
    public async Task AdoptMealPlan_WithCuratedPlan_AddsAdoptedPlanAndReturnsModel() {
        var userId = UserId.New();
        var curated = MealPlan.CreateCurated("Starter plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Oats", 2, [], TotalCalories: 600);
        curated.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, servings: 1).SetRecipeSnapshot(recipe);
        var repository = new StubMealPlanRepository(curated);
        var handler = new AdoptMealPlanCommandHandler(repository, CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        Result<MealPlanModel> result = await handler.Handle(new AdoptMealPlanCommand(userId.Value, curated.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(repository.AddedPlan);
        Assert.Equal(userId, repository.AddedPlan.UserId);
        Assert.Equal("Starter plan", result.Value.Name);
        Assert.False(result.Value.IsCurated);
        MealPlanMealModel meal = Assert.Single(Assert.Single(result.Value.Days).Meals);
        Assert.Equal("Oats", meal.RecipeName);
        Assert.Equal(300, meal.Calories);
    }

    [Fact]
    public async Task GetMealPlanById_WithEmptyUserId_ReturnsInvalidToken() {
        GetMealPlanByIdQueryHandler handler = CreateMealPlanByIdHandler(new StubMealPlanRepository(plan: null));

        Result<MealPlanModel> result = await handler.Handle(new GetMealPlanByIdQuery(Guid.Empty, Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetMealPlanById_WithEmptyPlanId_ReturnsValidationFailure() {
        GetMealPlanByIdQueryHandler handler = CreateMealPlanByIdHandler(new StubMealPlanRepository(plan: null));

        Result<MealPlanModel> result = await handler.Handle(
            new GetMealPlanByIdQuery(Guid.NewGuid(), Guid.Empty),
            CancellationToken.None);

        ResultAssert.Failure(result, "Validation.Invalid");
        Assert.Contains("PlanId", result.Error.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task GetMealPlanById_WhenPlanMissing_ReturnsNotFound() {
        GetMealPlanByIdQueryHandler handler = CreateMealPlanByIdHandler(new StubMealPlanRepository(plan: null));
        var planId = Guid.NewGuid();

        Result<MealPlanModel> result = await handler.Handle(new GetMealPlanByIdQuery(Guid.NewGuid(), planId), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("MealPlan.NotFound", result.Error.Code);
    }

    [Fact]
    public async Task GetMealPlanById_WithCuratedPlan_ReturnsModel() {
        var plan = MealPlan.CreateCurated("Curated", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        GetMealPlanByIdQueryHandler handler = CreateMealPlanByIdHandler(new StubMealPlanRepository(plan));

        Result<MealPlanModel> result = await handler.Handle(new GetMealPlanByIdQuery(Guid.NewGuid(), plan.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(plan.Id.Value, result.Value.Id);
        Assert.Equal("Curated", result.Value.Name);
    }

    [Fact]
    public async Task GetMealPlans_WithEmptyUserId_ReturnsInvalidToken() {
        GetMealPlansQueryHandler handler = CreateMealPlansHandler(new StubMealPlanRepository(plan: null));

        Result<PagedResponse<MealPlanSummaryModel>> result = await handler.Handle(new GetMealPlansQuery(Guid.Empty, DietType: null), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetMealPlans_WithDietTypeFilter_ReturnsCuratedAndUserPlans() {
        var userId = UserId.New();
        var curated = MealPlan.CreateCurated("Keto curated", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        var userPlan = MealPlan.CreateForUser(userId, "User plan", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        var repository = new StubMealPlanRepository(curated, curatedPlans: [curated], userPlans: [userPlan]);
        GetMealPlansQueryHandler handler = CreateMealPlansHandler(repository);

        Result<PagedResponse<MealPlanSummaryModel>> result = await handler.Handle(
            new GetMealPlansQuery(userId.Value, "keto"),
            CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(DietType.Keto, repository.LastDietTypeFilter);
        Assert.Equal(["Keto curated", "User plan"], result.Value.Data.Select(plan => plan.Name), StringComparer.Ordinal);
    }

    [Fact]
    public void MealPlan_ToModel_OrdersDaysAndMealsAndScalesRecipeNutrition() {
        var userId = UserId.New();
        var breakfast = Recipe.Create(userId, "Breakfast bowl", servings: 2);
        breakfast.SetManualNutrition(200, 20, 8, 18, 4, 0);
        var dinner = Recipe.Create(userId, "Dinner bowl", servings: 4);
        dinner.SetManualNutrition(800, 40, 20, 100, 10, 0);
        var plan = MealPlan.CreateCurated("Balanced week", "Plan description", DietType.Balanced, 2, 2200);
        MealPlanDay day2 = plan.AddDay(2);
        MealPlanDay day1 = plan.AddDay(1);
        MealPlanMeal dinnerMeal = day1.AddMeal(MealType.Dinner, dinner.Id, servings: 2);
        MealPlanMeal breakfastMeal = day1.AddMeal(MealType.Breakfast, breakfast.Id, servings: 1);
        dinnerMeal.SetRecipeSnapshot(ToRecipeSnapshot(dinner));
        breakfastMeal.SetRecipeSnapshot(ToRecipeSnapshot(breakfast));

        MealPlanModel model = plan.ToModel();

        Assert.Equal(plan.Id.Value, model.Id);
        Assert.Equal("Balanced week", model.Name);
        Assert.Equal("Plan description", model.Description);
        Assert.Equal(nameof(DietType.Balanced), model.DietType);
        Assert.Equal(2, model.DurationDays);
        Assert.Equal(2200, model.TargetCaloriesPerDay);
        Assert.True(model.IsCurated);
        Assert.Equal([1, 2], model.Days.Select(day => day.DayNumber));
        IReadOnlyList<MealPlanMealModel> firstDayMeals = model.Days[0].Meals;
        Assert.Equal([nameof(MealType.Breakfast), nameof(MealType.Dinner)], firstDayMeals.Select(meal => meal.MealType), StringComparer.Ordinal);
        Assert.Equal(100, firstDayMeals[0].Calories);
        Assert.Equal(10, firstDayMeals[0].Proteins);
        Assert.Equal(400, firstDayMeals[1].Calories);
        Assert.Equal(20, firstDayMeals[1].Proteins);
        Assert.Empty(model.Days.Single(day => day.DayNumber == 2).Meals);
    }

    [Fact]
    public void MealPlan_ToSummaryModel_CountsDistinctRecipesAcrossDays() {
        var userId = UserId.New();
        var recipeId = RecipeId.New();
        var otherRecipeId = RecipeId.New();
        var plan = MealPlan.CreateForUser(userId, "User plan", description: null, DietType.LowCarb, 2, targetCaloriesPerDay: null);
        plan.AddDay(1).AddMeal(MealType.Breakfast, recipeId, servings: 1);
        plan.AddDay(2).AddMeal(MealType.Dinner, recipeId, servings: 1);
        plan.Days.Single(day => day.DayNumber == 2).AddMeal(MealType.Lunch, otherRecipeId, servings: 1);

        MealPlanSummaryModel model = plan.ToSummaryModel();

        Assert.Equal(plan.Id.Value, model.Id);
        Assert.Equal("User plan", model.Name);
        Assert.Equal(nameof(DietType.LowCarb), model.DietType);
        Assert.False(model.IsCurated);
        Assert.Equal(2, model.TotalRecipes);
    }

    [Fact]
    public void MealPlanReadModel_ToModel_OrdersMealsAndScalesRecipeNutrition() {
        var readModel = new MealPlanReadModel(
            Guid.NewGuid(),
            UserId: null,
            "Read model plan",
            "Description",
            "Balanced",
            DurationDays: 1,
            TargetCaloriesPerDay: 2100,
            IsCurated: true,
            [
                new MealPlanDayReadModel(
                    Guid.NewGuid(),
                    DayNumber: 1,
                    [
                        new MealPlanMealReadModel(Guid.NewGuid(), "Dinner", Guid.NewGuid(), "Dinner recipe", Servings: 2, RecipeServings: 4, 800, 40, 20, 100),
                        new MealPlanMealReadModel(Guid.NewGuid(), "Breakfast", Guid.NewGuid(), "Breakfast recipe", Servings: 1, RecipeServings: 0, 200, 20, 8, 18),
                    ]),
            ]);

        MealPlanModel model = readModel.ToModel();

        Assert.Equal("Read model plan", model.Name);
        MealPlanDayModel day = Assert.Single(model.Days);
        Assert.Equal(["Breakfast", "Dinner"], day.Meals.Select(meal => meal.MealType), StringComparer.Ordinal);
        Assert.Equal(200, day.Meals[0].Calories);
        Assert.Equal(20, day.Meals[1].Proteins);
        Assert.Equal(50, day.Meals[1].Carbs);
    }

    [ExcludeFromCodeCoverage]
    private sealed class InlineCatalogTransaction : IMealPlanCatalogTransactionRunner {
        public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
            operation(cancellationToken);
    }

    [ExcludeFromCodeCoverage]
    private sealed class StubMealPlanRepository(
        MealPlan? plan,
        IReadOnlyList<MealPlan>? curatedPlans = null,
        IReadOnlyList<MealPlan>? userPlans = null) : IMealPlanRepository {
        public DietType? LastDietTypeFilter { get; private set; }
        public MealPlan? AddedPlan { get; private set; }

        public Task<MealPlanReadModel?> GetActiveReadModelAsync(UserId id, CancellationToken cancellationToken = default) =>
            Task.FromResult(AddedPlan is { StartDate: not null } active && active.UserId == id ? ToReadModel(active) : null);

        public Task<string?> GetActiveScheduleRevisionAsync(UserId owner, CancellationToken cancellationToken) =>
            Task.FromResult(AddedPlan?.UserId == owner
                ? MealPlanScheduleRevision.Compute(AddedPlan.Id.Value, AddedPlan.StartDate, AddedPlan.ModifiedOnUtc)
                : null);

        public Task<MealPlan?> GetPersonalAsync(
            MealPlanId id, UserId owner, bool bySource, bool includeDays, CancellationToken cancellationToken) =>
            Task.FromResult(AddedPlan?.UserId == owner && (bySource ? AddedPlan.SourcePlanId : AddedPlan.Id) == id ? AddedPlan : null);

        public Task FinishOtherAsync(UserId owner, MealPlanId selected, CancellationToken cancellationToken) =>
            Task.CompletedTask;

        public Task<PersonalPlanDeleteResult> DeletePersonalAsync(
            MealPlanId id, UserId userId, string expectedScheduleRevision, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<MealPlan?> GetByIdAsync(MealPlanId id, bool includeDays = false, CancellationToken ct = default) =>
            Task.FromResult(FindById(id));

        public Task<MealPlan?> GetCuratedForAdoptionAsync(MealPlanId id, UserId viewerId, CancellationToken ct = default) {
            MealPlan? found = FindById(id);
            return Task.FromResult(found?.IsCurated == true ? found : null);
        }

        public Task<MealPlan?> GetAccessibleByIdAsync(
            MealPlanId id,
            UserId userId,
            bool includeDays = false,
            CancellationToken ct = default) {
            MealPlan? found = FindById(id);
            return Task.FromResult(found is not null && (found.IsCurated || found.UserId == userId) ? found : null);
        }

        public Task<MealPlan?> GetShoppingDaysAsync(
            MealPlanId id, UserId userId, int firstDay, int lastDay, CancellationToken cancellationToken) =>
            GetAccessibleByIdAsync(id, userId, includeDays: true, cancellationToken);

        private MealPlan? FindById(MealPlanId id) {
            if (AddedPlan?.Id == id) {
                return AddedPlan;
            }

            return plan?.Id == id ? plan : null;
        }

        public Task<MealPlan> AddAsync(MealPlan p, CancellationToken ct = default) {
            AddedPlan = p;
            return Task.FromResult(p);
        }

        public Task<IReadOnlyList<MealPlan>> GetCuratedAsync(DietType? dietType = null, CancellationToken ct = default) {
            LastDietTypeFilter = dietType;
            return Task.FromResult(curatedPlans ?? []);
        }

        public Task<IReadOnlyList<MealPlanSummaryReadModel>> GetCuratedSummaryReadModelsAsync(DietType? dietType = null, CancellationToken ct = default) {
            LastDietTypeFilter = dietType;
            return Task.FromResult<IReadOnlyList<MealPlanSummaryReadModel>>([.. (curatedPlans ?? []).Select(ToSummaryReadModel)]);
        }

        public Task<IReadOnlyList<MealPlan>> GetByUserAsync(UserId userId, CancellationToken ct = default) =>
            Task.FromResult(userPlans ?? []);

        public Task<IReadOnlyList<MealPlanSummaryReadModel>> GetByUserSummaryReadModelsAsync(UserId userId, CancellationToken ct = default) =>
            Task.FromResult<IReadOnlyList<MealPlanSummaryReadModel>>([.. (userPlans ?? []).Select(ToSummaryReadModel)]);

        public Task<MealPlanReadModel?> GetReadModelByIdAsync(MealPlanId id, UserId? viewerId, CancellationToken ct = default) {
            MealPlan? found = FindById(id);
            return Task.FromResult(found is null ? null : ToReadModel(found));
        }

        private static MealPlanSummaryReadModel ToSummaryReadModel(MealPlan plan) =>
            new(
                plan.Id.Value,
                plan.Name,
                plan.Description,
                plan.DietType.ToString(),
                plan.DurationDays,
                plan.TargetCaloriesPerDay,
                plan.IsCurated,
                plan.Days.SelectMany(static day => day.Meals).Select(static meal => meal.RecipeId).Distinct().Count());

        private static MealPlanReadModel ToReadModel(MealPlan plan) {
            IReadOnlyList<MealPlanDayReadModel> days = [
                .. plan.Days
                    .OrderBy(static day => day.DayNumber)
                    .Select(static day => new MealPlanDayReadModel(
                        day.Id.Value,
                        day.DayNumber,
                        [
                            .. day.Meals
                                .OrderBy(static meal => meal.MealType)
                                .Select(static meal => new MealPlanMealReadModel(
                                    meal.Id.Value,
                                    meal.MealType.ToString(),
                                    meal.RecipeId.Value,
                                    meal.RecipeSnapshot?.Name,
                                    meal.Servings,
                                    meal.RecipeSnapshot is { Servings: > 0 } ? meal.RecipeSnapshot.Servings : 1,
                                    meal.RecipeSnapshot?.TotalCalories,
                                    meal.RecipeSnapshot?.TotalProteins,
                                    meal.RecipeSnapshot?.TotalFats,
                                    meal.RecipeSnapshot?.TotalCarbs)),
                        ])),
            ];

            return new MealPlanReadModel(
                plan.Id.Value,
                plan.UserId?.Value,
                plan.Name,
                plan.Description,
                plan.DietType.ToString(),
                plan.DurationDays,
                plan.TargetCaloriesPerDay,
                plan.IsCurated,
                days) {
                StartDate = plan.StartDate,
                ScheduleRevision = MealPlanScheduleRevision.Compute(plan.Id.Value, plan.StartDate, plan.ModifiedOnUtc),
            };
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class RecordingShoppingListRepository : IShoppingListRepository, IShoppingListCreationService {
        public ShoppingList? Added { get; private set; }

        public Task<ShoppingList> AddAsync(ShoppingList list, CancellationToken cancellationToken = default) {
            Added = list;
            return Task.FromResult(list);
        }

        public Task<Result<ShoppingListModel>> CreateAsync(
            ShoppingListCreationRequest request,
            CancellationToken cancellationToken) =>
            new ShoppingListCreationService(this).CreateAsync(request, cancellationToken);

        public Task<ShoppingList?> GetByIdAsync(
            ShoppingListId id,
            UserId userId,
            bool includeItems = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<ShoppingList?> GetCurrentAsync(
            UserId userId,
            bool includeItems = false,
            bool asTracking = false,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ShoppingList>> GetAllAsync(
            UserId userId,
            bool includeItems = false,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
        public Task<ShoppingListReadModel?> GetReadModelByIdAsync(
            ShoppingListId id,
            UserId userId,
            CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<ShoppingListReadModel?> GetCurrentReadModelAsync(UserId userId, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task<IReadOnlyList<ShoppingListSummaryReadModel>> GetAllSummaryReadModelsAsync(UserId userId, CancellationToken cancellationToken = default, int page = 1, int? pageSize = null, string? search = null) =>
            throw new NotSupportedException();

        public Task UpdateAsync(ShoppingList list, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();

        public Task DeleteAsync(ShoppingList list, CancellationToken cancellationToken = default) =>
            throw new NotSupportedException();
    }

    private static MealPlanRecipeSnapshot? ToRecipeSnapshot(Recipe? recipe) => recipe is null ? null : new(
        recipe.Id, recipe.Name, recipe.Servings,
        [.. recipe.Steps.SelectMany(step => step.Ingredients)
            .Where(ingredient => ingredient.ProductId.HasValue && ingredient.ProductSnapshot is not null)
            .Select(ingredient => new MealPlanRecipeIngredientSnapshot(ingredient.ProductId!.Value, ingredient.Amount,
                ingredient.ProductSnapshot!.Name, ingredient.ProductSnapshot.BaseUnit, ingredient.ProductSnapshot.Category))],
        recipe.TotalCalories, recipe.TotalProteins, recipe.TotalFats, recipe.TotalCarbs);

    private static void SetProperty<TTarget, TValue>(TTarget target, string propertyName, TValue value) where TTarget : class {
        typeof(TTarget).GetProperty(propertyName)!.SetValue(target, value);
    }

    private static GetMealPlanByIdQueryHandler CreateMealPlanByIdHandler(
        IMealPlanReadModelRepository mealPlanRepository) =>
        new(CreateMealPlanReadService(mealPlanRepository), CreateCurrentUserAccessService(), new TestReadSnapshot());

    private static GetMealPlansQueryHandler CreateMealPlansHandler(
        IMealPlanReadModelRepository mealPlanRepository) =>
        new(CreateMealPlanReadService(mealPlanRepository), CreateCurrentUserAccessService(), new TestReadSnapshot());

    [ExcludeFromCodeCoverage]
    private sealed class TestReadSnapshot : IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }

    private static IMealPlanReadModelRepository CreateMealPlanReadService(
        IMealPlanReadModelRepository mealPlanRepository) =>
        mealPlanRepository;

    private static ICurrentUserAccessService CreateCurrentUserAccessService(Error? accessError = null) =>
        new StubCurrentUserAccessService(accessError);

    [ExcludeFromCodeCoverage]
    private sealed class StubCurrentUserAccessService(Error? accessError) : ICurrentUserAccessService {
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult(accessError);
    }
}
