using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.CreatePersonalMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewPersonalMealPlan;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public sealed class PersonalPlanTests {
    private readonly Guid _owner = Guid.NewGuid();
    private readonly RecipeId _recipe = RecipeId.New();
    private readonly IMealPlanWriteRepository _plans = Substitute.For<IMealPlanWriteRepository>();
    private readonly IMealPlanCompositionReader _composition = Substitute.For<IMealPlanCompositionReader>();
    private readonly ICurrentUserAccessService _access = Substitute.For<ICurrentUserAccessService>();
    private readonly Dictionary<RecipeId, MealPlanRecipeSnapshot> _available = [];
    private readonly PersonalPlanMealInput[] _meals;

    public PersonalPlanTests() {
        _meals = [new(1, "Lunch", _recipe.Value, 1), new(2, "Lunch", _recipe.Value, 1)];
        _available.Add(_recipe, new MealPlanRecipeSnapshot(_recipe, "Soup", 2, [
            new(ProductId: null, 300, "Tomato", MeasurementUnit.G, Category: null),
            new(ProductId: null, 0, "Pepper", BaseUnit: null, Category: null) { IsText = true, AmountText = "to taste" },
        ], TotalCalories: 450) { ServingRevision = new string('a', 64) });
        _composition.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), new UserId(_owner), CancellationToken.None)
            .Returns(_available);
        _composition.GetVisibleRecipeSummariesAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), Arg.Any<UserId>(), CancellationToken.None)
            .Returns(_available);
    }

    [Fact]
    public async Task Preview_ScalesRepeatedUsesAndKeepsTextAndFreeDays_OnlyConfirmationWrites() {
        PersonalPlanPreviewModel preview = await PreviewAsync();
        Assert.Equal(7, preview.Plan.Days.Count);
        Assert.Empty(preview.Plan.Days[2].Meals);
        Assert.Equal(225, Assert.Single(preview.Plan.Days[0].Meals).Calories);
        Assert.Equal(_available[_recipe].ServingRevision, Assert.Single(preview.Plan.Days[0].Meals).RecipeServingRevision);
        Assert.Equal(300, Assert.Single(preview.Ingredients, item => string.Equals(item.Name, "Tomato", StringComparison.Ordinal)).Amount);
        Assert.Equal(2, preview.Ingredients.Count(item => string.Equals(item.Note, "to taste", StringComparison.Ordinal) && item.Amount is null));
        Assert.Empty(_plans.ReceivedCalls());

        MealPlanModel saved = ResultAssert.Success(await SaveAsync(preview.Plan.Revision));
        MealPlanMealModel first = Assert.Single(saved.Days[0].Meals);
        MealPlanMealModel second = Assert.Single(saved.Days[1].Meals);
        Assert.Multiple(
            () => Assert.False(saved.IsCurated),
            () => Assert.Null(saved.Revision),
            () => Assert.Equal(saved.Id, saved.SavedPlanId),
            () => Assert.Null(saved.StartDate),
            () => Assert.Null(saved.ScheduleRevision),
            () => Assert.Equal("Soup", first.RecipeName),
            () => Assert.Equal(_available[_recipe].ServingRevision, first.RecipeServingRevision),
            () => Assert.Equal(225, first.Calories),
            () => Assert.Equal(_recipe.Value, second.RecipeId),
            () => Assert.False(saved.Days[0].HasUnavailableMeals),
            () => Assert.Empty(saved.Days[2].Meals));
        await _plans.Received(1).AddAsync(Arg.Is<MealPlan>(plan => plan.UserId == new UserId(_owner) &&
            plan.Id.Value == saved.Id && !plan.IsCurated), CancellationToken.None);
    }

    [Theory]
    [InlineData("amount")]
    [InlineData("ingredient")]
    [InlineData("servingRevision")]
    [InlineData("access")]
    [InlineData("hidden")]
    [InlineData("incomplete")]
    [InlineData("missing")]
    [InlineData("slot")]
    public async Task Confirmation_MissingOrStaleVersion_DoesNotWrite(string change) {
        string? revision = (await PreviewAsync()).Plan.Revision;
        MealPlanRecipeSnapshot recipe = _available[_recipe];
        switch (change) {
            case "amount": _available[_recipe] = recipe with { Servings = 3 }; break;
            case "ingredient": _available[_recipe] = recipe with { Ingredients = [recipe.Ingredients[0] with { Name = "Onion" }] }; break;
            case "servingRevision": _available[_recipe] = recipe with { ServingRevision = new string('b', 64) }; break;
            case "access": _available.Clear(); break;
            case "hidden": _available[_recipe] = recipe with { HasHiddenIngredients = true }; break;
            case "incomplete": _available[_recipe] = recipe with { IngredientStatus = RecipeIngredientStatus.GraphLimitExceeded }; break;
            case "missing": revision = null; break;
            case "slot": _meals[1] = _meals[1] with { Day = 4 }; break;
        }
        Result<MealPlanModel> result = await SaveAsync(revision);
        Assert.True(result.IsFailure);
        Assert.Equal("MealPlan.PersonalPlanChanged", result.Error.Code);
        Assert.Empty(_plans.ReceivedCalls());
    }

    [Fact]
    public async Task Confirmation_ChangedRowOrderPreservesComposition() {
        string? revision = (await PreviewAsync()).Plan.Revision;
        MealPlanRecipeSnapshot original = _available[_recipe];
        _available[_recipe] = original with { Ingredients = [.. original.Ingredients.Reverse()] };
        Assert.True((await SaveAsync(revision)).IsSuccess);
    }

    [Fact]
    public async Task Confirmation_OtherOwnerWithSameRecipeAccess_CannotReusePreview() {
        string? revision = (await PreviewAsync()).Plan.Revision;
        var other = Guid.NewGuid();
        _composition.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), new UserId(other), CancellationToken.None)
            .Returns(_available);
        Result<MealPlanModel> result = await new CreatePersonalMealPlanCommandHandler(_plans, _composition, _access, new Inline())
            .Handle(new CreatePersonalMealPlanCommand(other, "Menu", _meals, revision), CancellationToken.None);
        Assert.True(result.IsFailure);
        Assert.Equal("MealPlan.PersonalPlanChanged", result.Error.Code);
        Assert.Empty(_plans.ReceivedCalls());
    }

    [Theory]
    [InlineData(0, "Lunch", 1)]
    [InlineData(8, "Lunch", 1)]
    [InlineData(1, "Lunch", 1)]
    [InlineData(2, "1", 1)]
    [InlineData(2, "Lunch", 0)]
    [InlineData(2, "Lunch", 101)]
    public async Task InvalidOrDuplicateSlot_StopsBeforeComposition(int day, string type, int servings) {
        _meals[1] = new PersonalPlanMealInput(day, type, _recipe.Value, servings);
        Result<PersonalPlanPreviewModel> result = await new PreviewPersonalMealPlanQueryHandler(_composition, _access, new Inline())
            .Handle(new PreviewPersonalMealPlanQuery(_owner, "Menu", _meals), CancellationToken.None);
        Assert.True(result.IsFailure);
        Assert.Empty(_composition.ReceivedCalls());
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task PersonalProducts_ScaleInOwnUnitAndSaveWithOrWithoutRecipe(bool withRecipe) {
        var id = ProductId.New();
        var product = new MealPlanProductSnapshot(id, "Milk", Category: null, MeasurementUnit.Ml, 200, 3, 120, 6, 4, Carbs: null);
        _composition.GetVisibleProductsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), new UserId(_owner), CancellationToken.None)
            .Returns(new Dictionary<Guid, MealPlanProductSnapshot> { [id.Value] = product });
        PersonalPlanMealInput[] meals = withRecipe ? _meals : [];
        PersonalPlanProductInput[] products = [new(1, "Lunch", id.Value, 150, "ML", 3), new(4, "Snack", id.Value, 50, "ML", 3)];
        var preview = new PreviewPersonalMealPlanQuery(_owner, "Menu", meals) { Products = products };
        PersonalPlanPreviewModel result = ResultAssert.Success(await new PreviewPersonalMealPlanQueryHandler(_composition, _access, new Inline())
            .Handle(preview, CancellationToken.None));
        MealPlanProductModel first = Assert.Single(result.Plan.Days[0].Products);
        Assert.Equal(90, first.Calories);
        Assert.Equal(4.5, first.Proteins);
        Assert.Equal(3, first.Fats);
        Assert.Null(first.Carbs);
        Assert.Equal(200, Assert.Single(result.Ingredients, item => item.ProductId == id).Amount);
        var command = new CreatePersonalMealPlanCommand(_owner, "Menu", meals, result.Plan.Revision) { Products = products };
        MealPlanModel saved = ResultAssert.Success(await new CreatePersonalMealPlanCommandHandler(_plans, _composition, _access, new Inline())
            .Handle(command, CancellationToken.None));
        Assert.Equal(7, saved.Days.Count);
        Assert.Equal(90, Assert.Single(saved.Days[0].Products).Calories);
        Assert.Equal(50, Assert.Single(saved.Days[3].Products).Amount);
        Assert.Equal(withRecipe ? 1 : 0, saved.Days[0].Meals.Count);
        Assert.Empty(saved.Days[2].Products);
    }

    [Theory]
    [InlineData("unit")]
    [InlineData("nutrition")]
    [InlineData("hidden")]
    [InlineData("revision")]
    public async Task ChangedProductCannotBeSavedFromEarlierPreview(string change) {
        var id = ProductId.New();
        var product = new MealPlanProductSnapshot(id, "Pear", Category: null, MeasurementUnit.G, 100, 1, 50, 1, 0, 12);
        var catalog = new Dictionary<Guid, MealPlanProductSnapshot> { [id.Value] = product };
        _composition.GetVisibleProductsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), new UserId(_owner), CancellationToken.None)
            .Returns(catalog);
        PersonalPlanProductInput[] items = [new(2, "Lunch", id.Value, 75, "G", 1)];
        PersonalPlanPreviewModel preview = ResultAssert.Success(await new PreviewPersonalMealPlanQueryHandler(_composition, _access, new Inline())
            .Handle(new PreviewPersonalMealPlanQuery(_owner, "Menu", []) { Products = items }, CancellationToken.None));
        switch (change) {
            case "unit": catalog[id.Value] = product with { Unit = MeasurementUnit.Pcs }; break;
            case "nutrition": catalog[id.Value] = product with { Calories = 60 }; break;
            case "hidden": catalog.Clear(); break;
            case "revision": catalog[id.Value] = product with { MeasurementRevision = 2 }; break;
        }
        var command = new CreatePersonalMealPlanCommand(_owner, "Menu", [], preview.Plan.Revision) { Products = items };
        ResultAssert.Failure(await new CreatePersonalMealPlanCommandHandler(_plans, _composition, _access, new Inline())
            .Handle(command, CancellationToken.None), "MealPlan.PersonalPlanChanged");
        Assert.Empty(_plans.ReceivedCalls());
    }

    [Fact]
    public async Task Products_RejectEmptyDuplicateOrInvalidAmountsBeforeReading() {
        var item = new PersonalPlanProductInput(1, "Lunch", Guid.NewGuid(), 1, "G", 1);
        PersonalPlanProductInput[][] invalid = [
            [], [item, item], [item with { Amount = double.NaN }], [item with { Amount = 0 }], [item with { Amount = 100001 }],
            [.. Enumerable.Range(0, 11).Select(_ => item with { ProductId = Guid.NewGuid() })],
        ];
        foreach (PersonalPlanProductInput[] products in invalid) {
            ResultAssert.Failure(await new PreviewPersonalMealPlanQueryHandler(_composition, _access, new Inline())
                .Handle(new PreviewPersonalMealPlanQuery(_owner, "Menu", []) { Products = products }, CancellationToken.None),
                "MealPlan.InvalidPersonalPlan");
        }
        Assert.Empty(_composition.ReceivedCalls());
    }

    private async Task<PersonalPlanPreviewModel> PreviewAsync() =>
        ResultAssert.Success(await new PreviewPersonalMealPlanQueryHandler(_composition, _access, new Inline())
            .Handle(new PreviewPersonalMealPlanQuery(_owner, "Menu", _meals), CancellationToken.None));

    private Task<Result<MealPlanModel>> SaveAsync(string? revision) =>
        new CreatePersonalMealPlanCommandHandler(_plans, _composition, _access, new Inline())
            .Handle(new CreatePersonalMealPlanCommand(_owner, "Menu", _meals, revision), CancellationToken.None);

    private sealed class Inline : IMealPlanCatalogTransactionRunner, IReadSnapshotExecutor {
        public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
            operation(cancellationToken);

        public Task<T> ExecuteAsync<T>(ReadSnapshotBudget budget, Func<CancellationToken, Task<T>> operation,
            CancellationToken cancellationToken = default) => operation(cancellationToken);
    }
}
