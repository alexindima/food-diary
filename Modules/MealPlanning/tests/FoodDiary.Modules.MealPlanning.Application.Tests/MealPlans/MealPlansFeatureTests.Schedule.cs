using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Mappings;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetActiveMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.PreviewShoppingList;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.MealPlanning.Application.Tests.MealPlans;

public partial class MealPlansFeatureTests {
    [Fact]
    public async Task ScheduleAndShoppingPreview_RejectEmptyPlanBeforeRevisionAndRepositoryAccessAsync() {
        var owner = Guid.NewGuid();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var transaction = new InlineCatalogTransaction();
        IMealPlanWriteRepository writes = Substitute.For<IMealPlanWriteRepository>();
        IMealPlanCompositionReader reader = Substitute.For<IMealPlanCompositionReader>();
        var start = new StartMealPlanCommandHandler(writes, access, transaction);
        var finish = new FinishMealPlanCommandHandler(writes, access, transaction);
        var preview = new PreviewShoppingListQueryHandler(reader, access, new TestReadSnapshot());

        Assert.Equal(MealPlanErrors.InvalidId, (await start.Handle(
            new StartMealPlanCommand(owner, Guid.Empty, new DateOnly(2028, 3, 1), ExpectedScheduleRevision: null), CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.InvalidId, (await finish.Handle(
            new FinishMealPlanCommand(owner, Guid.Empty, ExpectedScheduleRevision: null), CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.InvalidId, (await preview.Handle(
            new PreviewShoppingListQuery(owner, Guid.Empty, FromDay: null, DayCount: null), CancellationToken.None)).Error);
        Assert.Empty(writes.ReceivedCalls());
        Assert.Empty(reader.ReceivedCalls());
    }

    [Fact]
    public async Task StartFromCatalog_ReusesOnePersonalCopyAcrossAdoptionReschedulingAndFinish() {
        var owner = UserId.New();
        var source = MealPlan.CreateCurated("Menu", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Breakfast", 3, [], TotalCalories: 750);
        source.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, 2).SetRecipeSnapshot(recipe);
        var repository = new StubMealPlanRepository(source);
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var transaction = new InlineCatalogTransaction();
        var start = new StartMealPlanCommandHandler(repository, access, transaction);
        var adopt = new AdoptMealPlanCommandHandler(repository, access, transaction);
        var active = new GetActiveMealPlanQueryHandler(repository, access, new TestReadSnapshot());
        var finish = new FinishMealPlanCommandHandler(repository, access, transaction);
        var date = new DateOnly(2028, 2, 29);
        var query = new GetActiveMealPlanQuery(owner.Value);
        Assert.Null((await active.Handle(query, CancellationToken.None)).Value);
        Result<MealPlanModel> first = await start.Handle(
            new StartMealPlanCommand(owner.Value, source.Id.Value, date, MealPlanScheduleRevision.None), CancellationToken.None);
        ResultAssert.Success(first);
        Guid personalId = first.Value.Id;
        Assert.Multiple(
            () => Assert.NotEqual(source.Id.Value, personalId),
            () => Assert.Equal(source.Id.Value, first.Value.SourcePlanId),
            () => Assert.Equal(personalId, first.Value.SavedPlanId),
            () => Assert.Equal(date, first.Value.StartDate),
            () => Assert.Equal(500, first.Value.AverageCaloriesPerDay),
            () => Assert.Null(source.StartDate));
        Result<MealPlanModel> saved = await adopt.Handle(
            new AdoptMealPlanCommand(owner.Value, source.Id.Value), CancellationToken.None);
        ResultAssert.Success(saved);
        Assert.Equal(personalId, saved.Value.Id);
        Assert.Equal(date, saved.Value.StartDate);
        Result<MealPlanModel> moved = await start.Handle(
            new StartMealPlanCommand(owner.Value, personalId, date.AddDays(1), first.Value.ScheduleRevision), CancellationToken.None);
        ResultAssert.Success(moved);
        Assert.NotNull(first.Value.ScheduleRevision);
        Assert.NotEqual(first.Value.ScheduleRevision, moved.Value.ScheduleRevision, StringComparer.Ordinal);
        Assert.Equal(date.AddDays(1), moved.Value.StartDate);
        Assert.Equal(personalId, (await active.Handle(query, CancellationToken.None)).Value?.Id);
        Assert.Null((await active.Handle(new GetActiveMealPlanQuery(Guid.NewGuid()), CancellationToken.None)).Value);
        var end = new FinishMealPlanCommand(owner.Value, personalId, moved.Value.ScheduleRevision);
        ResultAssert.Failure(await finish.Handle(end with { UserId = Guid.NewGuid() }, CancellationToken.None));
        ResultAssert.Success(await finish.Handle(end, CancellationToken.None));
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await finish.Handle(end, CancellationToken.None)).Error);
        Assert.Null((await active.Handle(query, CancellationToken.None)).Value);
        Assert.Equal(personalId, repository.AddedPlan?.Id.Value);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("malformed")]
    public async Task Schedule_RejectsMissingOrMalformedRevisionBeforeWriting(string? revision) {
        var owner = Guid.NewGuid();
        var id = Guid.NewGuid();
        var repository = new StubMealPlanRepository(plan: null);
        var transaction = new InlineCatalogTransaction();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var start = new StartMealPlanCommandHandler(repository, access, transaction);
        var finish = new FinishMealPlanCommandHandler(repository, access, transaction);
        var begin = new StartMealPlanCommand(owner, id, new DateOnly(2028, 3, 1), revision);
        var end = new FinishMealPlanCommand(owner, id, revision);
        Assert.False((await new StartMealPlanCommandValidator().ValidateAsync(begin)).IsValid);
        Assert.False((await new FinishMealPlanCommandValidator().ValidateAsync(end)).IsValid);
        Assert.Equal(MealPlanErrors.InvalidScheduleRevision, (await start.Handle(begin, CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.InvalidScheduleRevision, (await finish.Handle(end, CancellationToken.None)).Error);
        Assert.Null(repository.AddedPlan);
    }

    [Fact]
    public async Task Schedule_StaleTabCannotMoveFinishOrReplaceCurrentSchedule() {
        var owner = Guid.NewGuid();
        var source = MealPlan.CreateCurated("Menu", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Oats", 1, []);
        source.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, 1).SetRecipeSnapshot(recipe);
        var repository = new StubMealPlanRepository(source);
        var transaction = new InlineCatalogTransaction();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var start = new StartMealPlanCommandHandler(repository, access, transaction);
        var finish = new FinishMealPlanCommandHandler(repository, access, transaction);
        var initial = new StartMealPlanCommand(owner, source.Id.Value, new DateOnly(2028, 3, 1), MealPlanScheduleRevision.None);
        MealPlanModel first = (await start.Handle(initial, CancellationToken.None)).Value;
        var move = new StartMealPlanCommand(owner, first.Id, initial.StartDate.AddDays(1), first.ScheduleRevision);
        MealPlanModel current = (await start.Handle(move, CancellationToken.None)).Value;
        var end = new FinishMealPlanCommand(owner, first.Id, first.ScheduleRevision);
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await start.Handle(initial, CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await start.Handle(move, CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await finish.Handle(end, CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.InvalidScheduleRevision, (await finish.Handle(
            end with { ExpectedScheduleRevision = MealPlanScheduleRevision.None }, CancellationToken.None)).Error);
        Assert.Equal(current.StartDate, repository.AddedPlan?.StartDate);
        Assert.Equal(current.ScheduleRevision, repository.AddedPlan?.ToModel().ScheduleRevision);
    }

    [Fact]
    public async Task Start_PersonalWeekWithFreeDays_KeepsMealOnItsOriginalDayAsync() {
        var owner = UserId.New();
        var saved = MealPlan.CreateForUser(owner, "My week", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Oats", 1, []);
        for (int number = 1; number <= 7; number++) {
            MealPlanDay day = saved.AddDay(number);
            if (number == 4) {
                day.AddMeal(MealType.Breakfast, recipe.Id, 1).SetRecipeSnapshot(recipe);
            }
        }
        var repository = new StubMealPlanRepository(plan: null);
        await repository.AddAsync(saved, CancellationToken.None);
        var handler = new StartMealPlanCommandHandler(repository, CreateCurrentUserAccessService(), new InlineCatalogTransaction());
        var date = new DateOnly(2028, 3, 1);

        MealPlanModel active = ResultAssert.Success(await handler.Handle(
            new StartMealPlanCommand(owner.Value, saved.Id.Value, date, MealPlanScheduleRevision.None), CancellationToken.None));

        MealPlanDayModel occupied = Assert.Single(active.Days, day => day.Meals.Count > 0);
        MealPlanMealModel meal = Assert.Single(occupied.Meals);
        Assert.Multiple(
            () => Assert.Equal(date, saved.StartDate),
            () => Assert.Equal(saved.Id.Value, active.Id),
            () => Assert.Equal(7, active.Days.Count),
            () => Assert.Equal(4, occupied.DayNumber),
            () => Assert.Equal(recipe.Id.Value, meal.RecipeId));
    }

    [Theory]
    [InlineData("missing-day")]
    [InlineData("no-meals")]
    [InlineData("hidden-recipe")]
    [InlineData("catalog-copy")]
    public async Task Start_IncompleteWeek_DoesNotReplaceActiveScheduleAsync(string problem) {
        var owner = UserId.New();
        MealPlan week = problem is "catalog-copy"
            ? MealPlan.CreateCurated("Catalog", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null)
            : MealPlan.CreateForUser(owner, "My week", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Oats", 1, []);
        int days = problem is "missing-day" ? 6 : 7;
        for (int number = 1; number <= days; number++) {
            MealPlanDay day = week.AddDay(number);
            if (number == 1 && problem is not "no-meals") {
                day.AddMeal(MealType.Breakfast, recipe.Id, 1).SetRecipeSnapshot(recipe);
            }
            if (number == 2 && problem is "hidden-recipe") {
                day.AddMeal(MealType.Dinner, RecipeId.New(), 1);
            }
        }
        MealPlan saved = week.IsCurated ? week.Adopt(owner) : week;
        await AssertCannotStartAsync(saved, owner);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Start_LegacyCopyWithMissingOrEmptyDay_DoesNotReplaceActiveSchedule(bool hasEmptyDay) {
        var owner = UserId.New();
        var saved = MealPlan.CreateForUser(owner, "Old menu", description: null, DietType.Balanced, 2, targetCaloriesPerDay: null);
        var recipe = new MealPlanRecipeSnapshot(RecipeId.New(), "Oats", 1, []);
        saved.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, 1).SetRecipeSnapshot(recipe);
        if (hasEmptyDay) {
            saved.AddDay(2);
        }
        await AssertCannotStartAsync(saved, owner);
    }

    private static async Task AssertCannotStartAsync(MealPlan saved, UserId owner) {
        string revision = new('a', 64);
        IMealPlanWriteRepository repository = Substitute.For<IMealPlanWriteRepository>();
        repository.GetActiveScheduleRevisionAsync(owner, Arg.Any<CancellationToken>()).Returns(revision);
        repository.GetPersonalAsync(saved.Id, owner, bySource: false, includeDays: true, Arg.Any<CancellationToken>()).Returns(saved);
        var handler = new StartMealPlanCommandHandler(repository, CreateCurrentUserAccessService(), new InlineCatalogTransaction());

        ResultAssert.Failure(await handler.Handle(
            new StartMealPlanCommand(owner.Value, saved.Id.Value, new DateOnly(2028, 3, 1), revision), CancellationToken.None),
            "MealPlan.RecipeUnavailable");
        Assert.Null(saved.StartDate);
        await repository.DidNotReceive().FinishOtherAsync(owner, saved.Id, Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task UnavailableMeals_PreventAdoptionAndStartButAllowFinishingAnExistingPlan() {
        var owner = UserId.New();
        var source = MealPlan.CreateCurated("Menu", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        MealPlanMeal meal = source.AddDay(1).AddMeal(MealType.Dinner, RecipeId.New(), 1);
        var repository = new StubMealPlanRepository(source);
        var transaction = new InlineCatalogTransaction();
        ICurrentUserAccessService access = CreateCurrentUserAccessService();
        var start = new StartMealPlanCommandHandler(repository, access, transaction);
        var save = new AdoptMealPlanCommandHandler(repository, access, transaction);
        var initial = new StartMealPlanCommand(owner.Value, source.Id.Value, new DateOnly(2028, 3, 1), MealPlanScheduleRevision.None);
        ResultAssert.Failure(await save.Handle(new AdoptMealPlanCommand(owner.Value, source.Id.Value), CancellationToken.None),
            "MealPlan.RecipeUnavailable");
        ResultAssert.Failure(await start.Handle(initial, CancellationToken.None), "MealPlan.RecipeUnavailable");
        Assert.Null(repository.AddedPlan);

        meal.SetRecipeSnapshot(new MealPlanRecipeSnapshot(meal.RecipeId, "Dinner", 1, []));
        MealPlanModel active = ResultAssert.Success(await start.Handle(initial, CancellationToken.None));
        MealPlan personal = Assert.IsType<MealPlan>(repository.AddedPlan);
        Assert.Single(Assert.Single(personal.Days).Meals).SetRecipeSnapshot(snapshot: null);
        var move = new StartMealPlanCommand(owner.Value, active.Id, initial.StartDate.AddDays(1), active.ScheduleRevision);
        ResultAssert.Failure(await start.Handle(move, CancellationToken.None), "MealPlan.RecipeUnavailable");
        Assert.Equal(initial.StartDate, personal.StartDate);
        MealPlanDayModel unavailable = Assert.Single(personal.ToModel().Days);
        Assert.True(unavailable.HasUnavailableMeals);
        Assert.Empty(unavailable.Meals);

        var finish = new FinishMealPlanCommandHandler(repository, access, transaction);
        ResultAssert.Success(await finish.Handle(
            new FinishMealPlanCommand(owner.Value, active.Id, active.ScheduleRevision), CancellationToken.None));
        Assert.Null(personal.StartDate);
    }

    [Fact]
    public void ReadPlan_SortsMealsChronologicallyAndPreservesMissingNutrientsAndRealZeroes() {
        static MealPlanMealReadModel Meal(string type, double? calories) =>
            new(Guid.NewGuid(), type, Guid.NewGuid(), type, 3, 2, calories, 0, 10, RecipeTotalCarbs: null);
        MealPlanMealReadModel dinner = Meal("Dinner", 200) with { RecipeImageUrl = "dish.jpg", RecipeServingRevision = "v1" };
        var day = new MealPlanDayReadModel(Guid.NewGuid(), 1, [
            dinner, Meal("Other", 0), Meal("Breakfast", 0), Meal("Snack", 10), Meal("Lunch", calories: null),
        ]);
        var source = new MealPlanReadModel(Guid.NewGuid(), UserId: null, "Menu", Description: null, "Balanced",
            1, 2100, IsCurated: true, [day]);
        MealPlanModel model = source.ToModel();
        Assert.False(Assert.Single(model.Days).HasUnavailableMeals);
        MealPlanModel incomplete = (source with { Days = [day with { HasUnavailableMeals = true, Meals = [dinner] }] }).ToModel();
        Assert.True(Assert.Single(incomplete.Days).HasUnavailableMeals);
        Assert.Null(incomplete.AverageCaloriesPerDay);
        IReadOnlyList<MealPlanMealModel> meals = Assert.Single(model.Days).Meals;
        Assert.Multiple(
            () => Assert.Equal(["Breakfast", "Lunch", "Snack", "Dinner", "Other"], meals.Select(meal => meal.MealType), StringComparer.Ordinal),
            () => Assert.Null(model.AverageCaloriesPerDay),
            () => Assert.Equal("dish.jpg", model.CoverImageUrl),
            () => Assert.Null(meals[1].Calories),
            () => Assert.Equal(0, meals[0].Calories),
            () => Assert.Equal(300, meals[3].Calories),
            () => Assert.Equal(0, meals[3].Proteins),
            () => Assert.Equal(15, meals[3].Fats),
            () => Assert.Null(meals[3].Carbs),
            () => Assert.Equal("v1", meals[3].RecipeServingRevision));
    }
}
