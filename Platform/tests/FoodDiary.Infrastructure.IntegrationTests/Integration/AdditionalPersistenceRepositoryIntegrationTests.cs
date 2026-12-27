using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.EmailTemplates.Domain.Entities;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.ReadModel.Composition.MealPlanning;
using Npgsql;
using System.Data;
using FoodDiary.Modules.Usda.Infrastructure;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Persistence.Runtime.Persistence.Shared;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Modules.EmailTemplates.Infrastructure.Persistence;
using Microsoft.Extensions.Logging.Abstractions;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using Microsoft.EntityFrameworkCore.Storage;
using FoodDiary.Modules.EmailTemplates.Contracts.Models;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Models;
using FoodDiary.Modules.OpenFoodFacts.Contracts.Models;
using FoodDiary.Modules.RecipeCommunity.Application.Abstractions.RecipeComments.Models;
using FoodDiary.Modules.Usda.Contracts.Models;
using FoodDiary.Modules.Usda.Application.Abstractions.Common;

using Microsoft.Extensions.DependencyInjection;
using FoodDiary.Modules.Wearables.Application.Abstractions.Models;
using FoodDiary.Modules.Admin.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.OpenFoodFacts.Domain.Entities;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Recipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Social;
using FoodDiary.Modules.Usda.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.ValueObjects;
using FoodDiary.Modules.Wearables.Domain.Entities;
using FoodDiary.Modules.Wearables.Domain.Enums;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Admin;
using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.MealPlans;
using FoodDiary.Modules.OpenFoodFacts.Infrastructure.Persistence;
using FoodDiary.Modules.RecipeCommunity.Infrastructure.Persistence.RecipeComments;
using FoodDiary.Modules.RecipeCommunity.Infrastructure.Persistence.RecipeLikes;
using FoodDiary.Modules.Usda.Infrastructure.Persistence;
using FoodDiary.Modules.Wearables.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

#pragma warning disable MA0051

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AdditionalPersistenceRepositoryIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly TimeProvider FixedTime = new FixedTimeProvider();

    [RequiresDockerFact]
    public async Task WearableRepositories_AddUpdateAndQueryConnectionsAndSyncEntries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"wearable-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var connectionRepository = new WearableConnectionRepository(context.WearableConnections);
        var connection = WearableConnection.Create(
            user.Id,
            WearableProvider.Fitbit,
            "external-user",
            ProtectedWearableToken.FromProtectedValue("fdp1:access-token"),
            ProtectedWearableToken.FromProtectedValue("fdp1:refresh-token"),
            DateTime.UtcNow.AddHours(1));
        connection.RecordConnectRequest(new string('A', 64), new string('B', 64));

        await connectionRepository.AddAsync(connection);
        await context.SaveChangesAsync();
        connection.UpdateTokens(
            ProtectedWearableToken.FromProtectedValue("fdp1:access-token-2"),
            ProtectedWearableToken.FromProtectedValue("fdp1:refresh-token-2"),
            DateTime.UtcNow.AddHours(2));
        await connectionRepository.UpdateAsync(connection);
        await context.SaveChangesAsync();

        WearableConnection? savedConnection = await connectionRepository.GetAsync(user.Id, WearableProvider.Fitbit);
        IReadOnlyList<WearableConnection> allConnections = await connectionRepository.GetAllForUserAsync(user.Id);
        IReadOnlyList<WearableConnectionModel> connectionModels = await connectionRepository.GetConnectionModelsAsync(user.Id);

        Assert.NotNull(savedConnection);
        Assert.Equal("fdp1:access-token-2", savedConnection.AccessToken.Value);
        Assert.Equal(new string('A', 64), savedConnection.LastConnectRequestId);
        Assert.Equal(new string('B', 64), savedConnection.LastConnectRequestHash);
        Assert.Single(allConnections);
        Assert.Equal("Fitbit", Assert.Single(connectionModels).Provider);

        DateTime date = DateTime.UtcNow.Date;
        var syncRepository = new WearableSyncRepository(context.WearableSyncEntries, context.WearableConnections);
        await syncRepository.AddAsync(WearableSyncEntry.CreateWithReading(savedConnection,
            WearableSyncDay.FromDate(date), WearableReading.HeartRate(65)));
        await syncRepository.AddAsync(WearableSyncEntry.CreateWithReading(savedConnection,
            WearableSyncDay.FromDate(date), WearableReading.Steps(1000)));
        savedConnection.MarkSynced();
        await context.SaveChangesAsync();

        savedConnection.Deactivate();
        await connectionRepository.UpdateAsync(savedConnection);
        await context.SaveChangesAsync();
        savedConnection.Reconnect(
            "external-user-reconnected",
            ProtectedWearableToken.FromProtectedValue("fdp1:access-token-3"),
            ProtectedWearableToken.FromProtectedValue("fdp1:refresh-token-3"),
            DateTime.UtcNow.AddHours(3));
        await connectionRepository.UpdateAsync(savedConnection);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        WearableConnection? reconnected = await connectionRepository.GetAsync(user.Id, WearableProvider.Fitbit);
        Assert.NotNull(reconnected);
        Assert.Multiple(
            () => Assert.Equal(connection.Id, reconnected.Id),
            () => Assert.True(reconnected.IsActive),
            () => Assert.Equal("external-user-reconnected", reconnected.ExternalUserId),
            () => Assert.Equal("fdp1:access-token-3", reconnected.AccessToken.Value));

        Assert.Null(reconnected.LastSyncedAtUtc);
        Assert.Null(await syncRepository.GetAsync(user.Id, WearableProvider.Fitbit, WearableDataType.Steps, date));
        Assert.Empty(await syncRepository.GetDailySummaryReadModelsAsync(user.Id, date));
        var syncEntry = WearableSyncEntry.CreateWithReading(reconnected, WearableSyncDay.FromDate(date.AddHours(9)), WearableReading.Steps(1200));

        await syncRepository.AddAsync(syncEntry);
        await context.SaveChangesAsync();
        syncEntry.UpdateValue(1500);
        await syncRepository.UpdateAsync(syncEntry);
        await context.SaveChangesAsync();

        WearableSyncEntry? savedEntry = await syncRepository.GetAsync(user.Id, WearableProvider.Fitbit, WearableDataType.Steps, date);
        IReadOnlyList<WearableSyncEntry> summary = await syncRepository.GetDailySummaryAsync(user.Id, date.AddHours(12));
        IReadOnlyList<WearableSyncEntryReadModel> summaryReadModels =
            await syncRepository.GetDailySummaryReadModelsAsync(user.Id, date.AddHours(12));

        Assert.NotNull(savedEntry);
        Assert.Equal(1500, savedEntry.Value);
        Assert.Single(summary);
        Assert.Equal(1500, Assert.Single(summaryReadModels).Value);
        Assert.Equal(3, await context.WearableSyncEntries.CountAsync(entry => entry.UserId == user.Id));
    }

    [RequiresDockerFact]
    public async Task OpenFoodFactsRepository_UpsertsSearchesAndEscapesLikePattern() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        await using OpenFoodFactsDbContext repositoryContext = context.CreateModuleContext<OpenFoodFactsDbContext>(static options => new OpenFoodFactsDbContext(options));
        var repository = new OpenFoodFactsProductCacheRepository(repositoryContext, () => context.Database.CurrentTransaction?.GetDbTransaction(), FixedTime);
        var product = new OpenFoodFactsProductModel(
            Barcode: "123",
            Name: "100% Cocoa",
            Brand: "Brand",
            Category: "Chocolate",
            ImageUrl: "https://example.com/cocoa.png",
            CaloriesPer100G: 500,
            ProteinsPer100G: 12,
            FatsPer100G: 30,
            CarbsPer100G: 40,
            FiberPer100G: 8);

        await repository.UpsertAsync([
            product,
            product with { Name = "Duplicate ignored" },
            product with { Barcode = " ", Name = "No barcode" },
            product with { Barcode = " valid-sibling ", Name = new string('x', 513) },
            product with { Barcode = "invalid-nutrient", CaloriesPer100G = -1 },
            product with { Barcode = "valid-sibling", Name = "Valid sibling" },
        ]);
        await context.SaveChangesAsync();
        await repository.UpsertAsync([]);
        await repository.UpsertAsync([product with { Name = "100% Cocoa Updated" }]);
        await context.SaveChangesAsync();

        IReadOnlyList<OpenFoodFactsProductModel> matches = await repository.SearchAsync("100% Cocoa", limit: 5);
        IReadOnlyList<OpenFoodFactsProductModel> blankMatches = await repository.SearchAsync("   ", limit: 5);

        OpenFoodFactsProductModel match = Assert.Single(matches);
        List<string> storedBarcodes = await context.OpenFoodFactsProducts
            .AsNoTracking()
            .OrderBy(item => item.Barcode)
            .Select(item => item.Barcode)
            .ToListAsync();
        Assert.Multiple(
            () => Assert.Equal("100% Cocoa Updated", match.Name),
            () => Assert.Empty(blankMatches),
            () => Assert.Equal(["123", "valid-sibling"], storedBarcodes));
    }

    [RequiresDockerFact]
    public async Task OpenFoodFactsRepository_ConcurrentUpsertsForSameBarcode_DoNotViolatePrimaryKey() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        await using (FoodDiaryDbContext migrationContext = databaseFixture.CreateDbContext(connectionString)) {
            await migrationContext.Database.MigrateAsync();
        }

        await using FoodDiaryDbContext firstContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await using OpenFoodFactsDbContext firstRepositoryContext = firstContext.CreateModuleContext<OpenFoodFactsDbContext>(static options => new OpenFoodFactsDbContext(options));
        var firstRepository = new OpenFoodFactsProductCacheRepository(firstRepositoryContext, () => firstContext.Database.CurrentTransaction?.GetDbTransaction(), FixedTime);
        await using OpenFoodFactsDbContext secondRepositoryContext = secondContext.CreateModuleContext<OpenFoodFactsDbContext>(static options => new OpenFoodFactsDbContext(options));
        var secondRepository = new OpenFoodFactsProductCacheRepository(secondRepositoryContext, () => secondContext.Database.CurrentTransaction?.GetDbTransaction(), FixedTime);
        var product = new OpenFoodFactsProductModel(
            Barcode: "concurrent-123",
            Name: "Concurrent product",
            Brand: "Brand",
            Category: "Category",
            ImageUrl: null,
            CaloriesPer100G: 100,
            ProteinsPer100G: 10,
            FatsPer100G: 5,
            CarbsPer100G: 15,
            FiberPer100G: 2);

        await Task.WhenAll(
            firstRepository.UpsertAsync([product]),
            secondRepository.UpsertAsync([product with { Name = "Concurrent product updated" }]));

        await using FoodDiaryDbContext assertionContext = databaseFixture.CreateDbContext(connectionString);
        OpenFoodFactsProduct saved = Assert.Single(await assertionContext.OpenFoodFactsProducts.AsNoTracking().ToListAsync());
        Assert.Multiple(
            () => Assert.Equal(product.Barcode, saved.Barcode),
            () => Assert.Equal(2, saved.SearchHitCount),
            () => Assert.Contains("Concurrent product", saved.Name, StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task OpenFoodFactsRepository_UpsertAtMaximumHitCount_SaturatesCounter() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        await using OpenFoodFactsDbContext repositoryContext = context.CreateModuleContext<OpenFoodFactsDbContext>(static options => new OpenFoodFactsDbContext(options));
        var repository = new OpenFoodFactsProductCacheRepository(repositoryContext, () => context.Database.CurrentTransaction?.GetDbTransaction(), FixedTime);
        string barcode = $"saturated-{Guid.NewGuid():N}";
        var product = new OpenFoodFactsProductModel(
            barcode,
            "Saturated product",
            Brand: null,
            Category: null,
            ImageUrl: null,
            CaloriesPer100G: null,
            ProteinsPer100G: null,
            FatsPer100G: null,
            CarbsPer100G: null,
            FiberPer100G: null);
        await repository.UpsertAsync([product]);
        await context.Database.ExecuteSqlAsync(
            $"UPDATE \"OpenFoodFactsProducts\" SET \"SearchHitCount\" = {int.MaxValue} WHERE \"Barcode\" = {barcode}");

        await repository.UpsertAsync([product with { Name = "Saturated product updated" }]);

        OpenFoodFactsProduct saved = await context.OpenFoodFactsProducts
            .AsNoTracking()
            .SingleAsync(item => item.Barcode == barcode);
        Assert.Multiple(
            () => Assert.Equal(int.MaxValue, saved.SearchHitCount),
            () => Assert.Equal("Saturated product updated", saved.Name));
    }

    [RequiresDockerFact]
    public async Task UsdaFoodRepository_ReturnsFoodsNutrientsPortionsAndReferenceValues() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        context.UsdaFoods.AddRange(
            new UsdaFood { FdcId = 1001, Description = "Apple raw" },
            new UsdaFood { FdcId = 1002, Description = "Banana raw" });
        context.UsdaNutrients.AddRange(
            new UsdaNutrient { Id = 1, Name = "Carbohydrate", UnitName = "g" },
            new UsdaNutrient { Id = 2, Name = "Protein", UnitName = "g" });
        context.UsdaFoodNutrients.AddRange(
            new UsdaFoodNutrient { Id = 1, FdcId = 1001, NutrientId = 1, Amount = 14 },
            new UsdaFoodNutrient { Id = 2, FdcId = 1001, NutrientId = 2, Amount = 0.3 });
        context.UsdaFoodPortions.Add(new UsdaFoodPortion {
            Id = 1,
            FdcId = 1001,
            Amount = 1,
            MeasureUnitName = "medium",
            GramWeight = 182,
            PortionDescription = "Medium apple",
        });
        context.DailyReferenceValues.Add(new DailyReferenceValue {
            Id = 1,
            NutrientId = 1,
            Value = 275,
            Unit = "g",
            AgeGroup = "adult",
            Gender = "all",
        });
        await context.SaveChangesAsync();

        context.ChangeTracker.Clear();
        var services = new ServiceCollection();
        services.AddSingleton(context);
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton<IModuleContextFactory>(context);
        services.AddUsdaModule();
        await using ServiceProvider provider = services.BuildServiceProvider();
        UsdaDbContext owned = provider.GetRequiredService<UsdaDbContext>();
        IUsdaFoodRepository repository = provider.GetRequiredService<IUsdaFoodRepository>();
        Assert.Same(context.Database.GetDbConnection(), owned.Database.GetDbConnection());
        Assert.Same(repository, provider.GetRequiredService<IUsdaFoodReadRepository>());
        Assert.Same(repository, provider.GetRequiredService<IUsdaFoodReadModelRepository>());

        IReadOnlyList<UsdaFood> foods = await repository.SearchAsync("apple", limit: 10);
        UsdaFood? food = await repository.GetByFdcIdAsync(1001);
        IReadOnlyList<UsdaFoodNutrient> nutrients = await repository.GetNutrientsAsync(1001);
        IReadOnlyList<UsdaFoodPortion> portions = await repository.GetPortionsAsync(1001);
        IReadOnlyDictionary<int, IReadOnlyList<UsdaFoodNutrient>> nutrientMap = await repository.GetNutrientsByFdcIdsAsync([1001, 1002]);
        IReadOnlyDictionary<int, IReadOnlyList<UsdaFoodNutrient>> emptyMap = await repository.GetNutrientsByFdcIdsAsync([]);
        IReadOnlyDictionary<int, DailyReferenceValue> referenceValues = await repository.GetDailyReferenceValuesAsync();
        IReadOnlyList<UsdaFoodReadModel> foodReadModels = await repository.SearchReadModelsAsync("apple", limit: 10);
        UsdaFoodReadModel? foodReadModel = await repository.GetByFdcIdReadModelAsync(1001);
        IReadOnlyList<UsdaNutrientReadModel> nutrientReadModels = await repository.GetNutrientReadModelsAsync(1001);
        IReadOnlyDictionary<int, IReadOnlyList<UsdaNutrientReadModel>> nutrientReadModelMap =
            await repository.GetNutrientReadModelsByFdcIdsAsync([1001, 1002]);
        IReadOnlyDictionary<int, IReadOnlyList<UsdaNutrientReadModel>> emptyNutrientReadModelMap =
            await repository.GetNutrientReadModelsByFdcIdsAsync([]);
        IReadOnlyList<UsdaFoodPortionModel> portionReadModels = await repository.GetPortionReadModelsAsync(1001);
        IReadOnlyDictionary<int, UsdaDailyReferenceValueReadModel> referenceValueReadModels = await repository.GetDailyReferenceValueReadModelsAsync();

        Assert.Single(foods);
        Assert.NotNull(food);
        Assert.Equal(2, nutrients.Count);
        Assert.Equal("Carbohydrate", nutrients[0].Nutrient.Name);
        Assert.Single(portions);
        Assert.True(nutrientMap.ContainsKey(1001));
        Assert.Empty(emptyMap);
        Assert.True(referenceValues.ContainsKey(1));
        Assert.Equal(1001, Assert.Single(foodReadModels).FdcId);
        Assert.NotNull(foodReadModel);
        Assert.Equal("Apple raw", foodReadModel.Description);
        AssertUsdaNutrientReadModels(nutrientReadModels, nutrientReadModelMap);
        Assert.Empty(emptyNutrientReadModelMap);
        Assert.Equal(182, Assert.Single(portionReadModels).GramWeight);
        Assert.Equal(275, referenceValueReadModels[1].Value);
        Assert.Null(await repository.GetByFdcIdReadModelAsync(int.MaxValue));
        Assert.Empty(await repository.GetNutrientReadModelsAsync(int.MaxValue));
        Assert.Empty(await repository.GetDailyReferenceValueReadModelsAsync("child", "all"));
        Assert.Empty(owned.ChangeTracker.Entries());
        Assert.Empty(context.ChangeTracker.Entries());
    }

    private static void AssertUsdaNutrientReadModels(
        IReadOnlyList<UsdaNutrientReadModel> nutrientReadModels,
        IReadOnlyDictionary<int, IReadOnlyList<UsdaNutrientReadModel>> nutrientReadModelMap) {
        Assert.Equal("Carbohydrate", nutrientReadModels[0].Name);
        Assert.True(nutrientReadModelMap.ContainsKey(1001));
        Assert.Equal("Carbohydrate", nutrientReadModelMap[1001][0].Name);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedTimeProvider : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(2026, 5, 21, 0, 0, 0, TimeSpan.Zero);
    }

    [RequiresDockerFact]
    public async Task RecipeSocialRepositories_AddQueryUpdateAndDeleteLikesAndComments() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"social-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Shared recipe", servings: 2, description: "Description");
        context.Users.Add(user);
        context.Recipes.Add(recipe);
        await context.SaveChangesAsync();

        var likeRepository = new RecipeLikeRepository(context.RecipeLikes);
        RecipeLike like = await likeRepository.AddAsync(RecipeLike.Create(user.Id, recipe.Id));
        await context.SaveChangesAsync();

        Assert.NotNull(await likeRepository.GetByUserAndRecipeAsync(user.Id, recipe.Id));
        Assert.True(await likeRepository.ExistsByUserAndRecipeAsync(user.Id, recipe.Id));
        Assert.Equal(1, await likeRepository.CountByRecipeAsync(recipe.Id));

        await likeRepository.DeleteAsync(like);
        await context.SaveChangesAsync();
        Assert.False(await likeRepository.ExistsByUserAndRecipeAsync(user.Id, recipe.Id));
        Assert.Equal(0, await likeRepository.CountByRecipeAsync(recipe.Id));

        var commentRepository = new RecipeCommentRepository(context.RecipeComments, new UserRelatedDataReadService(context.Users));
        RecipeComment comment = await commentRepository.AddAsync(RecipeComment.Create(user.Id, recipe.Id, "First comment"));
        await context.SaveChangesAsync();
        comment.UpdateText("Updated comment");
        await commentRepository.UpdateAsync(comment);
        await context.SaveChangesAsync();

        RecipeComment? savedComment = await commentRepository.GetByIdAsync(comment.Id, asTracking: false);
        (IReadOnlyList<RecipeComment> comments, int totalComments) = await commentRepository.GetPagedByRecipeAsync(recipe.Id, page: 1, limit: 10);
        (IReadOnlyList<RecipeCommentReadModel> readModelComments, int totalReadModelComments) =
            await commentRepository.GetPagedReadModelsByRecipeAsync(recipe.Id, page: 1, limit: 10);

        Assert.NotNull(savedComment);
        Assert.Equal("Updated comment", savedComment.Text);
        Assert.Single(comments);
        Assert.Equal(1, totalComments);
        RecipeCommentReadModel readModel = Assert.Single(readModelComments);
        Assert.Multiple(
            () => Assert.Equal("Updated comment", readModel.Text),
            () => Assert.Null(readModel.AuthorFirstName),
            () => Assert.Equal(1, totalReadModelComments));

        await commentRepository.DeleteAsync(comment);
        await context.SaveChangesAsync();
        Assert.Null(await commentRepository.GetByIdAsync(comment.Id));
    }

    [RequiresDockerFact]
    public async Task RecipeSocialMappings_PreserveLikeUniquenessAndNavigationCascades() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"social-constraints-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Constraint recipe", servings: 1);
        context.Users.Add(user);
        context.Recipes.Add(recipe);
        context.RecipeComments.Add(RecipeComment.Create(user.Id, recipe.Id, "Comment"));
        context.RecipeLikes.Add(RecipeLike.Create(user.Id, recipe.Id));
        await context.SaveChangesAsync();

        context.RecipeLikes.Add(RecipeLike.Create(user.Id, recipe.Id));
        DbUpdateException exception = await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
        PostgresException postgresException = Assert.IsType<PostgresException>(exception.InnerException);
        Assert.Equal(PostgresErrorCodes.UniqueViolation, postgresException.SqlState);
        context.ChangeTracker.Clear();

        RecipeComment comment = await context.RecipeComments.SingleAsync();
        Assert.Equal(user.Id, comment.UserId);
        Assert.Equal(recipe.Id, comment.RecipeId);
        await context.Recipes.Where(item => item.Id == recipe.Id).ExecuteDeleteAsync();
        Assert.False(await context.RecipeComments.AnyAsync());
        Assert.False(await context.RecipeLikes.AnyAsync());

        var survivingAuthor = User.Create($"surviving-social-{Guid.NewGuid():N}@example.com", "hash");
        var survivingRecipe = Recipe.Create(survivingAuthor.Id, "Surviving recipe", servings: 1);
        context.Users.Add(survivingAuthor);
        context.Recipes.Add(survivingRecipe);
        context.RecipeLikes.AddRange(
            RecipeLike.Create(user.Id, survivingRecipe.Id),
            RecipeLike.Create(survivingAuthor.Id, survivingRecipe.Id));
        await context.SaveChangesAsync();
        Assert.Equal(2, await context.RecipeLikes.CountAsync());

        await context.Users.Where(item => item.Id == user.Id).ExecuteDeleteAsync();
        Assert.True(await context.Recipes.AnyAsync(item => item.Id == survivingRecipe.Id));
        RecipeLike survivingLike = Assert.Single(await context.RecipeLikes.AsNoTracking().ToListAsync());
        Assert.Multiple(() => {
            Assert.Equal(survivingAuthor.Id, survivingLike.UserId);
            Assert.Equal(survivingRecipe.Id, survivingLike.RecipeId);
        });
    }

    [RequiresDockerFact]
    public async Task MealPlanRepository_AddsAndQueriesCuratedAndUserPlans() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"meal-plans-{Guid.NewGuid():N}@example.com", "hash");
        var outsider = User.Create($"meal-plans-outsider-{Guid.NewGuid():N}@example.com", "hash");
        var recipe = Recipe.Create(user.Id, "Plan recipe", servings: 2, description: "Description", visibility: Visibility.Public);
        context.Users.AddRange(user, outsider);
        context.Recipes.Add(recipe);
        await context.SaveChangesAsync();

        var curated = MealPlan.CreateCurated("Balanced curated", "Curated", DietType.Balanced, durationDays: 7, targetCaloriesPerDay: 2000);
        curated.AddDay(1).AddMeal(MealType.Breakfast, recipe.Id, servings: 1);
        var keto = MealPlan.CreateCurated("Keto curated", "Curated", DietType.Keto, durationDays: 7, targetCaloriesPerDay: 1800);
        var userPlan = MealPlan.CreateForUser(user.Id, "User plan", description: null, DietType.Balanced, durationDays: 3, targetCaloriesPerDay: null);
        var repository = new MealPlanRepository(context.MealPlans, new MealPlanCompositionReader(context));
        var composition = new MealPlanCompositionReader(context);
        Assert.Empty(await composition.GetRecipeSnapshotsAsync([], user.Id));
        Assert.Equal(recipe.Name, (await composition.GetRecipeSnapshotsAsync([recipe.Id], user.Id))[recipe.Id].Name);

        await repository.AddAsync(curated);
        await repository.AddAsync(keto);
        await repository.AddAsync(userPlan);
        await context.SaveChangesAsync();

        MealPlan? withDays = await repository.GetByIdAsync(curated.Id, includeDays: true);
        MealPlan? curatedForAdoption = await repository.GetCuratedForAdoptionAsync(curated.Id, user.Id);
        MealPlan? privateForAdoption = await repository.GetCuratedForAdoptionAsync(userPlan.Id, user.Id);
        MealPlan? curatedForOutsider = await repository.GetAccessibleByIdAsync(curated.Id, outsider.Id, includeDays: true);
        MealPlan? privateForOwner = await repository.GetAccessibleByIdAsync(userPlan.Id, user.Id, includeDays: true);
        MealPlan? privateForOutsider = await repository.GetAccessibleByIdAsync(userPlan.Id, outsider.Id, includeDays: true);
        IReadOnlyList<MealPlan> balancedCurated = await repository.GetCuratedAsync(DietType.Balanced);
        IReadOnlyList<MealPlan> allCurated = await repository.GetCuratedAsync();
        IReadOnlyList<MealPlan> userPlans = await repository.GetByUserAsync(user.Id);
        MealPlanReadModel? readModel = await repository.GetReadModelByIdAsync(curated.Id, outsider.Id);
        IReadOnlyList<MealPlanSummaryReadModel> balancedCuratedReadModels = await repository.GetCuratedSummaryReadModelsAsync(DietType.Balanced);
        IReadOnlyList<MealPlanSummaryReadModel> userPlanReadModels = await repository.GetByUserSummaryReadModelsAsync(user.Id);

        Assert.NotNull(withDays);
        Assert.Single(withDays.Days);
        Assert.NotNull(curatedForAdoption);
        Assert.Null(privateForAdoption);
        Assert.NotNull(curatedForOutsider);
        Assert.NotNull(privateForOwner);
        Assert.Null(privateForOutsider);
        Assert.Single(balancedCurated);
        Assert.Equal(2, allCurated.Count);
        Assert.Single(userPlans);
        Assert.NotNull(readModel);
        Assert.Equal(curated.Id.Value, readModel.Id);
        Assert.Equal("Breakfast", Assert.Single(Assert.Single(readModel.Days).Meals).MealType);
        Assert.Equal(1, Assert.Single(balancedCuratedReadModels).TotalRecipes);
        Assert.Single(userPlanReadModels);
    }

    [RequiresDockerFact]
    public async Task AdminImpersonationSessionRepository_ReturnsProjectedRows() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var actor = User.Create($"admin-actor-{Guid.NewGuid():N}@example.com", "hash");
        var target = User.Create($"admin-target-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.AddRange(actor, target);
        await context.SaveChangesAsync();

        var sessionQuery = new AdminImpersonationSessionQuery(context);
        DateTime started = new(2030, 1, 2, 12, 0, 0, DateTimeKind.Utc);
        var sessionRepository = new AdminImpersonationSessionRepository(context.AdminImpersonationSessions);
        await sessionRepository.AddAsync(AdminImpersonationSession.Start(
            actor.Id,
            target.Id,
            "Investigating support ticket",
            "127.0.0.1",
            "UnitTest",
            started));
        await context.SaveChangesAsync();

        (IReadOnlyList<AdminImpersonationSessionReadModel> sessions, int totalSessions) =
            await sessionQuery.GetPagedAsync(page: 0, limit: 500, search: "support");

        Assert.Single(sessions);
        Assert.Equal(1, totalSessions);
        (IReadOnlyList<AdminImpersonationSessionReadModel> filtered, int filteredTotal) = await sessionQuery.GetPagedAsync(
            1, 10, search: null, CancellationToken.None, new DateTimeOffset(started.AddSeconds(-1)), new DateTimeOffset(started.AddSeconds(1)), actor.Id.Value, target.Id.Value);
        Assert.Equal(1, filteredTotal);
        Assert.Equal(actor.Id.Value, Assert.Single(filtered).ActorUserId);
        (IReadOnlyList<AdminImpersonationSessionReadModel> excluded, int excludedTotal) = await sessionQuery.GetPagedAsync(
            1, 10, search: null, CancellationToken.None, toUtc: new DateTimeOffset(started));
        Assert.Empty(excluded);
        Assert.Equal(0, excludedTotal);
    }

    [RequiresDockerFact]
    public async Task BillingRepositories_ReturnRows() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var target = User.Create($"billing-target-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(target);
        await context.SaveChangesAsync();

        var subscriptionRepository = new BillingSubscriptionRepository(context.BillingSubscriptions, context.BillingPayments);
        BillingSubscription subscription = CreateActiveSubscription(target);
        await subscriptionRepository.AddAsync(subscription);
        await context.SaveChangesAsync();

        Assert.NotNull(await subscriptionRepository.GetByUserIdAsync(target.Id));
        BillingSubscriptionOverviewReadModel? overview = await subscriptionRepository.GetOverviewReadModelByUserIdAsync(target.Id);
        Assert.NotNull(await subscriptionRepository.GetByExternalCustomerIdAsync(BillingProviderNames.Stripe, "customer-1"));
        Assert.NotNull(await subscriptionRepository.GetByExternalSubscriptionIdAsync(BillingProviderNames.Stripe, "subscription-1"));
        Assert.NotNull(await subscriptionRepository.GetByExternalPaymentMethodIdAsync(BillingProviderNames.Stripe, "payment-method-1"));
        Assert.Single(await subscriptionRepository.GetDueForRenewalAsync(BillingProviderNames.Stripe, DateTime.UtcNow.AddDays(30), limit: 10));
        Assert.NotNull(overview);
        BillingSubscriptionOverviewReadModel overviewValue = overview;
        Assert.Equal(target.Id.Value, overviewValue.UserId);
        Assert.Equal(BillingProviderNames.Stripe, overviewValue.Provider);
        Assert.Equal("active", overviewValue.Status);
        Assert.False(overviewValue.HasPremiumPaymentHistory);

        var paymentRepository = new BillingPaymentRepository(context.BillingPayments);
        BillingPayment payment = await paymentRepository.AddAsync(CreatePayment(target, subscription.Id));
        await context.SaveChangesAsync();

        Assert.Same(payment, await paymentRepository.GetByExternalPaymentIdAsync(BillingProviderNames.Stripe, "payment-1"));
        payment.ApplyProviderResult(
            subscription.Id,
            externalCustomerId: null,
            externalSubscriptionId: null,
            externalPaymentMethodId: null,
            externalPriceId: null,
            plan: null,
            status: "refunded",
            kind: "subscription",
            amount: null,
            currency: null,
            currentPeriodStartUtc: null,
            currentPeriodEndUtc: null,
            webhookEventId: null,
            providerMetadataJson: null);
        await paymentRepository.UpdateAsync(payment);

        var webhookRepository = new BillingWebhookEventRepository(context.BillingWebhookEvents);
        BillingWebhookEvent webhookEvent = await webhookRepository.AddAsync(BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Stripe,
            $"event-{Guid.NewGuid():N}",
            "invoice.paid",
            externalObjectId: null,
            DateTime.UtcNow.AddMinutes(-1),
            "{}",
            "{}"));
        await context.SaveChangesAsync();

        subscription.UpdateCheckoutContext(BillingProviderNames.TelegramStars, "stars-customer", externalPriceId: null, plan: "monthly");
        await context.SaveChangesAsync();
        BillingSubscriptionOverviewReadModel? afterPayment = await subscriptionRepository.GetOverviewReadModelByUserIdAsync(target.Id);
        Assert.NotNull(afterPayment);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, afterPayment.Status);
        Assert.True(afterPayment.HasPremiumPaymentHistory);

        Assert.True(await webhookRepository.ExistsAsync(BillingProviderNames.Stripe, webhookEvent.EventId));
        Assert.Same(webhookEvent, await webhookRepository.GetByIdAsync(webhookEvent.TypedId));
        Assert.Contains(webhookEvent, await webhookRepository.GetPendingAsync(limit: 10));
        webhookEvent.MarkProcessed(DateTime.UtcNow);
        await webhookRepository.UpdateAsync(webhookEvent);
        await context.SaveChangesAsync();
    }

    [RequiresDockerFact]
    public async Task PostgresBillingCheckoutLock_AcquiresAndReleasesAdvisoryLock() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var checkoutLock = new PostgresBillingCheckoutLock(new EfModuleSessionLock(context));

        IAsyncDisposable releaser = await checkoutLock.AcquireAsync(Guid.NewGuid());
        Assert.Equal(ConnectionState.Closed, context.Database.GetDbConnection().State);
        await releaser.DisposeAsync();
        await releaser.DisposeAsync();

        Assert.False(context.Database.GetDbConnection().State == ConnectionState.Open);
    }

    [RequiresDockerFact]
    public async Task BillingTransactionRunner_SerializesMatchingWebhookKeys() {
        await using FoodDiaryDbContext firstContext = await databaseFixture.CreateDbContextAsync();
        string connectionString = firstContext.Database.GetConnectionString()!;
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(connectionString);
        var firstRunner = new EfBillingTransactionRunner(new EfModuleTransactionCoordinator(firstContext, new EfUnitOfWork(firstContext, Substitute.For<IDomainEventPublisher>(), NullLogger<EfUnitOfWork>.Instance)));
        var secondRunner = new EfBillingTransactionRunner(new EfModuleTransactionCoordinator(secondContext, new EfUnitOfWork(secondContext, Substitute.For<IDomainEventPublisher>(), NullLogger<EfUnitOfWork>.Instance)));
        var firstEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var releaseFirst = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var secondEntered = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        Task firstTask = firstRunner.ExecuteSerializedAsync("billing-webhook:paddle:sub_123", async _ => {
            firstEntered.SetResult();
            await releaseFirst.Task.ConfigureAwait(false);
        });
        await firstEntered.Task.WaitAsync(TimeSpan.FromSeconds(5), TimeProvider.System);

        Task secondTask = secondRunner.ExecuteSerializedAsync("billing-webhook:paddle:sub_123", _ => {
            secondEntered.SetResult();
            return Task.CompletedTask;
        });

        await Assert.ThrowsAsync<TimeoutException>(() =>
            secondEntered.Task.WaitAsync(TimeSpan.FromMilliseconds(250), TimeProvider.System));
        releaseFirst.SetResult();
        await Task.WhenAll(firstTask, secondTask).WaitAsync(TimeSpan.FromSeconds(5), TimeProvider.System);
        Assert.True(secondEntered.Task.IsCompletedSuccessfully);
    }

    [RequiresDockerFact]
    public async Task PostgresBillingCheckoutLock_WhenContextConnectionIsAborted_UsesIndependentConnection() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        await context.Database.OpenConnectionAsync();
        var connection = (NpgsqlConnection)context.Database.GetDbConnection();
        await using (var command = new NpgsqlCommand("BEGIN; SELECT missing_billing_lock_test_function()", connection)) {
            await Assert.ThrowsAsync<PostgresException>(() => command.ExecuteNonQueryAsync());
        }
        var checkoutLock = new PostgresBillingCheckoutLock(new EfModuleSessionLock(context));

        IAsyncDisposable releaser = await checkoutLock.AcquireAsync(Guid.NewGuid());
        await releaser.DisposeAsync();

        Assert.Equal(ConnectionState.Open, context.Database.GetDbConnection().State);
        await context.Database.CloseConnectionAsync();
    }

    [Fact]
    public async Task PostgresBillingCheckoutLock_WhenConnectionCannotBeOpened_PropagatesFailure() {
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql("Host=127.0.0.1;Port=1;Database=unavailable;Username=unavailable;Password=unavailable;Timeout=1")
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        var checkoutLock = new PostgresBillingCheckoutLock(new EfModuleSessionLock(context));

        NpgsqlException exception = await Assert.ThrowsAsync<NpgsqlException>(() =>
            checkoutLock.AcquireAsync(Guid.NewGuid()));

        Assert.NotNull(exception.InnerException);
        Assert.NotEqual(ConnectionState.Open, context.Database.GetDbConnection().State);
    }

    [RequiresDockerFact]
    public async Task AdminBillingRepository_ReturnsProjectedRows() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var target = User.Create($"admin-billing-target-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(target);
        await context.SaveChangesAsync();

        BillingSubscription subscription = CreateActiveSubscription(target);
        context.BillingSubscriptions.Add(subscription);
        context.BillingPayments.Add(CreatePayment(target, subscription.Id));
        BillingWebhookEvent webhookEvent = CreateWebhookEvent();
        context.BillingWebhookEvents.Add(webhookEvent);
        await context.SaveChangesAsync();

        var adminBillingRepository = new AdminBillingRepository(context);
        AdminBillingListFilter filter = new(
            Page: 1,
            Limit: 20,
            Provider: BillingProviderNames.Stripe,
            Status: null,
            Kind: null,
            Search: "customer-1",
            FromUtc: DateTime.UtcNow.AddDays(-1),
            ToUtc: DateTime.UtcNow.AddDays(1));

        Assert.Single((await adminBillingRepository.GetSubscriptionsAsync(filter)).Items);
        Assert.Single((await adminBillingRepository.GetSubscriptionsAsync(filter with { Search = target.Id.Value.ToString() })).Items);
        Assert.Single((await adminBillingRepository.GetPaymentsAsync(filter with { Search = subscription.Id.ToString() })).Items);
        Assert.Single((await adminBillingRepository.GetPaymentsAsync(filter with { Search = target.Id.Value.ToString() })).Items);
        Assert.Single((await adminBillingRepository.GetWebhookEventsAsync(filter with { Search = webhookEvent.Id.ToString() })).Items);
        Assert.Single((await adminBillingRepository.GetSubscriptionsAsync(filter with { Status = "active" })).Items);
        Assert.Single((await adminBillingRepository.GetPaymentsAsync(filter with { Status = "succeeded", Kind = "subscription" })).Items);
        Assert.Single((await adminBillingRepository.GetWebhookEventsAsync(filter with { Status = "processed", Search = webhookEvent.EventId })).Items);
    }

    [RequiresDockerFact]
    public async Task AdminBillingRepository_RevenueSummaryAggregatesCompletedPaddleFinancials() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var target = User.Create($"admin-revenue-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(target);
        await context.SaveChangesAsync();
        var occurredAtUtc = new DateTime(2026, 7, 15, 12, 0, 0, DateTimeKind.Utc);

        context.BillingPayments.Add(BillingPayment.Create(
            target.Id, billingSubscriptionId: null, BillingProviderNames.Paddle, "txn_revenue", "ctm_revenue",
            externalSubscriptionId: null, externalPaymentMethodId: null, "pri_monthly", "monthly", "completed",
            BillingPaymentKinds.Transaction, 100m, "USD", currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            "evt_transaction", providerMetadataJson: null, tax: 20m, fee: 5m, earnings: 95m,
            payoutCurrency: "EUR", payoutEarnings: 88m, occurredAtUtc: occurredAtUtc));
        context.BillingPayments.Add(BillingPayment.Create(
            target.Id, billingSubscriptionId: null, BillingProviderNames.Paddle, "adj_refund", "ctm_revenue",
            externalSubscriptionId: null, externalPaymentMethodId: null, externalPriceId: null, plan: null, "approved",
            BillingPaymentKinds.Refund, -10m, "USD", currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            "evt_refund", providerMetadataJson: null, tax: -2m, fee: -0.5m, earnings: -9.5m,
            payoutCurrency: "EUR", payoutEarnings: -8.8m, occurredAtUtc: occurredAtUtc));
        await context.SaveChangesAsync();

        var repository = new AdminBillingRepository(context);
        AdminBillingRevenueSummaryReadModel summary = await repository.GetRevenueSummaryAsync(
            occurredAtUtc.AddDays(-1),
            occurredAtUtc.AddDays(1));

        Assert.Equal(summary.Currencies, await repository.GetRevenueCurrenciesAsync(occurredAtUtc.AddDays(-1), occurredAtUtc.AddDays(1)));
        AdminBillingRevenueCurrencyReadModel usd = Assert.Single(summary.Currencies);
        Assert.Multiple(
            () => Assert.Equal(100m, usd.Gross),
            () => Assert.Equal(10m, usd.Refunds),
            () => Assert.Equal(90m, usd.Net),
            () => Assert.Equal(20m, usd.Tax),
            () => Assert.Equal(4.5m, usd.PaddleFees),
            () => Assert.Equal(85.5m, usd.PaddleEarnings),
            () => Assert.Equal(1, usd.EarningsTrackedPayments));
    }

    private static BillingSubscription CreateActiveSubscription(User user) {
        var subscription = BillingSubscription.CreatePending(
            user.Id,
            BillingProviderNames.Stripe,
            "customer-1",
            "price-monthly",
            "monthly");
        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            "subscription-1",
            "payment-method-1",
            "price-monthly",
            "monthly",
            "active",
            DateTime.UtcNow.AddDays(-10),
            DateTime.UtcNow.AddDays(20),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            webhookEventId: "event-subscription",
            syncedAtUtc: DateTime.UtcNow,
            providerMetadataJson: "{}");
        return subscription;
    }

    private static BillingPayment CreatePayment(User user, Guid subscriptionId) {
        return BillingPayment.Create(
            user.Id,
            subscriptionId,
            BillingProviderNames.Stripe,
            "payment-1",
            "customer-1",
            "subscription-1",
            "payment-method-1",
            "price-monthly",
            "monthly",
            "succeeded",
            "subscription",
            199m,
            "USD",
            DateTime.UtcNow.AddDays(-10),
            DateTime.UtcNow.AddDays(20),
            "event-payment",
            "{}");
    }

    private static BillingWebhookEvent CreateWebhookEvent() {
        return BillingWebhookEvent.CreateProcessed(
            BillingProviderNames.Stripe,
            "event-1",
            "invoice.paid",
            "payment-1",
            DateTime.UtcNow,
            "{}");
    }

    [RequiresDockerFact]
    public async Task EmailTemplateRepository_GetsOrdersAndUpsertsTemplates() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var repository = new EmailTemplateRepository(context.EmailTemplates);

        await repository.UpsertAsync("welcome", "en", "Welcome", "<p>Hello</p>", "Hello", isActive: true);
        await context.SaveChangesAsync();
        await repository.UpsertAsync("welcome", "en", "Welcome back", "<p>Hi</p>", "Hi", isActive: false);
        await context.SaveChangesAsync();
        await repository.UpsertAsync("reset", "ru", "Reset", "<p>Reset</p>", "Reset", isActive: true);
        await context.SaveChangesAsync();

        IReadOnlyList<EmailTemplate> templates = await repository.GetAllAsync();
        IReadOnlyList<EmailTemplateReadModel> templateReadModels = await repository.GetAllReadModelsAsync();
        EmailTemplate? template = await repository.GetByKeyAsync("welcome", "en");

        Assert.Contains(
            templates,
            item => string.Equals(item.Key, "reset", StringComparison.Ordinal) &&
                    string.Equals(item.Locale, "ru", StringComparison.Ordinal));
        Assert.Contains(
            templates,
            item => string.Equals(item.Key, "welcome", StringComparison.Ordinal) &&
                    string.Equals(item.Locale, "en", StringComparison.Ordinal));
        Assert.NotNull(template);
        Assert.Contains(templateReadModels, item => string.Equals(item.Subject, "Welcome back", StringComparison.Ordinal));
        Assert.Equal("Welcome back", template.Subject);
        Assert.False(template.IsActive);
        EmailTemplateRevisionReadModel revision = Assert.Single(await repository.GetRevisionsAsync("welcome", "en", CancellationToken.None));
        Assert.Equal("Welcome", revision.Subject);
        Assert.Equal("Hello", revision.TextBody);
        Assert.True(revision.IsActive);
        Assert.Empty(await repository.GetRevisionsAsync("welcome", "ru", CancellationToken.None));
        context.ChangeTracker.Clear();
        await repository.UpsertAsync("welcome", "en", revision.Subject, revision.HtmlBody, revision.TextBody, revision.IsActive);
        await context.SaveChangesAsync();
        Assert.Equal(2, (await repository.GetRevisionsAsync("welcome", "en", CancellationToken.None)).Count);
        Assert.Equal("Welcome", (await repository.GetByKeyAsync("welcome", "en"))?.Subject);
    }
}
