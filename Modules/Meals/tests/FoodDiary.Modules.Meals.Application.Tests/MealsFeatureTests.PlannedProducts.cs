using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Abstractions.Models;
using FoodDiary.Modules.Meals.Application.Commands.CreatePlannedProduct;
using FoodDiary.Modules.Meals.Application.Commands.DeleteMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdateMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedMeal;
using FoodDiary.Modules.Meals.Application.Commands.UpdatePlannedProduct;
using FoodDiary.Modules.Meals.Application.Common;
using FoodDiary.Modules.Meals.Application.Queries.GetPlannedProducts;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

public partial class MealsFeatureTests {
    [Theory]
    [InlineData("https://example.com/diary.jpg", 0, 0)]
    [InlineData(null, 3, 0)]
    [InlineData(null, 0, 4)]
    public async Task PlannedProduct_OnlyOffersRemovalWhenTheDiaryHasNoExtraDetailsAsync(string? photo, int preMeal, int postMeal) {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Assert.True(entry.CanRemoveFromPlan);
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        meal.UpdateImage(photo);
        meal.UpdateSatietyLevels(preMeal, postMeal);

        var edited = PlannedProductEntry.FromMeal(meal);
        Assert.False(edited.CanRemoveFromPlan);
        fixture.Repository.GetByIdAsync(meal.Id, fixture.User.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(meal);
        var delete = new DeleteMealCommandHandler(fixture.Repository, fixture.Repository, CreateCurrentUserAccessService(fixture.User));
        var command = new DeleteMealCommand(fixture.User.Id.Value, meal.Id.Value) { ExpectedPlanEntryRevision = edited.Revision };
        Assert.Equal(MealErrors.Changed(), (await delete.Handle(command, CancellationToken.None)).Error);
        await fixture.Repository.DidNotReceive().DeleteAsync(Arg.Any<Meal>(), Arg.Any<CancellationToken>());

        meal.UpdateImage(clearImageUrl: true);
        meal.UpdateSatietyLevels(0, 0);
        Assert.True(PlannedProductEntry.FromMeal(meal).CanRemoveFromPlan);
    }

    [Fact]
    public async Task PlannedProduct_UsesLocalDateAndPreservesRecordedUnitsAndNutrientsOnEditAsync() {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        MealItem item = Assert.Single(meal.Items);
        Assert.Multiple(
            () => Assert.Equal(fixture.User.Id, meal.UserId),
            () => Assert.Equal(MealType.Lunch, meal.MealType),
            () => Assert.Equal(new DateTime(2026, 3, 26, 18, 0, 0, DateTimeKind.Utc), meal.Date),
            () => Assert.Equal(fixture.Command.Date, meal.SourcePlanDate),
            () => Assert.Equal(fixture.Command.PlanProductId, entry.PlanProductId),
            () => Assert.Equal(fixture.Product.Id.Value, entry.ProductId),
            () => Assert.Equal(150, entry.Amount),
            () => Assert.Equal(120, meal.TotalCalories),
            () => Assert.Equal(3, item.SnapshotProductRevision),
            () => Assert.Equal("Ml", entry.Unit),
            () => Assert.Equal(100, entry.BaseAmount),
            () => Assert.Equal(80, entry.CaloriesPerBase),
            () => Assert.Equal(0, entry.ProteinsPerBase),
            () => Assert.Null(entry.FatsPerBase),
            () => Assert.Equal(20, entry.CarbsPerBase));
        await fixture.Evaluations.Received(1).EnqueueAsync(fixture.User.Id, CancellationToken.None);
        await fixture.Recent.Received(1).RegisterUsageAsync(fixture.User.Id,
            Arg.Is<IReadOnlyCollection<ProductId>>(ids => ids.Single() == fixture.Product.Id),
            Arg.Is<IReadOnlyCollection<RecipeId>>(ids => ids.Count == 0), CancellationToken.None);

        fixture.Product = fixture.Product with { BaseUnit = MeasurementUnit.Pcs, BaseAmount = 1, CaloriesPerBase = 900, MeasurementRevision = 4 };
        fixture.Repository.GetByIdAsync(meal.Id, fixture.User.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(meal);
        var command = new UpdatePlannedProductCommand(fixture.User.Id.Value, entry.MealId, entry.Revision, 62.5);
        PlannedProductEntry edited = ResultAssert.Success(await fixture.Update.Handle(command, CancellationToken.None));

        Assert.NotEqual(entry.Revision, edited.Revision, StringComparer.Ordinal);
        Assert.Equal(entry with { Amount = 62.5, Revision = meal.GetEditRevision() }, edited);
        Assert.Same(item, Assert.Single(meal.Items));
        Assert.Equal(50, meal.TotalCalories);
        Assert.Equal(MealErrors.Changed(), (await fixture.Update.Handle(command with { Amount = 500 }, CancellationToken.None)).Error);
        Assert.Equal(62.5, item.Amount);
        await fixture.Repository.Received(1).UpdateAsync(meal, CancellationToken.None);

        var delete = new DeleteMealCommandHandler(fixture.Repository, fixture.Repository, CreateCurrentUserAccessService(fixture.User));
        var remove = new DeleteMealCommand(fixture.User.Id.Value, entry.MealId) { ExpectedPlanEntryRevision = entry.Revision };
        Assert.Equal(MealErrors.Changed(), (await delete.Handle(remove, CancellationToken.None)).Error);
        ResultAssert.Success(await delete.Handle(remove with { ExpectedPlanEntryRevision = edited.Revision }, CancellationToken.None));
        await fixture.Repository.Received(1).DeleteAsync(meal, CancellationToken.None);
    }

    [Fact]
    public async Task PlannedProduct_StoresSmallCorrectionsAndChangesRevisionAsync() {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        fixture.Repository.GetByIdAsync(meal.Id, fixture.User.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(meal);
        var edit = new UpdatePlannedProductCommand(fixture.User.Id.Value, entry.MealId, entry.Revision, 150.000001);
        PlannedProductEntry corrected = ResultAssert.Success(await fixture.Update.Handle(edit, CancellationToken.None));
        Assert.Equal(edit.Amount, corrected.Amount);
        Assert.NotEqual(entry.Revision, corrected.Revision, StringComparer.Ordinal);
    }

    [Fact]
    public async Task PlannedProduct_RefusesWrongDateProductAndDuplicateBeforeRecordingUsageAsync() {
        var fixture = new PlannedProductFixture();
        CreatePlannedProductCommand request = fixture.Command;
        Assert.Equal(MealErrors.Changed(), (await fixture.Create.Handle(request with { Date = request.Date.AddDays(1) }, CancellationToken.None)).Error);
        Assert.Equal(MealErrors.Changed(), (await fixture.Create.Handle(request with { ProductId = Guid.NewGuid() }, CancellationToken.None)).Error);
        fixture.Plans.GetProductSourceAsync(fixture.User.Id, request.PlanProductId, request.Date, CancellationToken.None)
            .Returns(new PlannedProductSource(fixture.Product.Id, MealType.Lunch, AlreadyLogged: true));
        Assert.Equal(MealErrors.Changed(), (await fixture.Create.Handle(request, CancellationToken.None)).Error);
        fixture.AssertNothingRecorded();
    }

    [Theory]
    [InlineData("Pcs", 3)]
    [InlineData("Ml", 2)]
    public async Task PlannedProduct_RequiresConfirmedMeasurementAsync(string unit, int revision) {
        var fixture = new PlannedProductFixture();
        CreatePlannedProductCommand command = fixture.Command with { ExpectedUnit = unit, ExpectedMeasurementRevision = revision };
        Result<PlannedProductEntry> result = await fixture.Create.Handle(command, CancellationToken.None);
        Assert.Equal(ProductErrors.MeasurementConflict, result.Error);
        fixture.AssertNothingRecorded();
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1)]
    [InlineData(double.NaN)]
    [InlineData(1_000_001)]
    public async Task PlannedProduct_RequiresValidQuantityForCreateAndEditAsync(double amount) {
        var fixture = new PlannedProductFixture();
        ResultAssert.Failure(await fixture.Create.Handle(fixture.Command with { Amount = amount }, CancellationToken.None));
        var edit = new UpdatePlannedProductCommand(fixture.User.Id.Value, Guid.NewGuid(), "revision", amount);
        ResultAssert.Failure(await fixture.Update.Handle(edit, CancellationToken.None));
        fixture.AssertNothingRecorded();
    }

    [Fact]
    public async Task PlannedProduct_DiaryQuantityEditPreservesOriginalLineButProductReplacementUnlinksItAsync() {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        MealItem original = Assert.Single(meal.Items);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository, fixture.Nutrition, fixture.Recent,
            new RecordingCleanupService(), CreateCurrentUserAccessService(fixture.User),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        var input = new MealItemInput(entry.ProductId, RecipeId: null, 125, Origin: "Manual") {
            ExpectedProductRevision = original.SnapshotProductRevision,
            ExpectedProductUnit = "ml",
        };
        UpdateMealCommand edit = UpdateMealCommand(fixture.User.Id.Value, meal, items: [input]) with {
            Date = meal.Date,
            MealType = meal.MealType.ToString(),
        };
        fixture.Product = fixture.Product with { BaseUnit = MeasurementUnit.Pcs, BaseAmount = 1, MeasurementRevision = 4 };
        ResultAssert.Success(await handler.Handle(edit, CancellationToken.None));
        Assert.Same(original, Assert.Single(meal.Items));
        Assert.Equal(4, meal.PostMealSatietyLevel);
        Assert.Equal(entry with { Amount = 125, Revision = meal.GetEditRevision(), CanRemoveFromPlan = false }, PlannedProductEntry.FromMeal(meal));
        Assert.Equal(100, meal.TotalCalories);

        fixture.Product = fixture.Product with { Id = ProductId.New() };
        MealItemInput replacement = input with { ProductId = fixture.Product.Id.Value, ExpectedProductRevision = 4, ExpectedProductUnit = "Pcs" };
        ResultAssert.Success(await handler.Handle(edit with {
            Items = [replacement],
            ExpectedRevision = meal.GetEditRevision(),
        }, CancellationToken.None));
        Assert.Equal(fixture.Product.Id, Assert.Single(meal.Items).ProductId);
        Assert.Null(meal.SourcePlanMealId);
        Assert.Null(meal.SourcePlanDate);
    }

    [Theory]
    [InlineData("Ml", 2, 125)]
    [InlineData("Pcs", 3, 125)]
    [InlineData("Ml", 2, 150)]
    [InlineData("Pcs", 3, 150)]
    [InlineData(null, 2, 150)]
    public async Task PlannedProduct_DiaryEditWithDifferentMeasurementRequiresCatalogCheckAsync(string? unit, int revision, double amount) {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        var repository = new SingleMealRepository(meal);
        UpdateMealCommandHandler handler = UpdateMealHandler(repository, fixture.Nutrition, fixture.Recent,
            new RecordingCleanupService(), CreateCurrentUserAccessService(fixture.User),
            new StubDateTimeProvider(), AllowImageAssetAccessService.Instance);
        var input = new MealItemInput(entry.ProductId, RecipeId: null, amount) {
            ExpectedProductRevision = revision,
            ExpectedProductUnit = unit,
        };
        UpdateMealCommand edit = UpdateMealCommand(fixture.User.Id.Value, meal, items: [input]) with {
            Date = meal.Date,
            MealType = meal.MealType.ToString(),
        };
        Assert.Equal(ProductErrors.MeasurementConflict, (await handler.Handle(edit, CancellationToken.None)).Error);
        Assert.False(repository.UpdateCalled);
    }

    [Fact]
    public async Task PlannedProduct_CannotEditThroughRecipeRouteOrAfterDiaryReplacementAsync() {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        Meal meal = Assert.IsType<Meal>(fixture.Saved);
        fixture.Repository.GetByIdAsync(meal.Id, fixture.User.Id, includeItems: true, asTracking: true, CancellationToken.None).Returns(meal);
        var recipeEdit = new UpdatePlannedMealCommandHandler(CreateCurrentUserAccessService(fixture.User),
            fixture.Repository, fixture.Repository, fixture.Nutrition);
        var wrongRoute = new UpdatePlannedMealCommand(fixture.User.Id.Value, entry.MealId, entry.Revision, 1);
        Assert.Equal(MealErrors.Changed(), (await recipeEdit.Handle(wrongRoute, CancellationToken.None)).Error);

        meal.RemoveItem(Assert.Single(meal.Items));
        MealItem replacement = meal.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(10));
        replacement.ApplyProductSnapshot("Replacement", imageUrl: null, MeasurementUnit.G, 100, 123, 1, 2, 3, 0, 0);
        Assert.Null(meal.SourcePlanDate);
        Assert.Null(meal.SourcePlanMealId);
        var edit = new UpdatePlannedProductCommand(fixture.User.Id.Value, entry.MealId, meal.GetEditRevision(), 1);
        Assert.Equal(MealErrors.Changed(), (await fixture.Update.Handle(edit, CancellationToken.None)).Error);

        meal.ClearItems();
        meal.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        meal.AttributeToPlan(Guid.NewGuid(), entry.Date);
        Assert.Equal(MealErrors.Changed(), (await fixture.Update.Handle(edit with { ExpectedRevision = meal.GetEditRevision() }, CancellationToken.None)).Error);
        await fixture.Repository.DidNotReceive().UpdateAsync(Arg.Any<Meal>(), CancellationToken.None);
    }

    [Fact]
    public async Task PlannedProducts_RejectsPartialResultsAndLimitsDateRangeAsync() {
        var fixture = new PlannedProductFixture();
        PlannedProductEntry entry = ResultAssert.Success(await fixture.Create.Handle(fixture.Command, CancellationToken.None));
        var read = new GetPlannedProductsQueryHandler(CreateCurrentUserAccessService(fixture.User), fixture.Plans);
        var query = new GetPlannedProductsQuery(fixture.User.Id.Value, entry.Date, ToDate: null, Limit: 1);
        fixture.Plans.GetProductEntriesAsync(fixture.User.Id, entry.Date, entry.Date, 2, CancellationToken.None)
            .Returns([entry], [entry, entry with { MealId = Guid.NewGuid() }]);
        Assert.Equal(entry, Assert.Single(ResultAssert.Success(await read.Handle(query, CancellationToken.None))));
        ResultAssert.Failure(await read.Handle(query, CancellationToken.None));
        ResultAssert.Failure(await read.Handle(query with { ToDate = entry.Date.AddDays(31) }, CancellationToken.None));
    }

    private sealed class PlannedProductFixture {
        public User User { get; } = User.Create("diary@example.com", "hash");
        public IPlannedMealReader Plans { get; } = Substitute.For<IPlannedMealReader>();
        public IMealRepository Repository { get; } = Substitute.For<IMealRepository>();
        public IMealAchievementEvaluationRequest Evaluations { get; } = Substitute.For<IMealAchievementEvaluationRequest>();
        public IRecentItemUsageRecorder Recent { get; } = Substitute.For<IRecentItemUsageRecorder>();
        public ProductNutritionSnapshot Product { get; set; } = new(ProductId.New(), "Juice", ImageUrl: null, MeasurementUnit.Ml,
            100, 80, 0, 0, 20, 0, 0, ProductNutrient.Fats, 3);
        public Meal? Saved { get; private set; }
        public MealNutritionService Nutrition { get; }
        public CreatePlannedProductCommandHandler Create { get; }
        public UpdatePlannedProductCommandHandler Update { get; }
        public CreatePlannedProductCommand Command { get; }

        public PlannedProductFixture() {
            Command = new CreatePlannedProductCommand(User.Id.Value, Guid.NewGuid(), Product.Id.Value, new DateOnly(2026, 3, 27), 150, "ml", 3);
            Plans.GetProductSourceAsync(User.Id, Command.PlanProductId, Command.Date, CancellationToken.None)
                .Returns(new PlannedProductSource(Product.Id, MealType.Lunch, AlreadyLogged: false));
            IUserLocalDayReader calendar = Substitute.For<IUserLocalDayReader>();
            calendar.GetTimeZoneAsync(User.Id, CancellationToken.None).Returns(TimeZoneInfo.FindSystemTimeZoneById("Pacific/Kiritimati"));
            IProductNutritionReadService products = Substitute.For<IProductNutritionReadService>();
            products.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), User.Id, CancellationToken.None)
                .Returns(call => call.ArgAt<IEnumerable<ProductId>>(0).ToDictionary(id => id, _ => Product));
            IRecipeNutritionReadService recipes = Substitute.For<IRecipeNutritionReadService>();
            recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), User.Id, CancellationToken.None)
                .Returns(new Dictionary<RecipeId, RecipeNutritionSnapshot>());
            Nutrition = new MealNutritionService(products, recipes);
            Repository.AddAsync(Arg.Any<Meal>(), CancellationToken.None).Returns(call => Saved = call.ArgAt<Meal>(0));
            Create = new CreatePlannedProductCommandHandler(CreateCurrentUserAccessService(User), Plans, calendar,
                new StubDateTimeProvider(), Nutrition, Repository, Evaluations, Recent);
            Update = new UpdatePlannedProductCommandHandler(CreateCurrentUserAccessService(User), Repository, Repository, Nutrition);
        }

        public void AssertNothingRecorded() {
            Assert.Null(Saved);
            Assert.Empty(Repository.ReceivedCalls());
            Assert.Empty(Evaluations.ReceivedCalls());
            Assert.Empty(Recent.ReceivedCalls());
        }
    }
}
