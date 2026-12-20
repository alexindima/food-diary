using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetCatalogMealPlans;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.SearchCatalogRecipes;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public sealed class CatalogMealPlanBoundaryTests {
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task CatalogPage_ForwardsPagingAndCancellationAndPreservesRepositoryOrder(bool empty) {
        IMealPlanCatalogRepository repository = Substitute.For<IMealPlanCatalogRepository>();
        using var cancellation = new CancellationTokenSource();
        MealPlanSummaryReadModel[] rows = empty ? [] : [
            new(Guid.NewGuid(), "Second page first", "Description", "Balanced", 2, 2100, IsCurated: true, 3),
            new(Guid.NewGuid(), "Second page second", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsCurated: true, 1),
        ];
        repository.GetPageAsync(2, 7, cancellation.Token).Returns(rows);

        IReadOnlyList<MealPlanSummaryModel> result = ResultAssert.Success(await new GetCatalogMealPlansQueryHandler(repository)
            .Handle(new GetCatalogMealPlansQuery(2, 7), cancellation.Token));

        Assert.Equal(rows.Length, result.Count);
        if (!empty) {
            Assert.Equal(new MealPlanSummaryModel(rows[0].Id, "Second page first", "Description", "Balanced", 2, 2100, IsCurated: true, 3), result[0]);
            Assert.Equal(rows[1].Id, result[1].Id);
        }
        await repository.Received(1).GetPageAsync(2, 7, cancellation.Token);
        Assert.Single(repository.ReceivedCalls());
    }

    [Fact]
    public async Task CatalogRecipeSearch_ForwardsTheExactSearchAndReturnsTheReaderResult() {
        IMealPlanCatalogRecipeReader reader = Substitute.For<IMealPlanCatalogRecipeReader>();
        using var cancellation = new CancellationTokenSource();
        CatalogRecipeReadModel[] rows = [new(Guid.NewGuid(), "Soup", 2)];
        reader.SearchAsync("  soup  ", 11, cancellation.Token).Returns(rows);

        IReadOnlyList<CatalogRecipeReadModel> result = ResultAssert.Success(await new SearchCatalogRecipesQueryHandler(reader)
            .Handle(new SearchCatalogRecipesQuery("  soup  ", 11), cancellation.Token));

        Assert.Same(rows, result);
        await reader.Received(1).SearchAsync("  soup  ", 11, cancellation.Token);
        Assert.Single(reader.ReceivedCalls());
    }

    [Fact]
    public async Task CatalogDetail_RejectsAnEmptyIdBeforeReadingAnyPlan() {
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();

        ResultAssert.Failure(await new GetCatalogMealPlanQueryHandler(reader).Handle(new GetCatalogMealPlanQuery(Guid.Empty), CancellationToken.None));

        Assert.Empty(reader.ReceivedCalls());
    }

    [Fact]
    public async Task CatalogDetail_DoesNotExposeAPrivateOwnersPlan() {
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();
        var id = MealPlanId.New();
        reader.GetReadModelByIdAsync(id, viewerId: null, CancellationToken.None).Returns(
            new MealPlanReadModel(id.Value, Guid.NewGuid(), "Private", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsCurated: false, []));

        ResultAssert.Failure(await new GetCatalogMealPlanQueryHandler(reader).Handle(new GetCatalogMealPlanQuery(id.Value), CancellationToken.None));

        await reader.Received(1).GetReadModelByIdAsync(id, viewerId: null, CancellationToken.None);
    }

    [Fact]
    public async Task Save_ReportsValidationErrorsBeforeAnyRepositoryOrRecipeCalls() {
        var dependencies = new SaveDependencies();
        var command = new SaveCatalogMealPlanCommand(Id: null, " ", new string('d', 2049), "Unknown", 0,
            TargetCaloriesPerDay: null, IsPublished: false, []);

        Error error = ResultAssert.Failure(await dependencies.Handler.Handle(command, CancellationToken.None), "MealPlan.InvalidCatalogPlan");

        Assert.Equal(ErrorKind.Validation, error.Kind);
        Assert.NotEmpty(error.Message);
        Assert.Empty(dependencies.Catalog.ReceivedCalls());
        Assert.Empty(dependencies.Writer.ReceivedCalls());
        Assert.Empty(dependencies.Recipes.ReceivedCalls());
        Assert.Empty(dependencies.Composition.ReceivedCalls());
    }

    [Fact]
    public async Task Save_RejectsAStaleRevisionBeforeReplacingTheTrackedDays() {
        var dependencies = new SaveDependencies();
        var plan = MealPlan.CreateCurated("Current", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        string openedRevision = CatalogMealPlanRevision.Compute(plan);
        MealPlanDay added = plan.AddDay(1);
        dependencies.Catalog.GetForUpdateAsync(plan.Id, CancellationToken.None).Returns(plan);
        dependencies.Recipes.GetPublicIdsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), CancellationToken.None).Returns(new HashSet<Guid>());
        var command = new SaveCatalogMealPlanCommand(plan.Id.Value, "Stale", Description: null, "Balanced", 1,
            TargetCaloriesPerDay: null, IsPublished: false, []) { ExpectedRevision = openedRevision };

        Error error = ResultAssert.Failure(await dependencies.Handler.Handle(command, CancellationToken.None), "MealPlan.RevisionConflict");

        Assert.Equal(ErrorKind.Conflict, error.Kind);
        Assert.Equal("Current", plan.Name);
        Assert.True(plan.IsCurated);
        Assert.Same(added, Assert.Single(plan.Days));
        Assert.Empty(dependencies.Composition.ReceivedCalls());
        Assert.Empty(dependencies.Writer.ReceivedCalls());
    }

    [Fact]
    public async Task Save_WhenTheExistingPlanDisappeared_DoesNotCreateAReplacement() {
        var dependencies = new SaveDependencies();
        var id = MealPlanId.New();
        using var cancellation = new CancellationTokenSource();
        dependencies.Recipes.GetPublicIdsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), cancellation.Token).Returns(new HashSet<Guid>());
        var command = new SaveCatalogMealPlanCommand(id.Value, "Missing", Description: null, "Balanced", 1,
            TargetCaloriesPerDay: null, IsPublished: false, []) { ExpectedRevision = new string('a', 64) };

        ResultAssert.Failure(await dependencies.Handler.Handle(command, cancellation.Token));

        await dependencies.Catalog.Received(1).GetForUpdateAsync(id, cancellation.Token);
        Assert.Empty(dependencies.Writer.ReceivedCalls());
        Assert.Empty(dependencies.Composition.ReceivedCalls());
        await dependencies.Transaction.Received(1).ExecuteAsync(Arg.Any<Func<CancellationToken, Task<Result<MealPlanModel>>>>(), cancellation.Token);
    }

    [Theory]
    [InlineData(false, true)]
    [InlineData(true, true)]
    [InlineData(true, false)]
    public async Task Save_CountsRepeatedIngredientUsesBeforeReplacingTheTrackedDays(bool oneOverBudget, bool publish) {
        var dependencies = new SaveDependencies();
        var plan = MealPlan.CreateCurated("Previous", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        MealPlanDay previous = plan.AddDay(1);
        dependencies.Catalog.GetForUpdateAsync(plan.Id, CancellationToken.None).Returns(plan);
        var ingredient = new MealPlanRecipeIngredientSnapshot(ProductId: null, 1, "Salt", BaseUnit: null, Category: null, "g");
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 2, [.. Enumerable.Repeat(ingredient, 256)], TotalCalories: 80);
        var extra = new MealPlanRecipeSnapshot(RecipeId.New(), "Salad", 1, [ingredient]);
        dependencies.SetRecipes(recipe, extra);
        // 16 days with 16 meals each and 256 ingredients per recipe, exactly 65,536 uses.
        var meal = new CatalogMealInput("Lunch", recipe.Id.Value, 1);
        CatalogDayInput[] days = [.. Enumerable.Range(1, 16).Select(day => new CatalogDayInput(day, [.. Enumerable.Repeat(meal, 16)]))];
        if (oneOverBudget) {
            days[0] = days[0] with { Meals = [.. days[0].Meals, new CatalogMealInput("Dinner", extra.Id.Value, 1)] };
        }
        var command = new SaveCatalogMealPlanCommand(plan.Id.Value, "Changed", Description: null, "Balanced", days.Length, TargetCaloriesPerDay: null, publish, days) {
            ExpectedRevision = CatalogMealPlanRevision.Compute(plan),
        };

        Result<MealPlanModel> result = await dependencies.Handler.Handle(command, CancellationToken.None);

        if (publish && oneOverBudget) {
            Error error = ResultAssert.Failure(result, "MealPlan.TooManyIngredientUses");
            Assert.Equal(ErrorKind.Validation, error.Kind);
            Assert.Equal("Previous", plan.Name);
            Assert.Same(previous, Assert.Single(plan.Days));
            Assert.Equal(command.ExpectedRevision, CatalogMealPlanRevision.Compute(plan));
        } else {
            MealPlanModel saved = ResultAssert.Success(result);
            Assert.Equal(publish, saved.IsCurated);
            Assert.Equal("Soup", saved.Days[1].Meals[0].RecipeName);
            Assert.Equal(40, saved.Days[1].Meals[0].Calories);
            Assert.All(plan.Days.SelectMany(day => day.Meals), item => Assert.Null(item.RecipeSnapshot));
            if (!publish) {
                await dependencies.Composition.DidNotReceive().GetRecipeSnapshotsAsync(
                    Arg.Any<IReadOnlyCollection<RecipeId>>(), viewerId: null, CancellationToken.None);
            }
        }
    }

    [Theory]
    [InlineData(RecipeIngredientStatus.GraphLimitExceeded)]
    [InlineData(RecipeIngredientStatus.TooManyItems)]
    [InlineData(RecipeIngredientStatus.SummaryOnly)]
    public async Task Publish_RefusesIncompleteCompositionWithoutSaving(RecipeIngredientStatus status) {
        var dependencies = new SaveDependencies();
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 1, []) { IngredientStatus = status };
        dependencies.SetRecipes(recipe);
        var command = new SaveCatalogMealPlanCommand(Id: null, "Plan", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsPublished: true,
            [new CatalogDayInput(1, [new CatalogMealInput("Lunch", recipe.Id.Value, 1)])]);

        ResultAssert.Failure(await dependencies.Handler.Handle(command, CancellationToken.None), "Validation.Invalid");

        Assert.Empty(dependencies.Writer.ReceivedCalls());
    }

    [Theory]
    [InlineData(2, true)]
    [InlineData(3, false)]
    public async Task Publish_CountsEachLiteralUseAndGroupsMeasuredItemsByNameAndUnit(int units, bool fits) {
        var dependencies = new SaveDependencies();
        var literal = new MealPlanRecipeIngredientSnapshot(ProductId: null, 0, "Salt", BaseUnit: null, Category: null) { IsText = true, AmountText = "to taste" };
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 1, [
            .. Enumerable.Repeat(literal, 249),
            .. new[] { "g", "ml", "spoon" }.Take(units).Select(unit => new MealPlanRecipeIngredientSnapshot(
                ProductId: null, 1, "Oil", BaseUnit: null, Category: null, unit)),
        ]);
        dependencies.SetRecipes(recipe);
        var meal = new CatalogMealInput("Lunch", recipe.Id.Value, 1);
        var command = new SaveCatalogMealPlanCommand(Id: null, "Plan", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsPublished: true,
            [new CatalogDayInput(1, [meal, meal])]);

        Result<MealPlanModel> result = await dependencies.Handler.Handle(command, CancellationToken.None);

        if (fits) {
            Assert.True(ResultAssert.Success(result).IsCurated);
            await dependencies.Writer.Received(1).AddAsync(Arg.Any<MealPlan>(), CancellationToken.None);
        } else {
            ResultAssert.Failure(result, "Validation.Invalid");
            Assert.Empty(dependencies.Writer.ReceivedCalls());
        }
    }

    [Theory]
    [InlineData(500_000.02, true)]
    [InlineData(500_000.03, false)]
    public async Task Publish_ScalesAndCombinesIngredientsBeforeApplyingTheRoundedQuantityLimit(double grams, bool fits) {
        var dependencies = new SaveDependencies();
        var ingredient = new MealPlanRecipeIngredientSnapshot(ProductId: null, grams, "Salt", MeasurementUnit.G, Category: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Soup", 2, [ingredient]);
        dependencies.SetRecipes(recipe);
        var command = new SaveCatalogMealPlanCommand(Id: null, "Plan", Description: null, "Balanced", 1, TargetCaloriesPerDay: null,
            IsPublished: true, [new CatalogDayInput(1, [new CatalogMealInput("Lunch", recipe.Id.Value, 1), new CatalogMealInput("Dinner", recipe.Id.Value, 3)])]);

        Result<MealPlanModel> result = await dependencies.Handler.Handle(command, CancellationToken.None);

        if (fits) {
            Assert.True(ResultAssert.Success(result).IsCurated);
        } else {
            ResultAssert.Failure(result, "ShoppingList.InvalidGeneratedQuantity");
            Assert.Empty(dependencies.Writer.ReceivedCalls());
        }
    }

    [ExcludeFromCodeCoverage]
    private sealed class SaveDependencies {
        public IMealPlanCatalogRepository Catalog { get; } = Substitute.For<IMealPlanCatalogRepository>();
        public IMealPlanWriteRepository Writer { get; } = Substitute.For<IMealPlanWriteRepository>();
        public IMealPlanCatalogRecipeReader Recipes { get; } = Substitute.For<IMealPlanCatalogRecipeReader>();
        public IMealPlanCompositionReader Composition { get; } = Substitute.For<IMealPlanCompositionReader>();
        public IMealPlanCatalogTransactionRunner Transaction { get; } = Substitute.For<IMealPlanCatalogTransactionRunner>();
        public SaveCatalogMealPlanCommandHandler Handler => new(Catalog, Writer, Recipes, Composition, Transaction);

        public void SetRecipes(params MealPlanRecipeSnapshot[] snapshots) {
            Recipes.GetPublicIdsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), CancellationToken.None)
                .Returns(snapshots.Select(snapshot => snapshot.Id.Value).ToHashSet());
            Composition.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), viewerId: null, CancellationToken.None)
                .Returns(snapshots.ToDictionary(snapshot => snapshot.Id));
            Composition.GetPublicRecipeSummariesAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), CancellationToken.None)
                .Returns(snapshots.ToDictionary(snapshot => snapshot.Id, snapshot => snapshot with {
                    Ingredients = [],
                    IngredientStatus = RecipeIngredientStatus.SummaryOnly,
                }));
        }

        public SaveDependencies() => Transaction.ExecuteAsync(Arg.Any<Func<CancellationToken, Task<Result<MealPlanModel>>>>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<Func<CancellationToken, Task<Result<MealPlanModel>>>>()(call.Arg<CancellationToken>()));
    }
}
