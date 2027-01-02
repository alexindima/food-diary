using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMealSelection;
using FoodDiary.Modules.Meals.Application.Services;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Domain.ValueObjects;
using FoodDiary.Modules.Meals.Service.Contracts.Models;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class RepeatMealSelectionTests {
    private readonly UserId _owner = UserId.New();
    private readonly IUserCalendarProfileReadService _profiles = Substitute.For<IUserCalendarProfileReadService>();
    private readonly IMealDayRepeatStore _store = Substitute.For<IMealDayRepeatStore>();
    private readonly IMealWriteRepository _writes = Substitute.For<IMealWriteRepository>();
    private readonly IMealDayUndoProtector _undo = Substitute.For<IMealDayUndoProtector>();
    private readonly IMealAchievementEvaluationRequest _outbox = Substitute.For<IMealAchievementEvaluationRequest>();
    private readonly IRecipeNutritionReadService _recipes = Substitute.For<IRecipeNutritionReadService>();
    private readonly DateTimeOffset _now = new(2026, 3, 29, 10, 0, 0, TimeSpan.Zero);
    private readonly Meal _source;
    private readonly MealItem _product;
    private readonly MealItem _recipe;
    private readonly MealAiItem _rice;
    private readonly RepeatMealSelectionCommand _command;
    private readonly RepeatMealSelectionCommandHandler _handler;

    public RepeatMealSelectionTests() {
        _source = Meal.Create(_owner, _now.AddDays(-1).UtcDateTime, MealType.Lunch, "Private", preMealSatietyLevel: 2);
        _product = _source.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        _product.ApplyProductSnapshot("Milk", imageUrl: null, MeasurementUnit.Ml, 100, 50, 3, 1, 7, 0, 0, ProductNutrient.Fiber, 3);
        _recipe = _source.AddRecipe(RecipeId.New(), RecipeServingQuantity.FromServings(1));
        _recipe.ApplyRecipeSnapshot("Toast", imageUrl: null, 2, 400, 12, 8, 70, 4, 0, totalGrams: 300);
        _source.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, _source.Date, "Photo notes", [
            new MealAiItemData("Rice", nameLocal: null, 100, "g", 120, 2, 0, 28, 1, 0),
            new MealAiItemData("Cake", nameLocal: null, 80, "g", 300, 6, 15, 32, 1, 0, resolution: MealAiItemResolution.Rejected),
        ]);
        _rice = Assert.Single(_source.AiSessions).Items.Single(i => i.Resolution == MealAiItemResolution.Accepted);
        _source.ApplyNutrition(new MealNutritionUpdate(370, 11, 5, 70, 3, 0, IsAutoCalculated: true));
        _profiles.GetCalendarProfileAsync(_owner, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(_owner.Value, "Europe/Berlin")));
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(_now);
        _undo.Protect(_owner, Arg.Any<MealDayUndoReceipt>()).Returns("receipt");
        IProductNutritionReadService products = Substitute.For<IProductNutritionReadService>();
        products.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), _owner, CancellationToken.None)
            .Returns(new Dictionary<ProductId, ProductNutritionSnapshot>());
        _recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), _owner, CancellationToken.None)
            .Returns(new Dictionary<RecipeId, RecipeNutritionSnapshot>());
        _handler = new RepeatMealSelectionCommandHandler(_profiles, _store, _writes, new MealNutritionService(products, _recipes),
            _undo, _outbox, clock);
        _command = new RepeatMealSelectionCommand(_owner.Value, _source.Id.Value, _now.UtcDateTime, "DINNER", _source.GetEditRevision());
        Lock(_source);
    }

    [Fact]
    public async Task AbsoluteAmountsUseRecordedSnapshotsAndScaleOnlySelectedAiFoodsAsync() {
        RepeatMealSelectionCommand selected = _command with { Items = [new(_product.Id.Value, 150), new(_rice.Id.Value, 50)] };
        RepeatedMealDayModel result = ResultAssert.Success(await _handler.Handle(selected, CancellationToken.None));
        Meal copy = WrittenMeal();
        MealItem product = Assert.Single(copy.Items);
        MealAiSession session = Assert.Single(copy.AiSessions);
        MealAiItem rice = Assert.Single(session.Items);
        Assert.Multiple(
            () => Assert.Equal(new RepeatedMealDayModel("receipt", _now.AddSeconds(30).UtcDateTime, 1), result),
            () => Assert.Equal(MealType.Dinner, copy.MealType),
            () => Assert.Equal(135, copy.TotalCalories),
            () => Assert.Equal(5.5, copy.TotalProteins),
            () => Assert.Equal(150, product.Amount),
            () => Assert.Equal(3, product.SnapshotProductRevision),
            () => Assert.Equal(ProductNutrient.Fiber, product.SnapshotUnknownNutrients),
            () => Assert.Equal(50, rice.Amount),
            () => Assert.Equal(60, rice.Calories),
            () => Assert.Null(copy.Comment),
            () => Assert.Null(session.Notes),
            () => Assert.Equal(0, copy.PreMealSatietyLevel),
            () => Assert.Equal(_command.ExpectedRevision, _source.GetEditRevision()));
        _undo.Received(1).Protect(_owner, Arg.Is<MealDayUndoReceipt>(receipt =>
            receipt.Entries.Single() == new MealDayUndoEntry(copy.Id, copy.GetEditRevision())));
        await _outbox.Received(1).EnqueueAsync(_owner, Arg.Any<CancellationToken>());
        await _store.Received(1).LockForRepeatAsync(_owner, Arg.Any<IReadOnlyCollection<MealId>>(),
            new DateTime(2026, 3, 28, 23, 0, 0, DateTimeKind.Utc),
            new DateTime(2026, 3, 29, 22, 0, 0, DateTimeKind.Utc), CancellationToken.None);
    }

    [Fact]
    public async Task SelectedRecipeMatchesSameServingAndQuantityRegardlessOfTimeAsync() {
        var target = Meal.Create(_owner, _command.TargetDate.AddHours(-5), MealType.Dinner);
        target.AddRecipe(_recipe.RecipeId!.Value, RecipeServingQuantity.FromServings(0.5)).CopySourceAndSnapshotFrom(_recipe);
        Lock(_source, target);
        RepeatMealSelectionCommand selection = _command with { Items = [new(_recipe.Id.Value, 0.5)] };
        ResultAssert.Failure(await _handler.Handle(selection, CancellationToken.None), "Meal.Duplicate");
        AssertNoWrites();
        ResultAssert.Success(await _handler.Handle(selection with { AllowDuplicate = true }, CancellationToken.None));
        Meal copy = WrittenMeal();
        MealItem toast = Assert.Single(copy.Items);
        Assert.Multiple(
            () => Assert.Empty(copy.AiSessions),
            () => Assert.Equal(0.5, toast.Amount),
            () => Assert.Equal(150, toast.SnapshotRecipeGramsPerServing),
            () => Assert.Equal(100, copy.TotalCalories));
    }

    [Fact]
    public async Task ManualTotalsAllowProportionalRepeatOnlyAsync() {
        _source.ApplyNutrition(new MealNutritionUpdate(400, 12, 6, 72, 4, 2, IsAutoCalculated: false, 400, 12, 6, 72, 4, 2));
        RepeatMealSelectionCommand command = _command with { ExpectedRevision = _source.GetEditRevision() };
        ResultAssert.Failure(await _handler.Handle(command with { Items = [new(_rice.Id.Value, 50)] }, CancellationToken.None),
            "Validation.Invalid");
        AssertNoWrites();
        ResultAssert.Success(await _handler.Handle(command with { Servings = 0.5 }, CancellationToken.None));
        Meal copy = WrittenMeal();
        Assert.Multiple(
            () => Assert.False(copy.IsNutritionAutoCalculated),
            () => Assert.Equal(200, copy.ManualCalories),
            () => Assert.Equal(1, copy.ManualAlcohol),
            () => Assert.Equal(2, copy.Items.Count),
            () => Assert.Equal(50, Assert.Single(Assert.Single(copy.AiSessions).Items).Amount));
    }

    [Fact]
    public async Task ValidateTheWholeSelectionBeforePersistingAnyCopyAsync() {
        Guid id = _product.Id.Value;
        Guid rejected = Assert.Single(_source.AiSessions).Items.Single(i => i.Resolution == MealAiItemResolution.Rejected).Id.Value;
        RepeatMealSelectionCommand[] invalid = [
            _command with { Items = [] },
            _command with { Items = [null!] },
            _command with { Items = [new(id, 50), new(id, 10)] },
            _command with { Items = [new(id, 50), new(Guid.NewGuid(), 10)] },
            _command with { Items = [new(id, 50), new(rejected, 20)] },
            _command with { Items = [new(id, 10)], Servings = 2 },
            _command with { Items = [new(id, 0)] },
            _command with { Items = [new(id, double.NaN)] },
            _command with { Items = [new(id, 1_000_001)] },
            _command with { Servings = 0.3 },
            _command with { ExpectedRevision = " " },
            _command with { MealType = "99" },
            _command with { TimeZoneId = "Invalid/Zone" },
            _command with { TargetDate = DateTime.SpecifyKind(_command.TargetDate, DateTimeKind.Unspecified) },
        ];
        foreach (RepeatMealSelectionCommand command in invalid) {
            ResultAssert.Failure(await _handler.Handle(command, CancellationToken.None), "Validation.Invalid");
        }
        ResultAssert.Failure(await _handler.Handle(_command with { ExpectedRevision = "stale", AllowDuplicate = true },
            CancellationToken.None), "Meal.Changed");
        ResultAssert.Failure(await _handler.Handle(_command with { TimeZoneId = "America/New_York" }, CancellationToken.None), "Meal.Changed");
        AssertNoWrites();
    }

    [Fact]
    public async Task SelectedLegacyRecipeIsVerifiedAgainstTheOriginalPortionsIncludingOmittedRowsAsync() {
        var first = new RecipeNutritionSnapshot(RecipeId.New(), "Soup", ImageUrl: null, 2, 400, 10, 0, 80, 4, 0, ProductNutrient.None, "current");
        RecipeNutritionSnapshot second = first with { Id = RecipeId.New(), Name = "Rice" };
        var source = Meal.Create(_owner, _source.Date);
        MealItem chosen = source.AddRecipe(first.Id, RecipeServingQuantity.FromServings(1));
        source.AddRecipe(second.Id, RecipeServingQuantity.FromServings(1));
        source.ApplyNutrition(new MealNutritionUpdate(400, 10, 0, 80, 4, 0, IsAutoCalculated: true));
        var recipes = new Dictionary<RecipeId, RecipeNutritionSnapshot> { [first.Id] = first, [second.Id] = second };
        _recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), _owner, CancellationToken.None)
            .Returns(call => call.ArgAt<IEnumerable<RecipeId>>(0).ToDictionary(id => id, id => recipes[id]));
        Lock(source);
        RepeatMealSelectionCommand command = _command with {
            MealId = source.Id.Value,
            ExpectedRevision = source.GetEditRevision(),
            Items = [new(chosen.Id.Value, 0.75)],
        };
        ResultAssert.Success(await _handler.Handle(command, CancellationToken.None));
        Meal copy = WrittenMeal();
        Assert.Equal(150, copy.TotalCalories);
        Assert.True(Assert.Single(copy.Items).HasNutritionSnapshot);
        Assert.False(chosen.HasNutritionSnapshot);
    }

    private void Lock(params Meal[] meals) =>
        _store.LockForRepeatAsync(_owner, Arg.Any<IReadOnlyCollection<MealId>>(), Arg.Any<DateTime>(),
            Arg.Any<DateTime>(), Arg.Any<CancellationToken>()).Returns(meals);

    private Meal WrittenMeal() => Assert.IsType<Meal>(Assert.Single(_writes.ReceivedCalls()).GetArguments()[0]);

    private void AssertNoWrites() => Assert.Multiple(
        () => Assert.Empty(_writes.ReceivedCalls()),
        () => Assert.Empty(_undo.ReceivedCalls()),
        () => Assert.Empty(_outbox.ReceivedCalls()));
}
