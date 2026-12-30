using System.Data;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.AdoptMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.DeleteMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.FinishMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Commands.StartMealPlan;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.MealPlans;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.MealPlanning;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace FoodDiary.Modules.MealPlanning.Infrastructure.IntegrationTests;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class PersonalMealPlanIntegrationTests(PostgresDatabaseFixture fixture) {
    [RequiresDockerFact]
    public async Task PersonalProducts_CardsAndDetailsUseVisibleAmountsAndGuardHiddenReferencesAsync() {
        await using FoodDiaryDbContext db = await fixture.CreateDbContextAsync();
        var owner = User.Create("product-week@example.test", "hash");
        var author = User.Create("product-author@example.test", "hash");
        var oats = Product.Create(owner.Id, "Oats", MeasurementUnit.G, 100, 100, 120, 3, 1, 20, 2, 0,
            visibility: Visibility.Private, unknownNutrients: ProductNutrient.Carbs);
        var milk = Product.Create(author.Id, "Milk", MeasurementUnit.Ml, 100, 100, 40, 3, 1, 5, 0, 0);
        var recipe = Recipe.Create(owner.Id, "Fruit salad", 2);
        recipe.SetManualNutrition(100, 1, 0, 24, 2, 0);
        var week = MealPlan.CreateForUser(owner.Id, "My week", description: null, DietType.Balanced, 7, targetCaloriesPerDay: null);
        for (int number = 1; number <= 7; number++) {
            MealPlanDay day = week.AddDay(number);
            day.AddProduct(MealType.Breakfast, oats.Id, 50);
            if (number == 3) {
                day.AddProduct(MealType.Breakfast, milk.Id, 50);
                day.AddMeal(MealType.Breakfast, recipe.Id, 1);
            }
        }
        week.Start(new DateOnly(2028, 3, 1));
        db.AddRange(owner, author, oats, milk, recipe, week);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var reader = new MealPlanCompositionReader(db);
        var repository = new MealPlanRepository(db.MealPlans, reader);

        Assert.Null(await reader.GetReadModelByIdAsync(week.Id, author.Id));
        MealPlanReadModel? active = await repository.GetActiveReadModelAsync(owner.Id);
        Assert.NotNull(active);
        MealPlanProductReadModel first = Assert.Single(active.Days[0].Products);
        MealPlanSummaryReadModel card = Assert.Single((await repository.GetPageSummaryReadModelsAsync(
            owner.Id, dietType: null, 1, 10, isCurated: false)).Items);
        Assert.Multiple(
            () => Assert.Equal(oats.Id, first.Product.Id),
            () => Assert.Equal(50, first.Amount),
            () => Assert.Null(first.Product.Carbs),
            () => Assert.Equal(3, first.Product.Proteins),
            () => Assert.Equal(2, active.Days[2].Products.Count),
            () => Assert.False(active.Days[2].HasUnavailableMeals),
            () => Assert.Equal(2, card.TotalProducts),
            () => Assert.Equal(1, card.TotalRecipes),
            () => Assert.Equal(1, card.MealsPerDay),
            () => Assert.Equal(70, card.AverageCaloriesPerDay),
            () => Assert.Empty(db.ChangeTracker.Entries()));

        MealPlan? range = await repository.GetShoppingDaysAsync(week.Id, owner.Id, 3, 3, CancellationToken.None);
        Assert.NotNull(range);
        MealPlanDay selected = Assert.Single(range.Days);
        Assert.Equal(2, selected.Products.Count);
        Assert.All(selected.Products, item => Assert.NotNull(item.ProductSnapshot));

        Product shared = await db.Products.AsTracking().SingleAsync(product => product.Id == milk.Id);
        shared.ChangeVisibility(Visibility.Private);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        MealPlanReadModel? detail = await repository.GetReadModelByIdAsync(week.Id, owner.Id);
        Assert.NotNull(detail);
        MealPlanProductReadModel remaining = Assert.Single(detail.Days[2].Products);
        MealPlanSummaryReadModel changed = Assert.Single((await repository.GetPageSummaryReadModelsAsync(
            owner.Id, dietType: null, 1, 10, isCurated: false)).Items);
        Assert.Multiple(
            () => Assert.Equal(oats.Id, remaining.Product.Id),
            () => Assert.True(detail.Days[2].HasUnavailableMeals),
            () => Assert.False(detail.Days[0].HasUnavailableMeals),
            () => Assert.Equal(1, changed.TotalProducts),
            () => Assert.Null(changed.AverageCaloriesPerDay),
            () => Assert.Null(changed.MealsPerDay));
        MealPlan? saved = await repository.GetPersonalAsync(week.Id, owner.Id, bySource: false, includeDays: true, CancellationToken.None);
        Assert.NotNull(saved);
        MealPlanProduct unavailable = Assert.Single(saved.Days.SelectMany(day => day.Products), item => item.ProductId == milk.Id);
        Assert.Null(unavailable.ProductSnapshot);
    }

    [RequiresDockerFact]
    public async Task CatalogCards_FilterAndPageBySavedContentWithoutChangingTemplateIdentityOrOrder() {
        await using FoodDiaryDbContext db = await fixture.CreateDbContextAsync();
        var owner = User.Create("saved-catalog@example.test", "hash");
        var other = User.Create("original-catalog@example.test", "hash");
        var rice = Recipe.Create(other.Id, "Rice", 1, visibility: Visibility.Public);
        rice.SetManualNutrition(320, 10, 4, 60, 2, 0);
        var source = MealPlan.CreateCurated("Original", "Two days", DietType.Balanced, 2, 1900);
        var snapshot = new MealPlanRecipeSnapshot(rice.Id, "Rice", 1, [], TotalCalories: 320);
        source.AddDay(1).AddMeal(MealType.Lunch, rice.Id, 1).SetRecipeSnapshot(snapshot);
        source.AddDay(2).AddMeal(MealType.Dinner, rice.Id, 2).SetRecipeSnapshot(snapshot);
        var sibling = MealPlan.CreateCurated("Another plan", description: null, DietType.Keto, 1, 1800);
        sibling.AddDay(1).AddMeal(MealType.Dinner, rice.Id, 1);
        MealPlan copy = source.Adopt(owner.Id);
        source.UpdateCatalogDetails("Revised", "One day", DietType.Keto, 1, 2100, isPublished: true);
        source.AddDay(1).AddMeal(MealType.Breakfast, rice.Id, 3);
        source.Days.Single().AddMeal(MealType.Dinner, rice.Id, 1);
        db.AddRange(owner, other, rice, source, sibling, copy);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var repository = new MealPlanRepository(db.MealPlans, new MealPlanCompositionReader(db));

        (IReadOnlyList<MealPlanSummaryReadModel> saved, int savedTotal) =
            await repository.GetPageSummaryReadModelsAsync(owner.Id, DietType.Balanced, 1, 1, isCurated: true);
        MealPlanSummaryReadModel card = Assert.Single(saved);
        Assert.Multiple(
            () => Assert.Equal(1, savedTotal),
            () => Assert.Equal(source.Id.Value, card.Id),
            () => Assert.Equal(copy.Id.Value, card.SavedPlanId),
            () => Assert.True(card.IsCurated),
            () => Assert.Null(card.SourcePlanId),
            () => Assert.Equal("Original", card.Name),
            () => Assert.Equal("Two days", card.Description),
            () => Assert.Equal(nameof(DietType.Balanced), card.DietType),
            () => Assert.Equal(1900, card.TargetCaloriesPerDay),
            () => Assert.Equal(2, card.DurationDays),
            () => Assert.Equal(1, card.MealsPerDay),
            () => Assert.Equal(480, card.AverageCaloriesPerDay));
        (IReadOnlyList<MealPlanSummaryReadModel> keto, int ketoTotal) =
            await repository.GetPageSummaryReadModelsAsync(owner.Id, DietType.Keto, 1, 1, isCurated: true);
        Assert.Equal(1, ketoTotal);
        Assert.Equal(sibling.Id.Value, Assert.Single(keto).Id);
        (IReadOnlyList<MealPlanSummaryReadModel> original, _) =
            await repository.GetPageSummaryReadModelsAsync(other.Id, DietType.Keto, 1, 2, isCurated: true);
        MealPlanSummaryReadModel current = Assert.Single(original, item => item.Id == source.Id.Value);
        Assert.Null(current.SavedPlanId);
        Assert.Equal("Revised", current.Name);
        Assert.Equal(1280, current.AverageCaloriesPerDay);
        (IReadOnlyList<MealPlanSummaryReadModel> unfiltered, _) =
            await repository.GetPageSummaryReadModelsAsync(owner.Id, dietType: null, 1, 2, isCurated: true);
        Assert.Equal(original.Select(item => item.Id), unfiltered.Select(item => item.Id));
    }

    [RequiresDockerFact]
    public async Task PersonalSchedule_UpdatesBothViewsAndReplacesOnlyTheOwnersActiveCopy() {
        await using FoodDiaryDbContext db = await fixture.CreateDbContextAsync();
        var owner = User.Create("schedule@example.test", "hash");
        var other = User.Create("separate@example.test", "hash");
        var recipe = Recipe.Create(other.Id, "Rice bowl", 2, visibility: Visibility.Public);
        recipe.SetManualNutrition(480, 12, 6, 28, 2, 0);
        var source = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 2, 2000);
        source.AddDay(1).AddMeal(MealType.Lunch, recipe.Id, 1);
        source.AddDay(2).AddMeal(MealType.Dinner, recipe.Id, 3);
        var next = MealPlan.CreateForUser(owner.Id, "Replacement", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        next.AddDay(1).AddMeal(MealType.Lunch, recipe.Id, 1);
        var separate = MealPlan.CreateForUser(other.Id, "Separate", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        var date = new DateOnly(2028, 2, 29);
        separate.Start(date);
        db.AddRange(owner, other, recipe, source, next, separate);
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();
        var repository = new MealPlanRepository(db.MealPlans, new MealPlanCompositionReader(db));
        var access = new Access();
        var transaction = new SerializableRunner(db);
        var start = new StartMealPlanCommandHandler(repository, access, transaction);
        var finish = new FinishMealPlanCommandHandler(repository, access, transaction);
        var adopt = new AdoptMealPlanCommandHandler(repository, access, transaction);
        var begin = new StartMealPlanCommand(owner.Id.Value, source.Id.Value, date, MealPlanScheduleRevision.None);
        MealPlanModel first = (await start.Handle(begin, CancellationToken.None)).Value;
        MealPlanModel again = (await adopt.Handle(new AdoptMealPlanCommand(owner.Id.Value, source.Id.Value), CancellationToken.None)).Value;
        MealPlanReadModel? active = await repository.GetActiveReadModelAsync(owner.Id);
        MealPlanReadModel? catalog = await repository.GetReadModelByIdAsync(source.Id, owner.Id);
        Assert.NotNull(active);
        Assert.NotNull(catalog);
        Assert.NotNull(first.ScheduleRevision);
        Assert.Equal(first.ScheduleRevision, active.ScheduleRevision);
        Assert.Equal(first.ScheduleRevision, catalog.ScheduleRevision);
        (IReadOnlyList<MealPlanSummaryReadModel> items, int total) =
            await repository.GetPageSummaryReadModelsAsync(owner.Id, dietType: null, 1, 10);
        MealPlanSummaryReadModel summary = Assert.Single(items, plan => plan.IsCurated);
        MealPlanSummaryReadModel copy = Assert.Single(items, plan => plan.Id == first.Id);
        Assert.Multiple(
            () => Assert.Equal(first.Id, again.Id),
            () => Assert.Equal(first.Id, active.Id),
            () => Assert.Equal(source.Id.Value, active.SourcePlanId),
            () => Assert.Equal(date, active.StartDate),
            () => Assert.Equal(first.Id, catalog.SavedPlanId),
            () => Assert.Equal(first.Id, summary.SavedPlanId),
            () => Assert.Equal(source.Id.Value, copy.SourcePlanId),
            () => Assert.Equal(date, summary.StartDate),
            () => Assert.Equal(date, copy.StartDate),
            () => Assert.Equal(first.ScheduleRevision, summary.ScheduleRevision),
            () => Assert.Equal(first.ScheduleRevision, copy.ScheduleRevision),
            () => Assert.Equal(480, summary.AverageCaloriesPerDay),
            () => Assert.Equal(480, first.AverageCaloriesPerDay),
            () => Assert.Equal(1, summary.MealsPerDay),
            () => Assert.NotNull(active.Days[0].Meals[0].RecipeServingRevision),
            () => Assert.Equal(3, total));
        Assert.Null((await repository.GetReadModelByIdAsync(source.Id, other.Id))?.SavedPlanId);
        Assert.Null(await repository.GetReadModelByIdAsync(new MealPlanId(first.Id), other.Id));
        MealPlan? selected = await repository.GetShoppingDaysAsync(
            new MealPlanId(first.Id), owner.Id, 2, 2, CancellationToken.None);
        Assert.NotNull(selected);
        MealPlanDay selectedDay = Assert.Single(selected.Days);
        Assert.Equal(2, selectedDay.DayNumber);
        Assert.Equal(3, Assert.Single(selectedDay.Meals).Servings);
        Assert.Null(await repository.GetShoppingDaysAsync(
            new MealPlanId(first.Id), other.Id, 2, 2, CancellationToken.None));
        var move = new StartMealPlanCommand(owner.Id.Value, first.Id, date.AddDays(3), first.ScheduleRevision);
        MealPlanModel moved = (await start.Handle(move, CancellationToken.None)).Value;
        Assert.Equal(move.StartDate, moved.StartDate);
        var replace = new StartMealPlanCommand(owner.Id.Value, next.Id.Value, date, moved.ScheduleRevision);
        MealPlanModel replacement = (await start.Handle(replace, CancellationToken.None)).Value;
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await start.Handle(move, CancellationToken.None)).Error);
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await start.Handle(begin, CancellationToken.None)).Error);
        var staleEnd = new FinishMealPlanCommand(owner.Id.Value, first.Id, moved.ScheduleRevision);
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await finish.Handle(staleEnd, CancellationToken.None)).Error);
        Assert.Equal(next.Id.Value, (await repository.GetActiveReadModelAsync(owner.Id))?.Id);
        Assert.Null((await repository.GetReadModelByIdAsync(source.Id, owner.Id))?.StartDate);
        var end = new FinishMealPlanCommand(owner.Id.Value, next.Id.Value, replacement.ScheduleRevision);
        Assert.True((await finish.Handle(end, CancellationToken.None)).IsSuccess);
        Assert.Null(await repository.GetActiveReadModelAsync(owner.Id));
        Assert.Equal(separate.Id.Value, (await repository.GetActiveReadModelAsync(other.Id))?.Id);
    }

    [RequiresDockerFact]
    public async Task Delete_WhenStartCommitsAfterConfirmationCheck_RejectsStaleDeleteOnSerializableRetry() {
        await using FoodDiaryDbContext seed = await fixture.CreateDbContextAsync();
        var owner = User.Create("delete-race@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Porridge", 1, visibility: Visibility.Public);
        var plan = MealPlan.CreateForUser(owner.Id, "Reserved", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        plan.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, 1);
        seed.AddRange(owner, recipe, plan);
        await seed.SaveChangesAsync();
        seed.ChangeTracker.Clear();
        var access = new Access();
        var reader = new MealPlanRepository(seed.MealPlans, new MealPlanCompositionReader(seed));
        var start = new StartMealPlanCommandHandler(reader, access, new SerializableRunner(seed));
        var begin = new StartMealPlanCommand(owner.Id.Value, plan.Id.Value, new DateOnly(2028, 3, 1), MealPlanScheduleRevision.None);
        var delete = new DeleteMealPlanCommand(owner.Id.Value, plan.Id.Value, MealPlanScheduleRevision.None);
        int starts = 0;
        async Task CommitStartAsync(CancellationToken token) {
            Assert.Equal(1, ++starts);
            Assert.True((await start.Handle(begin, token)).IsSuccess);
        }

        await using FoodDiaryDbContext writer = fixture.CreateDbContext(seed.Database.GetConnectionString()!, enableRetries: true);
        var repository = new MealPlanRepository(writer.MealPlans, new MealPlanCompositionReader(writer));
        var staleDelete = new DeleteMealPlanCommandHandler(repository, access, new SerializableRunner(writer, CommitStartAsync));
        Result conflict = await staleDelete.Handle(delete, CancellationToken.None);
        Assert.Equal(MealPlanErrors.ScheduleConflict, conflict.Error);
        Assert.Equal(1, starts);
        MealPlanReadModel? active = await reader.GetActiveReadModelAsync(owner.Id);
        Assert.NotNull(active);
        Assert.NotNull(active.ScheduleRevision);
        Assert.Equal(plan.Id.Value, active.Id);

        var handler = new DeleteMealPlanCommandHandler(repository, access, new SerializableRunner(writer));
        DeleteMealPlanCommand confirmed = delete with { ExpectedScheduleRevision = active.ScheduleRevision };
        StartMealPlanCommand move = begin with { StartDate = begin.StartDate.AddDays(1), ExpectedScheduleRevision = active.ScheduleRevision };
        MealPlanModel moved = (await start.Handle(move, CancellationToken.None)).Value;
        Assert.Equal(MealPlanErrors.ScheduleConflict, (await handler.Handle(confirmed, CancellationToken.None)).Error);
        DeleteMealPlanCommand latest = delete with { ExpectedScheduleRevision = moved.ScheduleRevision };
        Assert.True((await handler.Handle(latest, CancellationToken.None)).IsSuccess);
        Assert.Null(await reader.GetActiveReadModelAsync(owner.Id));
        Assert.Null(await reader.GetReadModelByIdAsync(plan.Id, owner.Id));
    }

    [RequiresDockerFact]
    public async Task ParallelStarts_RejectStaleFirstStartEvenAfterSerializableRetry() {
        await using FoodDiaryDbContext seed = await fixture.CreateDbContextAsync();
        var owner = User.Create("parallel-start@example.test", "hash");
        var one = MealPlan.CreateForUser(owner.Id, "One", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        var two = MealPlan.CreateForUser(owner.Id, "Two", description: null, DietType.Keto, 1, targetCaloriesPerDay: null);
        var recipe = Recipe.Create(owner.Id, "Rice", 1, visibility: Visibility.Public);
        one.AddDay(1).AddMeal(MealType.Lunch, recipe.Id, 1);
        two.AddDay(1).AddMeal(MealType.Dinner, recipe.Id, 1);
        seed.AddRange(owner, recipe, one, two);
        await seed.SaveChangesAsync();
        var bothReady = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int waiting = 0;
        async Task WaitForOtherAsync(CancellationToken cancellationToken) {
            if (Interlocked.Increment(ref waiting) == 2) { bothReady.TrySetResult(); }
            await bothReady.Task.WaitAsync(TimeSpan.FromSeconds(30), cancellationToken);
        }
        async Task<Result<MealPlanModel>> StartAsync(MealPlanId id, CancellationToken cancellationToken) {
            await using FoodDiaryDbContext db = fixture.CreateDbContext(seed.Database.GetConnectionString()!, enableRetries: true);
            var repository = new MealPlanRepository(db.MealPlans, new MealPlanCompositionReader(db));
            var handler = new StartMealPlanCommandHandler(repository, new Access(), new SerializableRunner(db, WaitForOtherAsync));
            var begin = new StartMealPlanCommand(owner.Id.Value, id.Value, new DateOnly(2028, 3, 1), MealPlanScheduleRevision.None);
            return await handler.Handle(begin, cancellationToken);
        }
        Result<MealPlanModel>[] results = await Task.WhenAll(
            StartAsync(one.Id, CancellationToken.None), StartAsync(two.Id, CancellationToken.None));
        MealPlanModel winner = Assert.Single(results, result => result.IsSuccess).Value;
        Assert.Equal(MealPlanErrors.ScheduleConflict, Assert.Single(results, result => result.IsFailure).Error);
        MealPlan active = await seed.MealPlans.AsNoTracking().SingleAsync(plan => plan.UserId == owner.Id && plan.StartDate != null);
        Assert.Equal(winner.Id, active.Id.Value);
    }

    [RequiresDockerFact]
    public async Task ParallelAdoptions_RereadTheSameWinningPersonalCopy() {
        await using FoodDiaryDbContext seed = await fixture.CreateDbContextAsync();
        var owner = User.Create("parallel-save@example.test", "hash");
        var source = MealPlan.CreateCurated("Plan", description: null, DietType.Balanced, 1, targetCaloriesPerDay: null);
        var recipe = Recipe.Create(owner.Id, "Soup", 1, visibility: Visibility.Public);
        source.AddDay(1).AddMeal(MealType.Lunch, recipe.Id, 1);
        seed.AddRange(owner, recipe, source);
        await seed.SaveChangesAsync();
        var bothReady = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int waiting = 0;
        async Task WaitForOtherAsync(CancellationToken cancellationToken) {
            if (Interlocked.Increment(ref waiting) == 2) { bothReady.TrySetResult(); }
            await bothReady.Task.WaitAsync(TimeSpan.FromSeconds(30), cancellationToken);
        }
        async Task<Guid> SaveAsync(CancellationToken cancellationToken) {
            await using FoodDiaryDbContext db = fixture.CreateDbContext(seed.Database.GetConnectionString()!, enableRetries: true);
            var repository = new MealPlanRepository(db.MealPlans, new MealPlanCompositionReader(db));
            var handler = new AdoptMealPlanCommandHandler(repository, new Access(), new SerializableRunner(db, WaitForOtherAsync));
            return (await handler.Handle(new AdoptMealPlanCommand(owner.Id.Value, source.Id.Value), cancellationToken)).Value.Id;
        }
        Guid[] ids = await Task.WhenAll(SaveAsync(CancellationToken.None), SaveAsync(CancellationToken.None));
        MealPlan copy = await seed.MealPlans.AsNoTracking().SingleAsync(plan => plan.UserId == owner.Id);
        Assert.Equal(source.Id, copy.SourcePlanId);
        Assert.All(ids, id => Assert.Equal(copy.Id.Value, id));
    }

    [ExcludeFromCodeCoverage]
    private sealed class Access : ICurrentUserAccessService {
        public Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) =>
            Task.FromResult<Error?>(null);
    }

    [ExcludeFromCodeCoverage]
    private sealed class SerializableRunner(FoodDiaryDbContext context, Func<CancellationToken, Task>? beforeSave = null)
        : IMealPlanCatalogTransactionRunner {
        public Task<T> ExecuteAsync<T>(Func<CancellationToken, Task<T>> operation, CancellationToken cancellationToken = default) =>
            context.Database.CreateExecutionStrategy().ExecuteAsync(async () => {
                context.ChangeTracker.Clear();
                await using IDbContextTransaction transaction = await context.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
                T result = await operation(cancellationToken);
                if (result is not Result { IsFailure: true }) {
                    if (beforeSave is not null) { await beforeSave(cancellationToken); }
                    await context.SaveChangesAsync(cancellationToken);
                    await transaction.CommitAsync(cancellationToken);
                }
                return result;
            });
    }
}
