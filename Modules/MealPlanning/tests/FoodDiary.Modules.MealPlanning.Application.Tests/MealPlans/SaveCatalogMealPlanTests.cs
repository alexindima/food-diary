using FluentValidation.Results;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.SaveCatalogMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

[ExcludeFromCodeCoverage]
public sealed class SaveCatalogMealPlanTests {
    [Fact]
    public async Task ValidationFailures_UseCodesMappedToBadRequest() {
        var command = new SaveCatalogMealPlanCommand(Guid.Empty, string.Empty, new string('x', 2049), "Unknown", 32,
            double.NaN, IsPublished: true,
            [.. Enumerable.Range(0, 32).Select(_ => new CatalogDayInput(0,
                [.. Enumerable.Range(0, 21).Select(_ => new CatalogMealInput("Unknown", Guid.Empty, 101))]))]);

        ValidationResult result = await new SaveCatalogMealPlanCommandValidator().ValidateAsync(command);

        Assert.False(result.IsValid);
        Assert.All(result.Errors, error => Assert.StartsWith("Validation.", error.ErrorCode, StringComparison.Ordinal));
    }

    [Theory]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task Publication_RequiresEveryDayFilled_ButDraftMayBeIncomplete(bool published, bool valid) {
        var command = new SaveCatalogMealPlanCommand(Id: null, "Plan", Description: null, "Balanced", 2, TargetCaloriesPerDay: null, published, [new CatalogDayInput(1, [])]);
        ValidationResult result = await new SaveCatalogMealPlanCommandValidator().ValidateAsync(command);
        Assert.Equal(valid, result.IsValid);
    }

    [Fact]
    public void Revision_TracksEditableChildrenAndPublicationButIgnoresOrderingAndRecipeDetails() {
        var lunch = new MealPlanMealReadModel(Guid.NewGuid(), "Lunch", Guid.NewGuid(), "Soup", 1, 1, 120, 2, 3, 4);
        MealPlanMealReadModel snack = lunch with { Id = Guid.NewGuid(), MealType = "Snack" };
        var day = new MealPlanDayReadModel(Guid.NewGuid(), 1, [lunch, snack]);
        var plan = new MealPlanReadModel(Guid.NewGuid(), UserId: null, "Plan", Description: null, "Balanced", 2, 2000, IsCurated: false, [day]);
        string revision = CatalogMealPlanRevision.Compute(plan);

        Assert.True(CatalogMealPlanRevision.IsValid(revision));
        Assert.Equal(revision, CatalogMealPlanRevision.Compute(plan with {
            Days = [day with { Meals = [snack, lunch with { RecipeName = "Broth", RecipeTotalCalories = 175 }] }],
        }));
        Assert.NotEqual(revision, CatalogMealPlanRevision.Compute(plan with { IsCurated = true }), StringComparer.Ordinal);
        Assert.NotEqual(revision, CatalogMealPlanRevision.Compute(plan with { Days = [day with { DayNumber = 2 }] }), StringComparer.Ordinal);
        Assert.NotEqual(revision, CatalogMealPlanRevision.Compute(plan with {
            Days = [day with { Meals = [lunch with { Servings = 2 }, snack] }],
        }), StringComparer.Ordinal);
        Assert.NotEqual(revision, CatalogMealPlanRevision.Compute(plan with {
            Days = [day with { Meals = [lunch with { RecipeAccessible = false }, snack] }],
        }), StringComparer.Ordinal);
        Assert.NotEqual(revision, CatalogMealPlanRevision.Compute(plan with {
            Days = [day with { Meals = [lunch with { RecipeId = Guid.NewGuid() }, snack] }],
        }), StringComparer.Ordinal);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("invalid")]
    public async Task Revision_RequiredOnlyForAnUpdate(string? revision) {
        var command = new SaveCatalogMealPlanCommand(Guid.NewGuid(), "Plan", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsPublished: false, []) {
            ExpectedRevision = revision,
        };
        var validator = new SaveCatalogMealPlanCommandValidator();
        ValidationResult result = await validator.ValidateAsync(command);

        Assert.Equal(nameof(command.ExpectedRevision), Assert.Single(result.Errors).PropertyName);
        Assert.True((await validator.ValidateAsync(command with { Id = null })).IsValid);
    }

    [Fact]
    public async Task Save_RejectsMissingOrPrivateRecipeBeforeMutatingTemplate() {
        IMealPlanCatalogRepository catalog = Substitute.For<IMealPlanCatalogRepository>();
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        IMealPlanCatalogRecipeReader reader = Substitute.For<IMealPlanCatalogRecipeReader>();
        IMealPlanCompositionReader composition = Substitute.For<IMealPlanCompositionReader>();
        IMealPlanCatalogTransactionRunner transactionRunner = Substitute.For<IMealPlanCatalogTransactionRunner>();
        transactionRunner.ExecuteAsync(Arg.Any<Func<CancellationToken, Task<Result<MealPlanModel>>>>(), Arg.Any<CancellationToken>())
            .Returns(call => call.Arg<Func<CancellationToken, Task<Result<MealPlanModel>>>>()(call.Arg<CancellationToken>()));
        var plan = MealPlan.CreateCurated("Original", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        reader.GetPublicIdsAsync(Arg.Any<IReadOnlyCollection<Guid>>(), Arg.Any<CancellationToken>()).Returns(new HashSet<Guid>());
        var command = new SaveCatalogMealPlanCommand(plan.Id.Value, "Changed", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsPublished: true,
            [new CatalogDayInput(1, [new CatalogMealInput("Lunch", Guid.NewGuid(), Servings: 1)])]) {
            ExpectedRevision = CatalogMealPlanRevision.Compute(plan),
        };
        var handler = new SaveCatalogMealPlanCommandHandler(catalog, repository, reader, composition, transactionRunner);

        Result<MealPlanModel> result = await handler.Handle(command, CancellationToken.None);

        Assert.True(result.IsFailure);
        Assert.Equal("MealPlan.RecipeUnavailable", result.Error.Code);
        Assert.Equal("Original", plan.Name);
        await catalog.DidNotReceive().GetForUpdateAsync(Arg.Any<MealPlanId>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(0, "Lunch")]
    [InlineData(101, "Lunch")]
    [InlineData(1, "Unknown")]
    public async Task Save_RejectsInvalidMeal(int servings, string mealType) {
        var command = new SaveCatalogMealPlanCommand(Id: null, "Plan", Description: null, "Balanced", 1, TargetCaloriesPerDay: null, IsPublished: true,
            [new CatalogDayInput(1, [new CatalogMealInput(mealType, Guid.NewGuid(), servings)])]);
        Assert.False((await new SaveCatalogMealPlanCommandValidator().ValidateAsync(command)).IsValid);
    }
}
