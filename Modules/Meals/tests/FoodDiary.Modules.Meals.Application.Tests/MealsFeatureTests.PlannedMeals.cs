using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Commands.CreatePlannedMeal;
using FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedMeal;
using FoodDiary.Modules.Meals.Application.Queries.GetPlannedMeals;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Fact]
    public async Task UpdatePlannedMeal_EmptyIdReturnsNotFoundWithoutLoadingAnAggregateAsync() {
        var user = User.Create("diary@example.com", "hash");
        IMealRepository repository = Substitute.For<IMealRepository>();
        var handler = new UpdatePlannedMealCommandHandler(
            CreateCurrentUserAccessService(user), repository, repository, Substitute.For<IMealNutritionService>());

        Result<PlannedMealEntry> result = await handler.Handle(
            new UpdatePlannedMealCommand(user.Id.Value, Guid.Empty, "revision", 1), CancellationToken.None);

        Assert.Equal(MealErrors.NotFound(Guid.Empty), result.Error);
        Assert.Empty(repository.ReceivedCalls());
    }

    [Theory]
    [InlineData("Pacific/Kiritimati", 27, 26, 18, 0)]
    [InlineData("Asia/Kathmandu", 25, 25, 18, 0)]
    [InlineData("America/New_York", 7, 7, 19, 0)]
    public async Task PlannedMeal_UsesLocalDayAndHistoricalServingAfterRecipeChangeAsync(
        string timeZone, int day, int utcDay, int utcHour, int utcMinute) {
        var user = User.Create("diary@example.com", "hash");
        var recipe = new RecipeNutritionSnapshot(RecipeId.New(), "Lunch", ImageUrl: null, 2, 400, 22, 20, 10, 4, 0, ProductNutrient.None, "v1") {
            TotalGrams = 481.5,
        };
        var date = new DateOnly(2026, 3, day);
        var planMealId = Guid.NewGuid();
        IPlannedMealReader planned = Substitute.For<IPlannedMealReader>();
        planned.GetSourceAsync(user.Id, planMealId, date, CancellationToken.None)
            .Returns(new PlannedMealSource(recipe.Id, MealType.Lunch, AlreadyLogged: false));
        IUserLocalDayReader calendar = Substitute.For<IUserLocalDayReader>();
        calendar.GetTimeZoneAsync(user.Id, CancellationToken.None).Returns(TimeZoneInfo.FindSystemTimeZoneById(timeZone));
        IRecipeNutritionReadService recipes = Substitute.For<IRecipeNutritionReadService>();
        recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), Arg.Any<UserId>(), Arg.Any<CancellationToken>())
            .Returns(call => call.ArgAt<IEnumerable<RecipeId>>(0).ToDictionary(id => id, _ => recipe));
        IProductNutritionReadService products = Substitute.For<IProductNutritionReadService>();
        products.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), user.Id, CancellationToken.None)
            .Returns(new Dictionary<ProductId, ProductNutritionSnapshot>());
        var nutrition = new MealNutritionService(products, recipes);
        IMealRepository repository = Substitute.For<IMealRepository>();
        Meal? saved = null;
        repository.AddAsync(Arg.Any<Meal>(), CancellationToken.None).Returns(call => saved = call.ArgAt<Meal>(0));
        var create = new CreatePlannedMealCommandHandler(CreateCurrentUserAccessService(user), planned, calendar,
            new StubDateTimeProvider(), nutrition, repository, Substitute.For<IMealAchievementEvaluationRequest>(), Substitute.For<IRecentItemUsageRecorder>());
        Result<PlannedMealEntry> result = await create.Handle(
            new CreatePlannedMealCommand(user.Id.Value, planMealId, date, recipe.Id.Value, "v1", 1.5), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.NotNull(saved);
        Assert.Multiple(
            () => Assert.Equal(new DateTime(2026, 3, utcDay, utcHour, utcMinute, 0, DateTimeKind.Utc), saved.Date),
            () => Assert.Equal(date, saved.SourcePlanDate),
            () => Assert.Equal(planMealId, saved.SourcePlanMealId),
            () => Assert.True(result.Value.CanRemoveFromPlan),
            () => Assert.Equal(240.75, Assert.Single(saved.Items).SnapshotRecipeGramsPerServing),
            () => Assert.Equal(200, result.Value.CaloriesPerServing),
            () => Assert.Equal(300, saved.TotalCalories));

        recipe = recipe with { ServingRevision = "v2", TotalGrams = 600, TotalCalories = 800, TotalProteins = 50, TotalFats = 35, TotalCarbs = 75 };
        repository.GetByIdAsync(saved.Id, user.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(saved);
        var edit = new UpdatePlannedMealCommandHandler(CreateCurrentUserAccessService(user), repository, repository, nutrition);
        var update = new UpdatePlannedMealCommand(user.Id.Value, saved.Id.Value, result.Value.Revision, 0.5);
        Result<PlannedMealEntry> changed = await edit.Handle(update, CancellationToken.None);
        ResultAssert.Success(changed);
        Assert.Multiple(
            () => Assert.Equal(100, saved.TotalCalories),
            () => Assert.Equal(240.75, Assert.Single(saved.Items).SnapshotRecipeGramsPerServing),
            () => Assert.Equal(200, changed.Value.CaloriesPerServing),
            () => Assert.Equal(11, changed.Value.ProteinsPerServing),
            () => Assert.Equal(10, changed.Value.FatsPerServing),
            () => Assert.Equal(5, changed.Value.CarbsPerServing),
            () => Assert.Equal(0.5, changed.Value.Servings),
            () => Assert.True(changed.Value.CanRemoveFromPlan),
            () => Assert.NotEqual(result.Value.Revision, changed.Value.Revision, StringComparer.Ordinal));
        ResultAssert.Failure(await edit.Handle(update, CancellationToken.None));
    }

    [Fact]
    public void PlannedMeal_PreservesUnknownNutrientsAndUnroundedServingValues() {
        var user = User.Create("diary@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Lunch);
        MealItem item = meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(0.5));
        meal.AttributeToPlan(Guid.NewGuid(), DateOnly.FromDateTime(meal.Date));
        item.ApplyRecipeSnapshot("Dish", imageUrl: null, 2, 333.33, 0, totalFats: null, 10, 0, 0, ProductNutrient.Carbs);

        var entry = PlannedMealEntry.FromMeal(meal);
        Assert.Multiple(
            () => Assert.Equal(166.665, entry.CaloriesPerServing),
            () => Assert.Equal(0, entry.ProteinsPerServing),
            () => Assert.Null(entry.FatsPerServing),
            () => Assert.Null(entry.CarbsPerServing));
    }

    [Fact]
    public async Task PlannedMeal_RefusesDeletionOfDiaryOnlyDetailsAndUnlinksAReplacedRecipeAsync() {
        var user = User.Create("diary@example.com", "hash");
        var meal = Meal.Create(user.Id, DateTime.UtcNow, MealType.Lunch);
        MealItem item = meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        meal.AttributeToPlan(Guid.NewGuid(), DateOnly.FromDateTime(meal.Date));
        meal.UpdateComment("Preserve this note");
        Assert.False(PlannedMealEntry.FromMeal(meal).CanRemoveFromPlan);
        IMealRepository repository = Substitute.For<IMealRepository>();
        repository.GetByIdAsync(meal.Id, user.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(meal);
        var handler = new DeleteMealCommandHandler(repository, repository, CreateCurrentUserAccessService(user));
        var command = new DeleteMealCommand(user.Id.Value, meal.Id.Value) { ExpectedPlanEntryRevision = meal.GetEditRevision() };

        ResultAssert.Failure(await handler.Handle(command, CancellationToken.None));
        await repository.DidNotReceive().DeleteAsync(Arg.Any<Meal>(), Arg.Any<CancellationToken>());
        meal.RemoveItem(item);
        meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        Assert.Multiple(
            () => Assert.Null(meal.SourcePlanMealId),
            () => Assert.Null(meal.SourcePlanDate),
            () => Assert.Equal("Preserve this note", meal.Comment));
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(31)]
    public async Task PlannedMeal_RefusesInvalidOrExcessiveInclusiveRangesAsync(int offset) {
        var user = User.Create("diary@example.com", "hash");
        var date = new DateOnly(2028, 2, 29);
        IPlannedMealReader planned = Substitute.For<IPlannedMealReader>();
        var handler = new GetPlannedMealsQueryHandler(CreateCurrentUserAccessService(user), planned);
        var query = new GetPlannedMealsQuery(user.Id.Value, date, date.AddDays(offset), 1000);
        ResultAssert.Failure(await handler.Handle(query, CancellationToken.None));
        Assert.Empty(planned.ReceivedCalls());
    }
}
