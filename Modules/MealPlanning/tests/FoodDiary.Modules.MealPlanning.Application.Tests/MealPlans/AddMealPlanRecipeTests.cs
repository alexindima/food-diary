using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AddMealPlanRecipe;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public sealed class AddMealPlanRecipeTests {
    private readonly UserId _owner = UserId.New();
    private readonly MealPlanRecipeSnapshot _original =
        new(RecipeId.New(), "Salad", 1, [], TotalCalories: 200) { ServingRevision = new string('a', 64) };
    private readonly MealPlanRecipeSnapshot _recipe =
        new(RecipeId.New(), "Soup", 2, [], TotalCalories: 600, TotalProteins: 12) { ServingRevision = new string('b', 64) };
    private readonly MealPlan _plan;
    private readonly IMealPlanWriteRepository _plans = Substitute.For<IMealPlanWriteRepository>();
    private readonly IMealPlanCompositionReader _composition = Substitute.For<IMealPlanCompositionReader>();
    private readonly Dictionary<RecipeId, MealPlanRecipeSnapshot> _recipes;

    public AddMealPlanRecipeTests() {
        var source = MealPlan.CreateCurated("Menu", description: null, DietType.Balanced, 3, targetCaloriesPerDay: null);
        source.AddDay(1).AddMeal(MealType.Lunch, _original.Id).SetRecipeSnapshot(_original);
        source.AddDay(2).AddMeal(MealType.Breakfast, _original.Id).SetRecipeSnapshot(_original);
        source.AddDay(3).AddMeal(MealType.Lunch, _original.Id).SetRecipeSnapshot(_original);
        _plan = source.Adopt(_owner);
        _plans.GetPersonalAsync(_plan.Id, _owner, bySource: false, includeDays: true, CancellationToken.None).Returns(_plan);
        _recipes = new Dictionary<RecipeId, MealPlanRecipeSnapshot> { [_original.Id] = _original, [_recipe.Id] = _recipe };
        _composition.GetVisibleRecipeSummariesAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), _owner, CancellationToken.None)
            .Returns(_recipes);
        _composition.GetRecipeSnapshotsAsync(Arg.Any<IReadOnlyCollection<RecipeId>>(), _owner, CancellationToken.None)
            .Returns(_recipes);
    }

    [Fact]
    public async Task ActiveCopy_AddAndReplaceTogether_KeepOtherSlotsAndRecalculateTotals() {
        _plan.Start(new DateOnly(2028, 3, 1));
        MealPlanModel before = Read();
        AddMealPlanRecipeCommand edit = Command();
        MealPlanModel changed = ResultAssert.Success(await SaveAsync(edit));
        MealPlanMealModel first = Assert.Single(changed.Days[0].Meals);
        MealPlanMealModel added = changed.Days[1].Meals[1];
        Assert.Multiple(
            () => Assert.Equal(before.SourcePlanId, changed.SourcePlanId),
            () => Assert.Equal(before.StartDate, changed.StartDate),
            () => Assert.NotEqual(before.Revision, changed.Revision, StringComparer.Ordinal),
            () => Assert.Equal(Read().Revision, changed.Revision, StringComparer.Ordinal),
            () => Assert.NotEqual(before.Days[0].Meals[0].Id, first.Id),
            () => Assert.Equal(_recipe.Id.Value, first.RecipeId),
            () => Assert.Equal(600, first.Calories),
            () => Assert.Equal(300, added.Calories),
            () => Assert.Equal(6, added.Proteins),
            () => Assert.Equal(433.3, changed.AverageCaloriesPerDay),
            () => Assert.Equal(before.Days[1].Meals[0], changed.Days[1].Meals[0]),
            () => Assert.Equal(before.Days[2].Meals[0], Assert.Single(changed.Days[2].Meals)));
        Assert.Equal(MealPlanErrors.PersonalPlanChanged, (await SaveAsync(edit)).Error);

        MealPlanModel resized = ResultAssert.Success(await SaveAsync(Command() with { Days = [new(1, 3, Replace: true)] }));
        MealPlanMealModel same = Assert.Single(resized.Days[0].Meals);
        Assert.Equal(first.Id, same.Id);
        Assert.Equal(900, same.Calories);
        Assert.NotEqual(changed.Revision, resized.Revision, StringComparer.Ordinal);
    }

    [Theory]
    [InlineData("planRevision")]
    [InlineData("recipeRevision")]
    [InlineData("schedule")]
    [InlineData("existingRecipe")]
    [InlineData("hidden")]
    [InlineData("revoked")]
    [InlineData("hiddenIngredient")]
    [InlineData("occupied")]
    [InlineData("empty")]
    [InlineData("ambiguous")]
    public async Task Conflicts_LeaveEverySelectedDayUntouched(string reason) {
        AddMealPlanRecipeCommand command = Command();
        MealPlanMeal existing = _plan.Days.First().Meals.Single();
        switch (reason) {
            case "planRevision": command = command with { ExpectedRevision = new string('e', 64) }; break;
            case "recipeRevision": command = command with { ExpectedRecipeRevision = new string('f', 64) }; break;
            case "schedule": _plan.Start(new DateOnly(2028, 3, 1)); break;
            case "existingRecipe": existing.SetRecipeSnapshot(_original with { ServingRevision = new string('c', 64) }); break;
            case "hidden":
                existing.SetRecipeSnapshot(snapshot: null);
                Assert.Null(Read().Revision);
                break;
            case "revoked": _recipes.Remove(_recipe.Id); break;
            case "hiddenIngredient": _recipes[_recipe.Id] = _recipe with { HasHiddenIngredients = true }; break;
            case "occupied": command = command with { Days = [new(2, 1, Replace: false), new(1, 1, Replace: false)] }; break;
            case "empty": command = command with { Days = [new(1, 2, Replace: true), new(2, 1, Replace: true)] }; break;
            case "ambiguous":
                _plan.Days.First().AddMeal(MealType.Lunch, _original.Id).SetRecipeSnapshot(_original);
                command = Command();
                break;
        }
        DateTime? modified = _plan.ModifiedOnUtc;
        Assert.Equal(MealPlanErrors.PersonalPlanChanged, (await SaveAsync(command)).Error);
        Assert.Equal(modified, _plan.ModifiedOnUtc);
        Assert.Contains(existing, _plan.Days.First().Meals);
        Assert.Single(_plan.Days.ElementAt(1).Meals);
    }

    [Fact]
    public async Task LastDayExceedsCombinedIngredientLimit_NoEarlierDayIsChanged() {
        var item = new MealPlanRecipeIngredientSnapshot(ProductId: null, 100_000, "Rice", MeasurementUnit.G, Category: null);
        _recipes[_original.Id] = _original with { Ingredients = [item] };
        _recipes[_recipe.Id] = _recipe with { Ingredients = [item with { Amount = 600_000 }] };
        AddMealPlanRecipeCommand command = Command();
        ResultAssert.Failure(await SaveAsync(command), "ShoppingList.InvalidGeneratedQuantity");
        Assert.Equal(command.ExpectedRevision, Read().Revision, StringComparer.Ordinal);
        Assert.Null(_plan.ModifiedOnUtc);
        Assert.Single(_plan.Days.ElementAt(1).Meals);
    }

    [Fact]
    public async Task OutOfPlanDayAndForeignOwner_FailBeforeRecipeLookup() {
        ResultAssert.Failure(await SaveAsync(Command() with { Days = [new(4, 1, Replace: false)] }), "MealPlan.InvalidPersonalPlan");
        ResultAssert.Failure(await SaveAsync(Command() with { UserId = Guid.NewGuid() }), "MealPlan.NotFound");
        ResultAssert.Failure(await SaveAsync(Command() with { PlanId = _plan.SourcePlanId!.Value.Value }), "MealPlan.NotFound");
        Assert.Empty(_composition.ReceivedCalls());
        Assert.Null(_plan.ModifiedOnUtc);
    }

    [Fact]
    public async Task MissingRevisionOrInvalidInputs_NeverReadOrMutatePlan() {
        AddMealPlanRecipeCommand command = Command();
        var validator = new AddMealPlanRecipeCommandValidator();
        Assert.True((await validator.ValidateAsync(command)).IsValid);
        AddMealPlanRecipeCommand[] invalid = [
            command with { ExpectedRevision = null! },
            command with { ExpectedRecipeRevision = string.Empty },
            command with { PlanId = Guid.Empty },
            command with { RecipeId = Guid.Empty },
            command with { MealType = "Other" },
            command with { Days = [] },
            command with { Days = [new(1, 1, Replace: true), new(1, 2, Replace: true)] },
            command with { Days = [new(32, 1, Replace: false)] },
            command with { Days = [new(1, 101, Replace: true)] },
            command with { Days = [new(1, 0, Replace: true)] },
        ];
        foreach (AddMealPlanRecipeCommand request in invalid) {
            Assert.False((await validator.ValidateAsync(request)).IsValid);
            ResultAssert.Failure(await SaveAsync(request));
        }
        Assert.Empty(_plans.ReceivedCalls());
        Assert.Empty(_composition.ReceivedCalls());
    }

    private MealPlanModel Read() => _plan.ToModel().WithPersonalRevision(_owner.Value);

    private AddMealPlanRecipeCommand Command() => new(_owner.Value, _plan.Id.Value, _recipe.Id.Value, _recipe.ServingRevision!,
        "Lunch", [new(1, 2, Replace: true), new(2, 1, Replace: false)], Read().Revision!);

    private Task<Result<MealPlanModel>> SaveAsync(AddMealPlanRecipeCommand command) =>
        new AddMealPlanRecipeCommandHandler(_plans, _composition, Substitute.For<ICurrentUserAccessService>())
            .Handle(command, CancellationToken.None);
}
