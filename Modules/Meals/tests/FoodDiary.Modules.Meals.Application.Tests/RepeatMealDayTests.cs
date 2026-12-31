using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteMeals.Queries.ReadMealFavoriteIds;
using FoodDiary.Modules.Favorites.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Meals.Application.Abstractions.Common;
using FoodDiary.Modules.Meals.Application.Commands.RepeatMealDay;
using FoodDiary.Modules.Meals.Application.Commands.UndoRepeatedMealDay;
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
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Meals.Application.Tests;

[ExcludeFromCodeCoverage]
public sealed class RepeatMealDayTests {
    private const string Zone = "Europe/Berlin";
    private readonly UserId _owner = UserId.New();
    private readonly IUserCalendarProfileReadService _profiles = Substitute.For<IUserCalendarProfileReadService>();
    private readonly IMealDayRepeatStore _store = Substitute.For<IMealDayRepeatStore>();
    private readonly IMealWriteRepository _writes = Substitute.For<IMealWriteRepository>();
    private readonly IMealDayUndoProtector _undo = Substitute.For<IMealDayUndoProtector>();
    private readonly IMealAchievementEvaluationRequest _outbox = Substitute.For<IMealAchievementEvaluationRequest>();
    private readonly TimeProvider _clock = Substitute.For<TimeProvider>();
    private readonly DateTimeOffset _now = new(2026, 3, 29, 10, 0, 0, TimeSpan.Zero);
    private readonly Meal _source;
    private readonly RepeatMealDayCommand _command;
    private readonly RepeatMealDayCommandHandler _handler;

    public RepeatMealDayTests() {
        _source = Meal.Create(_owner, new DateTime(2026, 3, 28, 7, 15, 0, DateTimeKind.Utc), MealType.Breakfast, "Private");
        _source.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(100));
        _profiles.GetCalendarProfileAsync(_owner, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(_owner.Value, Zone)));
        _clock.GetUtcNow().Returns(_now);
        _undo.Protect(_owner, Arg.Any<MealDayUndoReceipt>()).Returns("receipt");
        IMealNutritionService nutrition = Substitute.For<IMealNutritionService>();
        nutrition.CalculateAsync(Arg.Any<Meal>(), _owner, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new MealNutritionSummary(100, 1, 2, 3, 4, 0)));
        _handler = new RepeatMealDayCommandHandler(_profiles, _store, _writes, nutrition, _undo, _outbox, _clock);
        _command = new RepeatMealDayCommand(_owner.Value, new DateOnly(2026, 3, 28), new DateOnly(2026, 3, 29), Zone,
            [Item(_source)], []);
        Lock(_source);
    }

    [Fact]
    public async Task PreservesWallClockAndBindsReceiptToScaledCopiesAsync() {
        RepeatedMealDayModel result = ResultAssert.Success(await _handler.Handle(_command, CancellationToken.None));
        Assert.Equal(new RepeatedMealDayModel("receipt", _now.AddSeconds(30).UtcDateTime, 1), result);
        Meal meal = Assert.IsType<Meal>(Assert.Single(_writes.ReceivedCalls()).GetArguments()[0]);
        Assert.NotEqual(_source.Id, meal.Id);
        Assert.Null(meal.Comment);
        Assert.Equal(150, Assert.Single(meal.Items).Amount);
        Assert.Equal(new DateTime(2026, 3, 29, 6, 15, 0, DateTimeKind.Utc), meal.Date);
        _undo.Received(1).Protect(_owner, Arg.Is<MealDayUndoReceipt>(receipt =>
            receipt.ExpiresUtc == result.UndoUntilUtc && receipt.Entries.Count == 1 &&
            receipt.Entries[0] == new MealDayUndoEntry(meal.Id, meal.GetEditRevision())));
        await _outbox.Received(1).EnqueueAsync(_owner, Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(null)]
    [InlineData("Invalid/Profile")]
    [InlineData("Europe/Kiev")]
    public async Task UsesClientCalendarForMissingOrInvalidZoneAndAllowsEquivalentAliasAsync(string? profileZone) {
        _profiles.GetCalendarProfileAsync(_owner, Arg.Any<CancellationToken>())
            .Returns(Result.Success(new UserCalendarProfileModel(_owner.Value, profileZone)));
        RepeatMealDayCommand command = _command with { TimeZoneId = "Europe/Kyiv" };
        ResultAssert.Success(await _handler.Handle(command, CancellationToken.None));
        Meal copy = Assert.IsType<Meal>(Assert.Single(_writes.ReceivedCalls()).GetArguments()[0]);
        Assert.Equal(new DateTime(2026, 3, 29, 6, 15, 0, DateTimeKind.Utc), copy.Date);
    }

    [Fact]
    public async Task RefusesAChangedProfileOrASourceMovedToAnotherDayAsync() {
        ResultAssert.Failure(await _handler.Handle(_command with { TimeZoneId = "America/New_York" }, CancellationToken.None), "Meal.Changed");
        Assert.Empty(_store.ReceivedCalls());
        RepeatMealDayCommand wrongDay = _command with { SourceDate = _command.SourceDate.AddDays(-1) };
        ResultAssert.Failure(await _handler.Handle(wrongDay, CancellationToken.None), "Meal.Changed");
        Assert.Empty(_writes.ReceivedCalls());
    }

    [Fact]
    public async Task InvalidTimeForSecondMealLeavesWholeBatchUntouchedAsync() {
        var missingHour = Meal.Create(_owner, new DateTime(2026, 3, 28, 1, 30, 0, DateTimeKind.Utc));
        Lock(_source, missingHour);
        RepeatMealDayCommand command = _command with { Items = [Item(_source), Item(missingHour)] };
        ResultAssert.Failure(await _handler.Handle(command, CancellationToken.None), "Validation.Invalid");
        Assert.Empty(_writes.ReceivedCalls());
        Assert.Empty(_outbox.ReceivedCalls());
    }

    [Fact]
    public async Task InvalidRowsAndReusedIdsNeverAcquireTheLockAsync() {
        RepeatMealDayItem item = Item(_source);
        RepeatMealDayCommand[] invalid = [
            _command with { Items = [null!] },
            _command with { Items = [item, item] },
            _command with { Items = [item with { ExpectedRevision = null! }] },
            _command with { Items = [item with { Servings = 0.26 }] },
            _command with { TargetMeals = [null!] },
            _command with { TargetMeals = [new RepeatMealDayVersion(item.MealId, item.ExpectedRevision)] },
            _command with { TargetDate = _command.SourceDate },
            _command with { SourceDate = DateOnly.MinValue },
            _command with { TargetDate = DateOnly.MaxValue },
            _command with { TimeZoneId = "invalid" },
        ];
        foreach (RepeatMealDayCommand command in invalid) {
            ResultAssert.Failure(await _handler.Handle(command, CancellationToken.None), "Validation.Invalid");
        }
        Assert.Empty(_store.ReceivedCalls());
        Assert.Empty(_writes.ReceivedCalls());
    }

    [Fact]
    public async Task RequiresConfirmationForScaledDuplicateOnlyAfterCheckingTargetVersionAsync() {
        var target = Meal.Create(_owner, _source.Date.AddDays(1), _source.MealType);
        ProductId product = _source.Items.Single().ProductId!.Value;
        target.AddProduct(product, ProductUnitQuantity.FromUnits(50));
        target.AddProduct(product, ProductUnitQuantity.FromUnits(100));
        Lock(_source, target);
        RepeatMealDayCommand command = _command with { TargetMeals = [new RepeatMealDayVersion(target.Id.Value, target.GetEditRevision())] };
        ResultAssert.Failure(await _handler.Handle(_command, CancellationToken.None), "Meal.Changed");
        ResultAssert.Failure(await _handler.Handle(command, CancellationToken.None), "Meal.Changed");
        Assert.Empty(_writes.ReceivedCalls());
        RepeatMealDayCommand confirmed = command with { Items = [Item(_source) with { AllowDuplicate = true }] };
        ResultAssert.Success(await _handler.Handle(confirmed, CancellationToken.None));
        target.UpdateComment("edited");
        ResultAssert.Failure(await _handler.Handle(confirmed, CancellationToken.None), "Meal.Changed");
        Assert.Single(_writes.ReceivedCalls());
    }

    [Fact]
    public void MatchesOnlyQuantitiesFromTheSameProductMeasurement() {
        var product = ProductId.New();
        MealComposition recorded = ProductMeal(MeasurementUnit.G, 1);
        Assert.True(recorded.Matches(ProductMeal(MeasurementUnit.G, 1)));
        Assert.False(recorded.Matches(ProductMeal(MeasurementUnit.Ml, 1)));
        Assert.False(recorded.Matches(ProductMeal(MeasurementUnit.G, 2)));

        MealComposition ProductMeal(MeasurementUnit unit, int revision) {
            var meal = Meal.Create(_owner, _source.Date, MealType.Breakfast);
            meal.AddProduct(product, ProductUnitQuantity.FromUnits(100))
                .ApplyProductSnapshot("Milk", imageUrl: null, unit, 100, 50, 3, 2, 5, 0, 0, measurementRevision: revision);
            return new MealComposition(meal);
        }
    }

    [Theory]
    [InlineData(350d, 120d, false)]
    [InlineData(null, 120d, false)]
    [InlineData(200d, 170d, false)]
    [InlineData(200d, 120d, true)]
    public async Task ScaledRecipeRequiresConfirmationOnlyForMatchingRecordedServingAsync(
        double? targetGrams, double targetCalories, bool duplicate) {
        var recipe = RecipeId.New();
        var source = Meal.Create(_owner, _source.Date, MealType.Lunch);
        source.AddRecipe(recipe, RecipeServingQuantity.FromServings(1))
            .ApplyRecipeSnapshot("Soup", imageUrl: null, 2, 240, 12, 6, 40, 4, 0, totalGrams: 400);
        var target = Meal.Create(_owner, _source.Date.AddDays(1), MealType.Lunch);
        target.AddRecipe(recipe, RecipeServingQuantity.FromServings(1.5))
            .ApplyRecipeSnapshot("Renamed soup", imageUrl: null, 1, targetCalories, 6, 3, 20, 2, 0, totalGrams: targetGrams);
        Lock(source, target);
        RepeatMealDayCommand command = _command with {
            Items = [Item(source)],
            TargetMeals = [new RepeatMealDayVersion(target.Id.Value, target.GetEditRevision())],
        };
        Result<RepeatedMealDayModel> result = await _handler.Handle(command, CancellationToken.None);
        if (duplicate) {
            ResultAssert.Failure(result, "Meal.Changed");
            Assert.Empty(_writes.ReceivedCalls());
        } else {
            ResultAssert.Success(result);
            Meal copy = Assert.IsType<Meal>(Assert.Single(_writes.ReceivedCalls()).GetArguments()[0]);
            Assert.Equal(200, Assert.Single(copy.Items).SnapshotRecipeGramsPerServing);
        }
    }

    [Theory]
    [InlineData("unchanged", null)]
    [InlineData("changed", "Recipe.ServingConflict")]
    [InlineData("hidden", "Recipe.NotAccessible")]
    [InlineData("duplicate", "Meal.Changed")]
    [InlineData("recorded", "Meal.Changed")]
    [InlineData("different-weight", null)]
    public async Task LegacyRecipeIsVerifiedAtOriginalQuantityBeforeCopyingTheBatchAsync(string scenario, string? error) {
        Assert.Single(_source.Items).ApplyProductSnapshot("Milk", imageUrl: null, MeasurementUnit.G, 100, 50, 3, 1, 7, 0, 0);
        var source = Meal.Create(_owner, _source.Date.AddHours(5), MealType.Lunch);
        var recipe = new RecipeNutritionSnapshot(RecipeId.New(), "Rice", ImageUrl: null, 3, 400, 10, 0, 80,
            scenario is "changed" ? 5 : 4, 0, ProductNutrient.None, "current") { TotalGrams = 600 };
        source.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1));
        source.AddProduct(ProductId.New(), ProductUnitQuantity.FromUnits(50))
            .ApplyProductSnapshot("Milk", imageUrl: null, MeasurementUnit.G, 100, 50, 3, 1, 7, 0, 0);
        source.ApplyNutrition(new MealNutritionUpdate(158.33, 4.83, 0.5, 30.17, 1.33, 0, IsAutoCalculated: true));
        RepeatMealDayCommand command = _command with { Items = [Item(_source), Item(source)] };
        if (scenario is "duplicate" or "recorded" or "different-weight") {
            var target = Meal.Create(_owner, source.Date.AddDays(1), MealType.Lunch);
            MealItem targetRecipe = target.AddRecipe(recipe.Id, RecipeServingQuantity.FromServings(1.5));
            if (scenario is not "duplicate") {
                targetRecipe.ApplyRecipeSnapshot("Rice", imageUrl: null, 3, 400, 10, 0, 80, 4, 0,
                    totalGrams: scenario is "different-weight" ? 900 : 600);
            }
            target.AddProduct(source.Items.Single(item => item.IsProduct).ProductId!.Value, ProductUnitQuantity.FromUnits(75))
                .ApplyProductSnapshot("Milk", imageUrl: null, MeasurementUnit.G, 100, 50, 3, 1, 7, 0, 0);
            Lock(_source, source, target);
            command = command with { TargetMeals = [new(target.Id.Value, target.GetEditRevision())] };
        } else {
            Lock(_source, source);
        }
        IRecipeNutritionReadService recipes = Substitute.For<IRecipeNutritionReadService>();
        recipes.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<RecipeId>>(), _owner, CancellationToken.None)
            .Returns(call => call.ArgAt<IEnumerable<RecipeId>>(0).Where(_ => scenario is not "hidden").ToDictionary(id => id, _ => recipe));
        IProductNutritionReadService products = Substitute.For<IProductNutritionReadService>();
        products.GetAccessibleByIdsAsync(Arg.Any<IEnumerable<ProductId>>(), _owner, CancellationToken.None)
            .Returns(new Dictionary<ProductId, ProductNutritionSnapshot>());
        var handler = new RepeatMealDayCommandHandler(
            _profiles, _store, _writes, new MealNutritionService(products, recipes), _undo, _outbox, _clock);

        Result<RepeatedMealDayModel> result = await handler.Handle(command, CancellationToken.None);

        if (error is not null) {
            ResultAssert.Failure(result, error);
            Assert.Empty(_writes.ReceivedCalls());
            Assert.Empty(_outbox.ReceivedCalls());
            return;
        }

        Assert.Equal(2, ResultAssert.Success(result).Count);
        Meal copy = Assert.IsType<Meal>(_writes.ReceivedCalls().Last().GetArguments()[0]);
        Assert.Equal(237.5, copy.TotalCalories);
        Assert.Equal(2, copy.TotalFiber);
        Assert.Equal(200, copy.Items.Single(i => i.IsRecipe).SnapshotRecipeGramsPerServing);
        Assert.True(copy.Items.Single(i => i.IsRecipe).HasNutritionSnapshot);
        Assert.False(source.Items.Single(i => i.IsRecipe).HasNutritionSnapshot);
    }

    [Fact]
    public void LegacyUnspecifiedMealTypeUsesTheSameOtherGroupAsPreview() {
        var legacy = Meal.Create(_owner, _source.Date);
        var other = Meal.Create(_owner, _source.Date.AddDays(1), MealType.Other);
        var id = ProductId.New();
        legacy.AddProduct(id, ProductUnitQuantity.FromUnits(15));
        other.AddProduct(id, ProductUnitQuantity.FromUnits(15));
        Assert.True(new MealComposition(legacy).Matches(new MealComposition(other)));
    }

    [Fact]
    public void AiMatchingIgnoresRejectedFoodsAndUsesTypeAndQuantities() {
        var first = Meal.Create(_owner, _source.Date, MealType.Breakfast);
        first.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, first.Date, notes: null, [
            MealAiItemData.Create("Rice", "Рис", 80, "g", 80, 1, 0, 16, 1, 0),
            MealAiItemData.Create("Other", nameLocal: null, 20, "g", 10, 1, 0, 2, 1, 0, resolution: MealAiItemResolution.Rejected),
        ]);
        var composition = new MealComposition(first);
        Assert.True(composition.Matches(Other(MealType.Breakfast, 80.0000001)));
        Assert.False(composition.Matches(Other(MealType.Dinner, 80)));
        Assert.False(composition.Matches(Other(MealType.Breakfast, 81)));

        MealComposition Other(MealType type, double amount) {
            var meal = Meal.Create(_owner, first.Date.AddDays(1), type);
            meal.AddAiSession(imageAssetId: null, AiRecognitionSource.Photo, meal.Date, notes: null, [
                MealAiItemData.Create("RICE", nameLocal: null, amount, "G", 80, 1, 0, 16, 1, 0),
            ]);
            return new MealComposition(meal);
        }
    }

    [Theory]
    [InlineData("expired")]
    [InlineData("edited")]
    [InlineData("missing")]
    [InlineData("favorite")]
    [InlineData("unchanged")]
    public async Task UndoRefusesPartialOrChangedBatchAsync(string scenario) {
        var other = Meal.Create(_owner, _source.Date.AddHours(2));
        var receipt = new MealDayUndoReceipt(_now.AddSeconds(30).UtcDateTime,
            [new(_source.Id, _source.GetEditRevision()), new(other.Id, other.GetEditRevision())]);
        _undo.Unprotect(_owner, "token").Returns(receipt);
        if (scenario is "edited") {
            other.UpdateComment("edited");
        }
        if (scenario is "expired") {
            _clock.GetUtcNow().Returns(_now, _now.AddSeconds(30));
        }
        IReadOnlyList<Meal> copies = scenario is "missing" ? [_source] : [_source, other];
        _store.LockForUndoAsync(_owner, Arg.Any<IReadOnlyCollection<MealId>>(), Arg.Any<CancellationToken>())
            .Returns(copies);
        ISender sender = Substitute.For<ISender>();
        var favorites = new Dictionary<MealId, FavoriteMealId>();
        if (scenario is "favorite") {
            favorites.Add(other.Id, FavoriteMealId.New());
        }
        sender.Send(Arg.Any<ReadMealFavoriteIdsQuery>(), Arg.Any<CancellationToken>()).Returns(favorites);
        var handler = new UndoRepeatedMealDayCommandHandler(
            Substitute.For<ICurrentUserAccessService>(), _store, _writes, _undo, sender, _clock);
        Result<int> result = await handler.Handle(new UndoRepeatedMealDayCommand(_owner.Value, "token"), CancellationToken.None);
        if (scenario is "unchanged") {
            Assert.Equal(2, ResultAssert.Success(result));
            await _writes.Received(2).DeleteAsync(Arg.Any<Meal>(), Arg.Any<CancellationToken>());
        } else {
            ResultAssert.Failure(result, "Meal.Changed");
            Assert.Empty(_writes.ReceivedCalls());
        }
    }

    private void Lock(params Meal[] meals) =>
        _store.LockForRepeatAsync(_owner, Arg.Any<IReadOnlyCollection<MealId>>(), Arg.Any<DateTime>(),
            Arg.Any<DateTime>(), Arg.Any<CancellationToken>()).Returns(meals);

    private static RepeatMealDayItem Item(Meal meal) =>
        new(meal.Id.Value, meal.GetEditRevision(), 1.5, AllowDuplicate: false);
}
