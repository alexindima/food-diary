using System.Globalization;
using FoodDiary.Modules.Identity.Contracts.Authentication.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using Microsoft.Extensions.Options;
using FoodDiary.Authentication.Contracts.Options;
using FoodDiary.Modules.Identity.Domain.ValueObjects.Ids;
using FoodDiary.Modules.ContentReports.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence.Recipes;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Identity.Domain.Entities.Users;
using FoodDiary.Modules.Hydration.Domain.Entities.Tracking;
using FoodDiary.Modules.Fasting.Domain.ValueObjects.Ids;
using FoodDiary.Modules.Fasting.Domain.Enums;
using FoodDiary.Modules.Exercises.Domain.Enums;
using FoodDiary.Modules.Exercises.Domain.Entities.Tracking;
using FoodDiary.Modules.DailyAdvices.Domain.Entities.Content;
using FoodDiary.Modules.Identity.Infrastructure.Persistence.Users;
using FoodDiary.Outbox.Infrastructure.Persistence;
using FoodDiary.Modules.ContentReports.Domain.Entities;
using FoodDiary.Modules.ContentReports.Domain.Contracts.Enums;
using FoodDiary.Modules.ContentReports.Contracts.Models;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Infrastructure.Persistence;
using FoodDiary.ReadModel.Composition.Identity;
using FoodDiary.ReadModel.Composition.Recipes;
using FoodDiary.ReadModel.Composition.Products;
using FoodDiary.ReadModel.Composition.Favorites;
using FoodDiary.ReadModel.Composition.ContentReports;
using FoodDiary.Outbox.Management.Contracts.Common.Abstractions.Outbox;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Exercises.Infrastructure.Persistence;
using FoodDiary.Email.Contracts.Email.Common;
using FoodDiary.Modules.Exercises.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Fasting.Application.Abstractions.Common;
using FoodDiary.Modules.Lessons.Application.Abstractions.Models;
using FoodDiary.Modules.Lessons.Contracts.Models;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Models;
using FoodDiary.Modules.Lessons.Domain.Entities.Content;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Notifications.Domain.Entities;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.RecipeCommunity.Domain.Entities.Recipes;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.BodyMetrics.Domain.Entities.Tracking;
using FoodDiary.Modules.Fasting.Domain.Entities.Tracking.Fasting;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.BodyMetrics.Infrastructure.Persistence;
using FoodDiary.Modules.Lessons.Infrastructure.Persistence;
using FoodDiary.Modules.ContentReports.Infrastructure.Persistence;
using FoodDiary.Email.PersistenceModel;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteProducts;
using FoodDiary.Modules.Favorites.Infrastructure.Persistence.FavoriteRecipes;
using FoodDiary.Modules.Images.PersistenceModel.Images;
using FoodDiary.Modules.Notifications.PersistenceModel;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.ShoppingLists;
using FoodDiary.Modules.Hydration.Infrastructure.Persistence;
using FoodDiary.Modules.DailyAdvices.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Infrastructure.Persistence.Users;
using FoodDiary.Modules.Fasting.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

#pragma warning disable MA0004
#pragma warning disable MA0051

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed partial class PersistenceRepositoryCoverageIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime FixedNow = new(2026, 5, 21, 0, 0, 0, DateTimeKind.Utc);
    private static readonly TimeProvider FixedTime = new FixedDateTimeProvider(FixedNow);

    [RequiresDockerFact]
    public async Task PublicRecipeOrdering_AppliesBeforePagingAndKeepsUnknownTimeLastAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"sort-{Guid.NewGuid():N}@example.com", "hash");
        string prefix = Guid.NewGuid().ToString("N");
        var slow = Recipe.Create(owner.Id, prefix + "-Alpha", 1, prepTime: 20, cookTime: 30);
        var fast = Recipe.Create(owner.Id, prefix + "-Zulu", 1, prepTime: 5, cookTime: 5);
        var tied = Recipe.Create(owner.Id, prefix + "-Beta", 1, prepTime: 10);
        var unknown = Recipe.Create(owner.Id, prefix + "-Unknown", 1);
        var hidden = Recipe.Create(owner.Id, prefix + "-Private", 1, prepTime: 1, visibility: Visibility.Private);
        context.Users.Add(owner);
        context.Recipes.AddRange(slow, fast, tied, unknown, hidden);
        // PostgreSQL stores microseconds; explicit dates avoid accidental ties from real-time creation.
        context.Entry(slow).Property(recipe => recipe.CreatedOnUtc).CurrentValue = FixedNow;
        context.Entry(fast).Property(recipe => recipe.CreatedOnUtc).CurrentValue = FixedNow.AddMinutes(1);
        context.Entry(tied).Property(recipe => recipe.CreatedOnUtc).CurrentValue = FixedNow.AddMinutes(1);
        context.Entry(unknown).Property(recipe => recipe.CreatedOnUtc).CurrentValue = FixedNow.AddMinutes(2);
        await context.SaveChangesAsync();
        var reader = new RecipeOverviewReadService(context);
        Recipe[] knownFast = [fast, tied];
        RecipeId[] expectedFast = [.. knownFast
            .OrderBy(recipe => recipe.Id.Value.ToString("N"), StringComparer.Ordinal)
            .Select(recipe => recipe.Id), slow.Id, unknown.Id];
        var filters = new RecipeQueryFilters(prefix, SortBy: "fastest");
        (IReadOnlyList<RecipeOverviewReadItem> first, int total) = await reader.GetPagedAsync(UserId.Empty, includePublic: true, 1, 2, filters);
        (IReadOnlyList<RecipeOverviewReadItem> second, _) = await reader.GetPagedAsync(UserId.Empty, includePublic: true, 2, 2, filters);
        Assert.Equal(4, total);
        Assert.Equal(expectedFast, first.Concat(second).Select(item => item.Id));
        (IReadOnlyList<RecipeOverviewReadItem> names, _) = await reader.GetPagedAsync(UserId.Empty, includePublic: true, 1, 20, filters with { SortBy = "name" });
        Assert.Equal(new[] { slow.Id, tied.Id, unknown.Id, fast.Id }, names.Select(item => item.Id));
        (IReadOnlyList<RecipeOverviewReadItem> newest, _) = await reader.GetPagedAsync(UserId.Empty, includePublic: true, 1, 20, filters with { SortBy = "newest" });
        Recipe[] visible = [slow, fast, tied, unknown];
        Assert.Equal(visible.OrderByDescending(recipe => recipe.CreatedOnUtc)
            .ThenBy(recipe => recipe.Id.Value.ToString("N"), StringComparer.Ordinal)
            .Select(recipe => recipe.Id), newest.Select(item => item.Id));
    }

    [RequiresDockerFact]
    public async Task RefreshSession_ConcurrentRotationAndLogout_LeavesSessionRevoked() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        var user = User.Create($"session-race-{Guid.NewGuid():N}@example.com", "hash");
        var session = UserRefreshTokenSession.Create(
            id: RefreshTokenSessionId.New(),
            userId: user.Id,
            refreshTokenHash: "expected-hash",
            rememberMe: false,
            authProvider: "password",
            ipAddress: null,
            userAgent: null,
            nowUtc: FixedNow);
        await using (FoodDiaryDbContext setupContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true)) {
            await setupContext.Database.MigrateAsync();
            setupContext.Users.Add(user);
            setupContext.UserRefreshTokenSessions.Add(session);
            await setupContext.SaveChangesAsync();
        }

        await using FoodDiaryDbContext rotateContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await using FoodDiaryDbContext revokeContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        var rotateRepository = new RefreshTokenSessionRepository(rotateContext.UserRefreshTokenSessions, rotateContext.Database, TimeProvider.System, Options.Create(new JwtOptions { RefreshTokenExpirationDays = 30, RememberMeRefreshTokenExpirationDays = 90 }));
        var revokeRepository = new RefreshTokenSessionRepository(revokeContext.UserRefreshTokenSessions, revokeContext.Database, TimeProvider.System, Options.Create(new JwtOptions { RefreshTokenExpirationDays = 30, RememberMeRefreshTokenExpirationDays = 90 }));

        Task<bool> rotate = rotateRepository.TryRotateAsync(
            id: session.Id,
            userId: user.Id,
            expectedRefreshTokenHash: "expected-hash",
            newRefreshTokenHash: "new-hash",
            rememberMe: false,
            rotatedAtUtc: FixedNow.AddMinutes(1));
        Task revoke = revokeRepository.RevokeByIdAsync(
            id: session.Id,
            userId: user.Id,
            revokedAtUtc: FixedNow.AddMinutes(1));
        await Task.WhenAll(rotate, revoke);

        await using FoodDiaryDbContext verifyContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        UserRefreshTokenSession persisted = Assert.IsType<UserRefreshTokenSession>(
            await verifyContext.UserRefreshTokenSessions.SingleAsync(candidate => candidate.Id == session.Id));
        Assert.False(persisted.IsActive);
        Assert.Null(persisted.PreviousRefreshTokenHash);
    }

    [RequiresDockerFact]
    public async Task CachedProductRepository_WhenPublicProductBecomesPrivate_RevokesOtherUsersCachedAccess() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"cache-owner-{Guid.NewGuid():N}@example.com", "hash");
        var reader = User.Create($"cache-reader-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(
            owner.Id,
            "Cached public product",
            MeasurementUnit.G,
            100,
            100,
            100,
            10,
            5,
            10,
            1,
            0,
            visibility: Visibility.Public);
        context.Users.AddRange(owner, reader);
        context.Products.Add(product);
        await context.SaveChangesAsync();

        await using ProductsDbContext owned = CreateProductsContext(context);
        var repository = new ProductRepository(owned, new ProductUsageQuery(context));
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var cachedRepository = new CachedProductRepository(repository, cache);
        Assert.NotNull(await cachedRepository.GetByIdAsync(product.Id, reader.Id, includePublic: true));

        Product? tracked = await cachedRepository.GetByIdForUpdateAsync(product.Id, owner.Id, includePublic: false);
        Assert.NotNull(tracked);
        tracked.ChangeVisibility(Visibility.Private);
        await cachedRepository.UpdateAsync(tracked);
        await owned.SaveChangesAsync();

        Assert.Null(await cachedRepository.GetByIdAsync(product.Id, reader.Id, includePublic: true));
        Assert.NotNull(await cachedRepository.GetByIdAsync(product.Id, owner.Id, includePublic: false));
    }

    [RequiresDockerFact]
    public async Task FavoriteRepositories_WhenPublicSourcesBecomePrivate_RevokeReaderAccessButAllowRemoval() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"favorite-owner-{Guid.NewGuid():N}@example.com", "hash");
        var reader = User.Create($"favorite-reader-{Guid.NewGuid():N}@example.com", "hash");
        var product = Product.Create(
            owner.Id,
            "Public favorite product",
            MeasurementUnit.G,
            100,
            100,
            100,
            10,
            5,
            10,
            1,
            0,
            visibility: Visibility.Public);
        var recipe = Recipe.Create(owner.Id, "Public favorite recipe", servings: 1, visibility: Visibility.Public);
        var favoriteProduct = FavoriteProduct.Create(reader.Id, product.Id);
        var favoriteRecipe = FavoriteRecipe.Create(reader.Id, recipe.Id);
        var ownerFavoriteProduct = FavoriteProduct.Create(owner.Id, product.Id);
        var ownerFavoriteRecipe = FavoriteRecipe.Create(owner.Id, recipe.Id);
        context.Users.AddRange(owner, reader);
        context.Products.Add(product);
        context.Recipes.Add(recipe);
        context.FavoriteProducts.AddRange(favoriteProduct, ownerFavoriteProduct);
        context.FavoriteRecipes.AddRange(favoriteRecipe, ownerFavoriteRecipe);
        await context.SaveChangesAsync();
        var productRepository = new FavoriteProductRepository(context.FavoriteProducts, new FavoriteProductQuery(context));
        var recipeRepository = new FavoriteRecipeRepository(context.FavoriteRecipes, new FavoriteRecipeQuery(context));

        Assert.Single(await productRepository.GetAllReadModelsAsync(reader.Id));
        Assert.True(await productRepository.ExistsByProductIdAsync(product.Id, reader.Id));
        Assert.Single(await recipeRepository.GetAllReadModelsAsync(reader.Id));
        Assert.True(await recipeRepository.ExistsByRecipeIdAsync(recipe.Id, reader.Id));

        product.ChangeVisibility(Visibility.Private);
        recipe.ChangeVisibility(Visibility.Private);
        await context.SaveChangesAsync();

        Assert.Empty(await productRepository.GetAllReadModelsAsync(reader.Id));
        Assert.False(await productRepository.ExistsByProductIdAsync(product.Id, reader.Id));
        Assert.Null(await productRepository.GetByIdAsync(favoriteProduct.Id, reader.Id));
        Assert.NotNull(await productRepository.GetOwnedByIdAsync(favoriteProduct.Id, reader.Id));
        Assert.Empty(await recipeRepository.GetAllReadModelsAsync(reader.Id));
        Assert.False(await recipeRepository.ExistsByRecipeIdAsync(recipe.Id, reader.Id));
        Assert.Null(await recipeRepository.GetByIdAsync(favoriteRecipe.Id, reader.Id));
        Assert.NotNull(await recipeRepository.GetOwnedByIdAsync(favoriteRecipe.Id, reader.Id));

        Assert.Single(await productRepository.GetAllReadModelsAsync(owner.Id));
        Assert.Single(await recipeRepository.GetAllReadModelsAsync(owner.Id));
    }

    [RequiresDockerFact]
    public async Task OutboxDeadLetterReplayService_ReplaysImageAndWebPushInsideTransactions() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"replay-{Guid.NewGuid():N}@example.com", "hash");
        var notification = Notification.Create(user.Id, "info", "{}");
        var image = ImageObjectDeletionOutboxMessage.Create("users/test/replay.webp", FixedNow.AddMinutes(-2));
        var webPush = NotificationWebPushOutboxMessage.Create(notification.Id, FixedNow.AddMinutes(-2));
        image.MarkDeadLettered("image failure", FixedNow.AddMinutes(-1));
        webPush.MarkDeadLettered("push failure", FixedNow.AddMinutes(-1));
        context.Users.Add(user);
        context.Notifications.Add(notification);
        context.ImageObjectDeletionOutbox.Add(image);
        context.NotificationWebPushOutbox.Add(webPush);
        await context.SaveChangesAsync();
        using var replayScope = new OutboxReplayTestScope(context, FixedTime);
        IOutboxDeadLetterReplayService service = replayScope.Service;

        await service.ReplayAsync(
            "image_object_deletion",
            image.Id,
            "operator@example.com",
            "Storage recovered",
            expectedAttemptCount: 1,
            CancellationToken.None);
        await service.ReplayAsync(
            "notification_web_push",
            webPush.Id,
            "operator@example.com",
            "Push provider recovered",
            expectedAttemptCount: 1,
            CancellationToken.None);

        ImageObjectDeletionOutboxMessage savedImage = await context.ImageObjectDeletionOutbox.AsNoTracking().SingleAsync();
        NotificationWebPushOutboxMessage savedPush = await context.NotificationWebPushOutbox.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.Null(savedImage.DeadLetteredOnUtc),
            () => Assert.Null(savedPush.DeadLetteredOnUtc),
            () => Assert.Equal(2, context.OutboxReplayAudits.Count()));
    }

    [RequiresDockerFact]
    public async Task NutritionLessonRepository_SeparatesFirstUnreadAcrossPagesAndKeepsLocalizedProgress() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("academy-catalog@example.com", "hash");
        var other = User.Create("academy-other@example.com", "hash");
        context.Users.AddRange(user, other);
        var category = LessonCategory.Parse(" Sports-Nutrition ");
        var repository = new NutritionLessonRepository(context.NutritionLessons, context.UserLessonProgress,
            context.LessonCategoryDefinitions, context.Database);
        await repository.SetCategoryAsync(category, "ru", "Спортивное питание", "nutrition", "teal");
        await repository.SetCategoryAsync(category, "en", "Sports nutrition", "menu_book", "orange");
        NutritionLesson[] articles = [.. Enumerable.Range(0, 23).Select(index => NutritionLesson.Create(
            "Lesson " + index.ToString(CultureInfo.InvariantCulture), "Body", summary: null, index == 22 ? "en" : "ru", category, LessonDifficulty.Beginner, 5, index))];
        articles[20].SetPublication(isPublished: false);
        await repository.AddRangeAsync(articles);
        foreach (NutritionLesson lesson in articles.Take(19)) {
            await repository.AddProgressAsync(UserLessonProgress.Create(user.Id, lesson.Id, DateTime.UtcNow));
        }

        await repository.AddProgressAsync(UserLessonProgress.Create(other.Id, articles[19].Id, DateTime.UtcNow));
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();

        var request = new LessonCatalogRequest("ru", LessonCategory.Parse("sports-nutrition"), Difficulty: null, Search: null,
            LessonSortOption.Recommended, 0, 10, user.Id, UnreadOnly: false, SeparateNext: true);
        LessonSummaryPageReadModel first = await repository.GetCatalogPageAsync(request);
        Assert.Equal(21, first.TotalLessonCount);
        Assert.Equal(20, first.TotalCount);
        Assert.Equal(new LessonCategoryProgressReadModel("sports-nutrition", "Спортивное питание", "nutrition", "teal", 21, 19),
            Assert.Single(first.CategoryProgress));
        Assert.Equal(articles[19].Id.Value, first.NextLesson?.Id);
        Assert.All(first.Items, item => Assert.True(item.IsRead));
        LessonSummaryPageReadModel second = await repository.GetCatalogPageAsync(request with { Skip = 10 });
        Assert.Equal(first.NextLesson, second.NextLesson);
        Assert.Equal(10, second.Items.Count);
        Assert.DoesNotContain(second.Items, item => item.Id == first.NextLesson?.Id);
        Assert.Equal(articles[21].Id.Value, second.Items[^1].Id);

        LessonSummaryPageReadModel unread = await repository.GetCatalogPageAsync(request with { UnreadOnly = true });
        Assert.Equal(articles[21].Id.Value, Assert.Single(unread.Items).Id);
        LessonSummaryPageReadModel english = await repository.GetCatalogPageAsync(request with { Locale = "en" });
        Assert.Equal("Sports nutrition", Assert.Single(english.CategoryProgress).Label);
        Assert.Empty(english.Items);
        Assert.Equal(articles[22].Id.Value, english.NextLesson?.Id);
        Assert.Equal("Спортивное питание", (await repository.GetDetailReadModelByIdAsync(articles[19].Id))?.CategoryLabel);
    }

    [RequiresDockerFact]
    public async Task NutritionLessonRepository_DraftsAreHiddenAndCompletionHistorySurvivesUnpublishing() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("lesson-publication@example.com", "hash");
        var lesson = NutritionLesson.Create("Draft", "Content", summary: null, "en", LessonCategory.NutritionBasics,
            LessonDifficulty.Beginner, estimatedReadMinutes: 1);
        lesson.SetPublication(isPublished: false);
        context.Users.Add(user);
        var repository = new NutritionLessonRepository(context.NutritionLessons, context.UserLessonProgress,
            context.LessonCategoryDefinitions, context.Database);
        await repository.AddAsync(lesson);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Assert.Empty(await repository.GetByLocaleAsync("en"));
        Assert.Null(await repository.GetDetailReadModelByIdAsync(lesson.Id));
        Assert.False(Assert.Single(await repository.GetAdminReadModelsAsync(page: 1, limit: 100)).IsPublished);
        NutritionLesson? tracked = await repository.GetByIdTrackingAsync(lesson.Id);
        Assert.NotNull(tracked);
        tracked.SetPublication(isPublished: true);
        await repository.AddProgressAsync(UserLessonProgress.Create(user.Id, lesson.Id, DateTime.UtcNow));
        await context.SaveChangesAsync();
        Assert.Single(await repository.GetByLocaleAsync("en"));
        Assert.Equal(1, Assert.Single(await repository.GetAdminReadModelsAsync(page: 1, limit: 100)).CompletedCount);
        tracked.SetPublication(isPublished: false);
        await context.SaveChangesAsync();
        Assert.Null(await repository.GetByIdAsync(lesson.Id));
        Assert.Equal(1, Assert.Single(await repository.GetAdminReadModelsAsync(page: 1, limit: 100)).CompletedCount);
        Assert.Equal(0, await repository.CountReadLessonsByLocaleAsync(user.Id, "en"));
    }

    [RequiresDockerFact]
    public async Task NutritionLessonRepository_CoversFilteredTrackingProgressAndDeletePaths() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"lesson-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var repository = new NutritionLessonRepository(context.NutritionLessons, context.UserLessonProgress,
            context.LessonCategoryDefinitions, context.Database);
        var basics = NutritionLesson.Create(
            "Basics",
            "Content",
            "Summary",
            "EN",
            LessonCategory.NutritionBasics,
            LessonDifficulty.Beginner,
            estimatedReadMinutes: 1,
            sortOrder: 0);
        var hydration = NutritionLesson.Create(
            "Hydration",
            "Drink water",
            summary: null,
            "en",
            LessonCategory.Hydration,
            LessonDifficulty.Intermediate,
            estimatedReadMinutes: 3,
            sortOrder: 2);

        await repository.AddRangeAsync([hydration]);
        await repository.AddAsync(basics);
        await context.SaveChangesAsync();

        IReadOnlyList<NutritionLesson> nutritionLessons =
            await repository.GetByLocaleAsync("en", LessonCategory.NutritionBasics);
        IReadOnlyList<NutritionLesson> allLocaleLessons = await repository.GetByLocaleAsync("en");
        IReadOnlyList<LessonSummaryReadModel> summaryLessons =
            await repository.GetSummaryReadModelsByLocaleAsync("en", LessonCategory.NutritionBasics);
        IReadOnlyList<LessonSummaryReadModel> allSummaryLessons =
            await repository.GetSummaryReadModelsByLocaleAsync("en");
        IReadOnlyList<NutritionLesson> allLessons = await repository.GetAllAsync();
        IReadOnlyList<LessonAdminReadModel> adminLessons = await repository.GetAdminReadModelsAsync(page: 1, limit: 100);
        NutritionLesson? saved = await repository.GetByIdAsync(basics.Id);
        LessonDetailReadModel? detail = await repository.GetDetailReadModelByIdAsync(basics.Id);
        NutritionLesson? tracked = await repository.GetByIdTrackingAsync(basics.Id);
        Assert.NotNull(tracked);
        tracked.Update("Basics updated", "Updated content", "Updated", "en", LessonCategory.NutritionBasics, LessonDifficulty.Advanced, 5, 3);
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        UserLessonProgress progress = await repository.AddProgressAsync(
            UserLessonProgress.Create(user.Id, basics.Id, DateTime.UtcNow));
        await context.SaveChangesAsync();
        IReadOnlyList<UserLessonProgress> allProgress = await repository.GetUserProgressAsync(user.Id);
        IReadOnlyList<Guid> readLessonIds = await repository.GetReadLessonIdsAsync(user.Id);
        UserLessonProgress? lessonProgress = await repository.GetUserProgressForLessonAsync(user.Id, basics.Id);
        bool isBasicsRead = await repository.IsLessonReadAsync(user.Id, basics.Id);
        bool isHydrationRead = await repository.IsLessonReadAsync(user.Id, hydration.Id);
        LessonSummaryPageReadModel page = await repository.GetSummaryPageByLocaleAsync(
            "en",
            LessonCategory.NutritionBasics,
            LessonDifficulty.Advanced,
            "UPDATED",
            LessonSortOption.Shortest,
            skip: 0,
            take: 20);
        int readLessonCount = await repository.CountReadLessonsByLocaleAsync(user.Id, "en");

        await repository.DeleteAsync(hydration);
        await context.SaveChangesAsync();

        Assert.Single(nutritionLessons);
        Assert.Equal(2, allLocaleLessons.Count);
        LessonSummaryReadModel summary = Assert.Single(summaryLessons);
        Assert.Equal(2, allSummaryLessons.Count);
        Assert.Equal(2, allLessons.Count);
        Assert.Contains(adminLessons, lesson => string.Equals(lesson.Title, "Basics", StringComparison.Ordinal));
        Assert.NotNull(saved);
        Assert.NotNull(detail);
        Assert.Equal("Basics updated", tracked.Title);
        Assert.Equal(progress.Id, Assert.Single(allProgress).Id);
        Assert.Equal(basics.Id.Value, Assert.Single(readLessonIds));
        Assert.Equal(progress.Id, lessonProgress?.Id);
        Assert.True(isBasicsRead);
        Assert.False(isHydrationRead);
        Assert.Equal(1, page.TotalCount);
        Assert.Equal(2, page.TotalLessonCount);
        Assert.Equal([LessonCategory.NutritionBasics.ToString(), LessonCategory.Hydration.ToString()], page.AvailableCategories);
        Assert.Equal("Basics updated", Assert.Single(page.Items).Title);
        Assert.Equal(1, readLessonCount);
        Assert.Multiple(
            () => Assert.Equal(basics.Id.Value, summary.Id),
            () => Assert.Equal("Basics", summary.Title),
            () => Assert.Equal("Summary", summary.Summary),
            () => Assert.Equal(LessonCategory.NutritionBasics.ToString(), summary.Category),
            () => Assert.Equal(LessonDifficulty.Beginner.ToString(), summary.Difficulty),
            () => Assert.Equal(1, summary.EstimatedReadMinutes),
            () => Assert.Equal(0, summary.SortOrder),
            () => Assert.Equal("Basics", detail.Title),
            () => Assert.Equal("Content", detail.Content),
            () => Assert.Equal("Summary", detail.Summary));
        Assert.Null(await repository.GetByIdAsync(hydration.Id));
    }

    [RequiresDockerFact]
    public async Task OutboxMessageClaimer_WithRelationalDatabase_ClaimsDueMessagesAndSkipsLockedRows() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        await using FoodDiaryDbContext context = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await context.Database.MigrateAsync();
        var firstDue = EmailOutboxMessage.Create(
            new EmailMessage("sender@example.com", "Sender", ["first@example.com"], "First", "<p>First</p>", "First"),
            FixedNow.AddMinutes(-2));
        var secondDue = EmailOutboxMessage.Create(
            new EmailMessage("sender@example.com", "Sender", ["second@example.com"], "Second", "<p>Second</p>", "Second"),
            FixedNow.AddMinutes(-1));
        var future = EmailOutboxMessage.Create(
            new EmailMessage("sender@example.com", "Sender", ["future@example.com"], "Future", "<p>Future</p>", "Future"),
            FixedNow.AddMinutes(1));
        context.EmailOutbox.AddRange(secondDue, future, firstDue);
        await context.SaveChangesAsync();

        OutboxClaimBatch<EmailOutboxMessage> firstClaim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 1,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: context.EmailOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);
        OutboxClaimBatch<EmailOutboxMessage> secondClaim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 10,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: context.EmailOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);
        OutboxClaimBatch<EmailOutboxMessage> emptyClaim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 10,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: context.EmailOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);
        var user = User.Create($"outbox-{Guid.NewGuid():N}@example.com", "hash");
        var notification = Notification.Create(user.Id, "info", "{}");
        context.Users.Add(user);
        context.Notifications.Add(notification);
        context.ImageObjectDeletionOutbox.Add(ImageObjectDeletionOutboxMessage.Create("users/test/outbox.webp", FixedNow.AddMinutes(-1)));
        context.NotificationWebPushOutbox.Add(NotificationWebPushOutboxMessage.Create(notification.Id, FixedNow.AddMinutes(-1)));
        await context.SaveChangesAsync();
        OutboxClaimBatch<ImageObjectDeletionOutboxMessage> imageClaim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.ImageObjectDeletionOutbox,
            "\"ImageObjectDeletionOutbox\"",
            batchSize: 10,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: context.ImageObjectDeletionOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);
        OutboxClaimBatch<NotificationWebPushOutboxMessage> notificationClaim = await OutboxMessageClaimer.ClaimDueAsync(
            context,
            context.NotificationWebPushOutbox,
            "\"NotificationWebPushOutbox\"",
            batchSize: 10,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: context.NotificationWebPushOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);

        EmailOutboxMessage firstClaimed = Assert.Single(firstClaim.Messages);
        EmailOutboxMessage secondClaimed = Assert.Single(secondClaim.Messages);
        Assert.Multiple(
            () => Assert.Equal("First", firstClaimed.Subject),
            () => Assert.Equal("Second", secondClaimed.Subject),
            () => Assert.NotNull(firstClaimed.LockedBy),
            () => Assert.NotNull(secondClaimed.LockedBy),
            () => Assert.Empty(emptyClaim.Messages),
            () => Assert.Single(imageClaim.Messages),
            () => Assert.Single(notificationClaim.Messages),
            () => Assert.True(firstClaimed.LockedUntilUtc > FixedNow),
            () => Assert.True(secondClaimed.LockedUntilUtc > FixedNow));

        await Assert.ThrowsAsync<ArgumentOutOfRangeException>(() =>
            OutboxMessageClaimer.ClaimDueAsync(
                context,
                context.EmailOutbox,
                "\"UnsupportedOutbox\"",
                batchSize: 1,
                FixedNow,
                TimeSpan.FromMinutes(5),
                cancellationToken: CancellationToken.None));
    }

    [RequiresDockerFact]
    public async Task OutboxMessageClaimer_WithConcurrentWorkers_ClaimsMessageExactlyOnce() {
        string connectionString = await databaseFixture.CreateIsolatedDatabaseAsync();
        await using (FoodDiaryDbContext setupContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true)) {
            await setupContext.Database.MigrateAsync();
            setupContext.EmailOutbox.Add(EmailOutboxMessage.Create(
                new EmailMessage("sender@example.com", "Sender", ["recipient@example.com"], "Concurrent", "<p>Body</p>", "Body"),
                FixedNow.AddMinutes(-1)));
            await setupContext.SaveChangesAsync();
        }

        await using FoodDiaryDbContext firstContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);
        await using FoodDiaryDbContext secondContext = databaseFixture.CreateDbContext(connectionString, enableRetries: true);

        Task<OutboxClaimBatch<EmailOutboxMessage>> firstWorker = OutboxMessageClaimer.ClaimDueAsync(
            firstContext,
            firstContext.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 1,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: firstContext.EmailOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);
        Task<OutboxClaimBatch<EmailOutboxMessage>> secondWorker = OutboxMessageClaimer.ClaimDueAsync(
            secondContext,
            secondContext.EmailOutbox,
            "\"EmailOutbox\"",
            batchSize: 1,
            FixedNow,
            TimeSpan.FromMinutes(5),
            claimedQuery: secondContext.EmailOutbox.AsNoTracking(),
            cancellationToken: CancellationToken.None);

        OutboxClaimBatch<EmailOutboxMessage>[] claims = await Task.WhenAll(firstWorker, secondWorker);

        Assert.Equal(1, claims.Sum(static claim => claim.Messages.Count));
        Assert.Single(claims.SelectMany(static claim => claim.Messages).Select(static message => message.Id).Distinct());
    }

    [RequiresDockerFact]
    public async Task ContentReportRepository_CoversStatusFiltersAndTrackingUpdatePaths() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"report-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        var recipe = Recipe.Create(user.Id, "Reported recipe", servings: 1, visibility: Visibility.Public);
        var otherUser = User.Create($"report-private-{Guid.NewGuid():N}@example.com", "hash");
        var privateRecipe = Recipe.Create(otherUser.Id, "Private recipe", servings: 1, visibility: Visibility.Private);
        context.Users.Add(otherUser);
        context.Recipes.AddRange(recipe, privateRecipe);
        await context.SaveChangesAsync();
        var comment = RecipeComment.Create(user.Id, recipe.Id, "Reported comment");
        var privateComment = RecipeComment.Create(otherUser.Id, privateRecipe.Id, "Private comment");
        context.RecipeComments.AddRange(comment, privateComment);
        await context.SaveChangesAsync();

        var repository = new ContentReportRepository(context.ContentReports);
        var readService = new ContentReportReadService(context);
        Guid targetId = recipe.Id.Value;
        ContentReport report = await repository.AddAsync(ContentReport.Create(user.Id, ReportTargetType.Recipe, targetId, "Spam"));
        ContentReport otherReport = await repository.AddAsync(ContentReport.Create(user.Id, ReportTargetType.Comment, comment.Id.Value, "Abuse"));
        await context.SaveChangesAsync();

        ContentReport? tracked = await repository.GetByIdAsync(report.Id, asTracking: true);
        Assert.NotNull(tracked);
        tracked.MarkDismissed(UserId.New(), "Not actionable");
        await repository.UpdateAsync(tracked);
        await context.SaveChangesAsync();

        bool hasReported = await repository.HasUserReportedAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Recipe, targetId));
        (IReadOnlyList<ContentReportAdminReadModel> pendingReadModels, int pendingReadModelTotal) =
            await readService.GetPagedAdminReadModelsAsync(ReportStatus.Pending, page: 1, limit: 10);
        (IReadOnlyList<ContentReportAdminReadModel> allItems, int allTotal) =
            await readService.GetPagedAdminReadModelsAsync(status: null, page: 1, limit: 1);
        int dismissedCount = await readService.CountByStatusAsync(ReportStatus.Dismissed);
        bool recipeExists = await readService.IsReportableAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Recipe, recipe.Id.Value));
        bool commentExists = await readService.IsReportableAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Comment, comment.Id.Value));
        bool missingTargetExists = await readService.IsReportableAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Recipe, Guid.NewGuid()));
        bool privateTargetExists = await readService.IsReportableAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Recipe, privateRecipe.Id.Value));

        Assert.True(hasReported);
        Assert.Equal(otherReport.Id.Value, Assert.Single(pendingReadModels).Id);
        Assert.Equal(1, pendingReadModelTotal);
        Assert.Equal("Reported comment", Assert.Single(pendingReadModels).TargetExcerpt);
        (IReadOnlyList<ContentReportAdminReadModel> filteredReports, int filteredTotal) = await readService.GetPagedAdminReadModelsAsync(
            status: null, page: 1, limit: 1, CancellationToken.None,
            new ContentReportAdminFilter(report.CreatedOnUtc, report.CreatedOnUtc.AddDays(1), "Recipe", user.Id.Value, targetId));
        Assert.Equal(1, filteredTotal);
        ContentReportAdminReadModel filteredReport = Assert.Single(filteredReports);
        Assert.Equal("Reported recipe", filteredReport.TargetTitle);
        Assert.Equal(tracked.ReviewedByUserId?.Value, filteredReport.ReviewedByUserId);
        (IReadOnlyList<ContentReportAdminReadModel> outsidePeriod, int outsideTotal) = await readService.GetPagedAdminReadModelsAsync(
            status: null, page: 1, limit: 1, CancellationToken.None,
            new ContentReportAdminFilter(ToUtc: report.CreatedOnUtc, TargetId: targetId));
        Assert.Empty(outsidePeriod);
        Assert.Equal(0, outsideTotal);
        Assert.Single(allItems);
        Assert.Equal(2, allTotal);
        Assert.Equal(1, dismissedCount);
        Assert.True(recipeExists);
        Assert.True(commentExists);
        Assert.False(missingTargetExists);
        Assert.False(privateTargetExists);
        Assert.True(await readService.IsReportableAsync(otherUser.Id, ReportTarget.FromFields(ReportTargetType.Recipe, recipe.Id.Value)));
        Assert.False(await readService.IsReportableAsync(user.Id, ReportTarget.FromFields(ReportTargetType.Comment, privateComment.Id.Value)));
        Assert.True(await readService.IsReportableAsync(otherUser.Id, ReportTarget.FromFields(ReportTargetType.Comment, privateComment.Id.Value)));

        await repository.AddAsync(ContentReport.Create(user.Id, ReportTargetType.Recipe, targetId, "Duplicate"));
        await Assert.ThrowsAsync<DbUpdateException>(() => context.SaveChangesAsync());
    }

    [RequiresDockerFact]
    public async Task ShoppingListRepository_CoversIncludeTrackingUpdateAndDeletePaths() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"shopping-{Guid.NewGuid():N}@example.com", "hash");
        var otherUser = User.Create($"shopping-other-{Guid.NewGuid():N}@example.com", "hash");
        Product product = CreateProduct(user.Id, "Oats");
        context.Users.AddRange(user, otherUser);
        context.Products.Add(product);
        await context.SaveChangesAsync();

        var repository = new ShoppingListRepository(context.ShoppingLists);
        var list = ShoppingList.Create(user.Id, "Weekly");
        ShoppingListItem item = AddShoppingListItemWithSource(
            list,
            product.Id);
        await repository.AddAsync(list);
        await context.SaveChangesAsync();

        ShoppingList? byId = await repository.GetByIdAsync(list.Id, user.Id, includeItems: true);
        ShoppingList? currentNoTracking = await repository.GetCurrentAsync(user.Id);
        ShoppingList? current = await repository.GetCurrentAsync(user.Id, includeItems: true, asTracking: true);
        IReadOnlyList<ShoppingList> allLists = await repository.GetAllAsync(user.Id, includeItems: true);
        await AssertShoppingListReadModelsAsync(repository, list.Id, user.Id, otherUser.Id);
        Assert.NotNull(current);
        current.UpdateName("Weekly updated");
        current.FindItem(item.Id)?.UpdateDetails(
            "Rolled oats",
            product.Id,
            750,
            MeasurementUnit.G,
            "Breakfast",
            "A2",
            note: null,
            isChecked: true,
            checkedOnUtc: DateTime.UtcNow,
            sortOrder: 2);
        await repository.UpdateAsync(current);
        await context.SaveChangesAsync();

        await repository.DeleteAsync(current);
        await context.SaveChangesAsync();
        await repository.DeleteAsync(current);
        await context.SaveChangesAsync();

        Assert.Contains(byId!.Items, savedItem => savedItem.Id == item.Id);
        Assert.Equal(list.Id, currentNoTracking?.Id);
        Assert.Equal(2, byId.Items.Count);
        Assert.Single(allLists);
        Assert.Null(await repository.GetByIdAsync(list.Id, user.Id));
    }

    private static ShoppingListItem AddShoppingListItemWithSource(ShoppingList list, ProductId productId) {
        ShoppingListItem item = list.AddItem(
            "Oats",
            productId,
            500,
            MeasurementUnit.G,
            "Pantry",
            isChecked: false,
            sortOrder: 1,
            aisle: "A1",
            note: "Organic");
        item.AddMealPlanSource(
            MealPlanId.New(),
            MealPlanMealId.New(),
            RecipeId.New(),
            "Day 1 breakfast",
            dayNumber: 1,
            mealType: "Breakfast",
            amount: 500,
            unit: MeasurementUnit.G);
        list.AddItem(
            "Loose note",
            productId: null,
            amount: null,
            unit: null,
            category: null,
            isChecked: false,
            sortOrder: 2);
        return item;
    }

    private static async Task AssertShoppingListReadModelsAsync(
        ShoppingListRepository repository,
        ShoppingListId listId,
        UserId userId,
        UserId otherUserId) {
        ShoppingListReadModel? byIdReadModel = await repository.GetReadModelByIdAsync(listId, userId);
        ShoppingListReadModel? forbiddenReadModel = await repository.GetReadModelByIdAsync(listId, otherUserId);
        ShoppingListReadModel? currentReadModel = await repository.GetCurrentReadModelAsync(userId);
        IReadOnlyList<ShoppingListSummaryReadModel> summaries = await repository.GetAllSummaryReadModelsAsync(userId);

        Assert.NotNull(byIdReadModel);
        ShoppingListItemReadModel oats = Assert.Single(
            byIdReadModel.Items,
            item => string.Equals(item.Name, "Oats", StringComparison.Ordinal));
        Assert.Null(Assert.Single(
            byIdReadModel.Items,
            item => string.Equals(item.Name, "Loose note", StringComparison.Ordinal)).ProductId);
        Assert.Equal("Day 1 breakfast", Assert.Single(oats.Sources).Label);
        Assert.Null(forbiddenReadModel);
        Assert.Equal(listId.Value, currentReadModel?.Id);
        Assert.Equal(2, Assert.Single(summaries).ItemsCount);
    }

    [RequiresDockerFact]
    public async Task TrackingRepositories_CoverDateFiltersTotalsAndFastingQueries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"tracking-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();

        DateTime today = DateTime.UtcNow.Date;
        var hydrationRepository = new HydrationEntryRepository(context.HydrationEntries);
        HydrationEntry hydration = await hydrationRepository.AddAsync(HydrationEntry.Create(user.Id, today.AddHours(8), 250));
        await hydrationRepository.AddAsync(HydrationEntry.Create(user.Id, today.AddHours(10), 500));
        await context.SaveChangesAsync();
        hydration.Update(300, today.AddHours(9));
        await hydrationRepository.UpdateAsync(hydration);
        await context.SaveChangesAsync();
        Assert.NotNull(await hydrationRepository.GetByIdForUpdateAsync(hydration.Id));
        Assert.Equal(2, (await hydrationRepository.GetByDateAsync(user.Id, today)).Count);
        Assert.Equal(2, (await hydrationRepository.GetByDateReadModelsAsync(user.Id, today)).Count);
        Assert.Equal(800, await hydrationRepository.GetDailyTotalAsync(user.Id, today));
        Assert.Single(await hydrationRepository.GetDailyTotalsAsync(user.Id, today.AddDays(-1), today.AddDays(1)));

        (WeightEntry weight, WaistEntry waist) = await CoverBodyMetricRepositoriesAsync(context, user.Id, today);

        var exerciseRepository = new ExerciseEntryRepository(context.ExerciseEntries);
        ExerciseEntry exercise = await exerciseRepository.AddAsync(ExerciseEntry.Create(user.Id, today, ExerciseType.Cardio, 45, 300, "Run", "Easy"));
        await context.SaveChangesAsync();
        exercise.Update(caloriesBurned: 320, clearNotes: true);
        await exerciseRepository.UpdateAsync(exercise);
        await context.SaveChangesAsync();
        Assert.NotNull(await exerciseRepository.GetByIdAsync(exercise.Id, user.Id, asTracking: true));
        Assert.Single(await exerciseRepository.GetByDateRangeAsync(user.Id, today.AddDays(-1), today.AddDays(1)));
        ExerciseEntryReadModel exerciseReadModel = Assert.Single(await exerciseRepository.GetByDateRangeReadModelsAsync(user.Id, today.AddDays(-1), today.AddDays(1)));
        Assert.Equal(exercise.Id.Value, exerciseReadModel.Id);
        Assert.Equal("Cardio", exerciseReadModel.ExerciseType);
        Assert.Equal(320, exerciseReadModel.CaloriesBurned);
        Assert.Equal(320, await exerciseRepository.GetTotalCaloriesBurnedAsync(user.Id, today));
        Assert.Null(await exerciseRepository.GetByIdAsync(exercise.Id, UserId.New(), asTracking: true));
        Assert.Empty(await exerciseRepository.GetByDateRangeReadModelsAsync(UserId.New(), today, today));
        Assert.Equal(0, await exerciseRepository.GetTotalCaloriesBurnedAsync(user.Id, today.AddDays(1)));

        await hydrationRepository.DeleteAsync(hydration);
        await new WeightEntryRepository(context.WeightEntries).DeleteAsync(weight);
        await new WaistEntryRepository(context.WaistEntries).DeleteAsync(waist);
        await exerciseRepository.DeleteAsync(exercise);
        await context.SaveChangesAsync();
    }

    private static async Task<(WeightEntry WeightKg, WaistEntry WaistCm)> CoverBodyMetricRepositoriesAsync(
        FoodDiaryDbContext context,
        UserId userId,
        DateTime today) {
        var weightRepository = new WeightEntryRepository(context.WeightEntries);
        WeightEntry weight = await weightRepository.AddAsync(WeightEntry.Create(userId, today, 80));
        await context.SaveChangesAsync();
        weight.Update(79.5, today.AddDays(-1));
        await weightRepository.UpdateAsync(weight);
        await context.SaveChangesAsync();
        Assert.NotNull(await weightRepository.GetByIdAsync(weight.Id, userId));
        Assert.NotNull(await weightRepository.GetByIdAsync(weight.Id, userId, asTracking: true));
        Assert.NotNull(await weightRepository.GetByDateAsync(userId, today.AddDays(-1)));
        Assert.NotEmpty(await weightRepository.GetEntryReadModelsAsync(userId, dateFrom: null, dateTo: null, limit: null, descending: false));
        Assert.Single(await weightRepository.GetEntryReadModelsAsync(userId, today.AddDays(-2), today, limit: 1, descending: true));
        Assert.Single(await weightRepository.GetByPeriodReadModelsAsync(userId, today.AddDays(-2), today));

        var waistRepository = new WaistEntryRepository(context.WaistEntries);
        WaistEntry waist = await waistRepository.AddAsync(WaistEntry.Create(userId, today, 90));
        await context.SaveChangesAsync();
        waist.Update(89.5, today.AddDays(-1));
        await waistRepository.UpdateAsync(waist);
        await context.SaveChangesAsync();
        Assert.NotNull(await waistRepository.GetByIdAsync(waist.Id, userId));
        Assert.NotNull(await waistRepository.GetByIdAsync(waist.Id, userId, asTracking: true));
        Assert.NotNull(await waistRepository.GetByDateAsync(userId, today.AddDays(-1)));
        Assert.NotEmpty(await waistRepository.GetEntryReadModelsAsync(userId, dateFrom: null, dateTo: null, limit: null, descending: true));
        Assert.Single(await waistRepository.GetEntryReadModelsAsync(userId, today.AddDays(-2), today, limit: 1, descending: false));
        Assert.Single(await waistRepository.GetByPeriodReadModelsAsync(userId, today.AddDays(-2), today));

        return (weight, waist);
    }

    [RequiresDockerFact]
    public async Task FastingRepositories_CoverPlanOccurrenceSessionCheckInAndTelemetryQueries() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create($"fasting-{Guid.NewGuid():N}@example.com", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking,
            granted: true, PrivacyNoticeVersions.Current, DateTime.UtcNow);
        context.Users.Add(user);
        await context.SaveChangesAsync();

        DateTime now = DateTime.UtcNow;
        FastingPlanRepository planRepository = new(context.FastingPlans);
        var plan = FastingPlan.CreateIntermittent(user.Id, FastingProtocol.Fast16Eat8, 16, 8, now.AddDays(-3), "Plan");
        await planRepository.AddAsync(plan);
        await context.SaveChangesAsync();
        plan.Pause();
        await planRepository.UpdateAsync(plan);
        await context.SaveChangesAsync();
        plan.Resume();
        await planRepository.UpdateAsync(plan);
        await context.SaveChangesAsync();
        Assert.NotNull(await planRepository.GetActiveAsync(user.Id, asTracking: true));
        Assert.NotNull(await planRepository.GetByIdAsync(plan.Id, asTracking: true));
        Assert.Single(await planRepository.GetByUserAsync(user.Id, FastingPlanType.Intermittent, FastingPlanStatus.Active));

        await CoverFastingOccurrenceAndCheckInsAsync(context, user.Id, plan.Id, now);
        FastingSession currentSession = await CoverFastingSessionsAsync(context, user.Id, FixedNow);
        await CoverFastingTelemetryAsync(context, currentSession.Id, FixedNow);
    }

    [RequiresDockerFact]
    public async Task DailyAdviceRepository_CoversLocaleNormalizationPaths() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        context.DailyAdvices.Add(DailyAdvice.Create("Drink water", "en", tag: "hydration"));
        context.DailyAdvices.Add(DailyAdvice.Create("Ru advice", "ru", tag: "hydration"));
        await context.SaveChangesAsync();

        var repository = new DailyAdviceRepository(context.DailyAdvices);

        Assert.Contains(await repository.GetByLocaleReadModelsAsync(" "), advice => string.Equals(advice.Value, "Drink water", StringComparison.Ordinal));
        Assert.Contains(await repository.GetByLocaleReadModelsAsync("RU-ru"), advice => string.Equals(advice.Value, "Ru advice", StringComparison.Ordinal));
    }

    [RequiresDockerFact]
    public async Task RecipeRepository_CoversSearchIncludesUsageNutritionExploreAndDeleteBranches() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create($"recipe-owner-{Guid.NewGuid():N}@example.com", "hash");
        var other = User.Create($"recipe-other-{Guid.NewGuid():N}@example.com", "hash");
        Product product = CreateProduct(owner.Id, "Flour");
        context.Users.AddRange(owner, other);
        context.Products.Add(product);
        await context.SaveChangesAsync();

        await using var owned = new RecipesDbContext(new DbContextOptionsBuilder<RecipesDbContext>()
            .UseNpgsql(context.Database.GetDbConnection()).Options);
        var repository = new RecipeRepository(owned, new ProductSnapshotReadService(context.Products), new RecipeUsageQuery(context));
        var publicRecipe = Recipe.Create(owner.Id, "100% Pancake", servings: 2, description: "Breakfast_Recipe", category: "breakfast", prepTime: 15);
        publicRecipe.AddStep(stepNumber: 1, instruction: "Mix ingredients")
            .AddProductIngredient(product.Id, ProductUnitQuantity.FromUnits(150));
        publicRecipe.ApplyComputedNutrition(200, 8, 4, 30, 3, 0);
        var privateRecipe = Recipe.Create(owner.Id, "Private soup", servings: 1, visibility: Visibility.Private);
        var otherPublic = Recipe.Create(other.Id, "Public salad", servings: 1, category: "salads", prepTime: 5);
        await repository.AddAsync(publicRecipe);
        await repository.AddAsync(privateRecipe);
        await repository.AddAsync(otherPublic);
        await owned.SaveChangesAsync();

        var meal = Meal.Create(owner.Id, DateTime.UtcNow, MealType.Lunch);
        meal.AddRecipe(publicRecipe.Id, servings: RecipeServingQuantity.FromServings(1));
        context.Meals.Add(meal);
        await context.SaveChangesAsync();

        await AssertRecipeRepositoryQueriesAsync(context, owned, repository, owner.Id, publicRecipe, privateRecipe, otherPublic);
    }

    [RequiresDockerFact]
    public async Task UserRepositories_CoverStatusFiltersDashboardLoginCleanupAndRefreshSessions() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var active = User.Create($"active-{Guid.NewGuid():N}@example.com", "hash");
        active.LinkTelegram(123456);
        active.LinkGoogleIdentity("https://accounts.google.com", "active-google-subject");
        var inactive = User.Create($"inactive-{Guid.NewGuid():N}@example.com", "hash");
        inactive.Deactivate(DateTime.UtcNow);
        var deleted = User.Create($"deleted-{Guid.NewGuid():N}@example.com", "hash");
        deleted.MarkDeleted(DateTime.UtcNow);
        Role premiumRole = await context.Roles.FirstOrDefaultAsync(role => role.Name == RoleNames.Premium) ?? Role.Create(RoleNames.Premium);
        context.Users.AddRange(active, inactive, deleted);
        if (context.Entry(premiumRole).State == EntityState.Detached) {
            context.Roles.Add(premiumRole);
        }
        await context.SaveChangesAsync();

        var repository = new UserRepository(context.Users, context.UserRoleAuditEvents);
        var administrationReader = new UserAdministrationReadRepository(context.Users, context.UserRoles);
        var roleCatalogService = new UserRoleCatalogService(context.Roles);
        var added = User.Create($"added-{Guid.NewGuid():N}@example.com", "hash");
        await repository.AddAsync(added);
        await context.SaveChangesAsync();
        added.UpdateAdminPreferences(new UserAdminPreferenceUpdate(Language: "ru"));
        await repository.UpdateAsync(added);
        await context.SaveChangesAsync();

        await AssertUserLookupRepositoryAsync(repository, active, deleted);
        Assert.Empty((await administrationReader.GetPagedAsync("missing", page: 1, limit: 10, UserAccountStatusFilter.Active)).Items);
        Assert.Empty((await administrationReader.GetPagedAsync("%", page: 0, limit: 0, includeDeleted: false)).Items);
        Assert.Single((await administrationReader.GetPagedAsync("inactive", page: 1, limit: 10, UserAccountStatusFilter.Inactive)).Items);
        Assert.Single((await administrationReader.GetPagedAsync("deleted", page: 1, limit: 10, includeDeleted: true)).Items);
        Assert.Single((await administrationReader.GetPagedAsync("deleted", page: 1, limit: 10, UserAccountStatusFilter.Deleted)).Items);
        Assert.Equal(4, (await administrationReader.GetPagedAsync(search: null, page: 1, limit: 10, UserAccountStatusFilter.All)).TotalItems);
        Assert.Equal(4, (await administrationReader.GetAdminDashboardSummaryAsync(recentLimit: 2)).TotalUsers);
        await AssertUserAdminReadModelsAsync(administrationReader, active);
        Assert.Contains(await roleCatalogService.GetRolesByNamesAsync([RoleNames.Premium]), role => string.Equals(role.Name, RoleNames.Premium, StringComparison.Ordinal));

        var auditEvent = UserRoleAuditEvent.Create(active.Id, premiumRole, UserRoleAuditAction.Added, actorUserId: null, "tests", DateTime.UtcNow);
        active.UpdateAdminPreferences(new UserAdminPreferenceUpdate(Language: "ru"));
        await repository.UpdateAsync(active, [auditEvent]);
        await context.SaveChangesAsync();

        await CoverUserLoginEventRepositoryAsync(context, active.Id);
        await CoverRefreshTokenSessionRepositoryAsync(context, active.Id);
    }

    private static async Task AssertUserLookupRepositoryAsync(UserRepository repository, User active, User deleted) {
        Assert.NotNull(active.Email);
        Assert.NotNull(deleted.Email);
        Assert.NotNull(await repository.GetByEmailAsync(active.Email));
        Assert.NotNull(await repository.GetByEmailIncludingDeletedAsync(deleted.Email));
        Assert.NotNull(await repository.GetByGoogleIdentityIncludingDeletedAsync("https://accounts.google.com", "active-google-subject"));
        Assert.NotNull(await repository.GetByIdAsync(active.Id));
        Assert.NotNull(await repository.GetByIdIncludingDeletedAsync(deleted.Id));
        Assert.NotNull(await repository.GetByTelegramUserIdAsync(123456));
        Assert.NotNull(await repository.GetByTelegramUserIdIncludingDeletedAsync(123456));
    }

    private static async Task AssertUserAdminReadModelsAsync(UserAdministrationReadRepository repository, User active) {
        Assert.Equal(active.Email, (await repository.GetByIdIncludingDeletedReadModelAsync(active.Id))?.Email);
        Assert.Single((await repository.GetPagedReadModelsAsync("inactive", page: 1, limit: 10, UserAccountStatusFilter.Inactive)).Items);
        Assert.Equal(4, (await repository.GetAdminDashboardSummaryReadModelsAsync(recentLimit: 2)).TotalUsers);
    }

    private static async Task<UserId> AddUserAsync(FoodDiaryDbContext context) {
        var user = User.Create($"repository-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return user.Id;
    }

    private static ProductsDbContext CreateProductsContext(FoodDiaryDbContext context) {
        DbContextOptionsBuilder<ProductsDbContext> options = new DbContextOptionsBuilder<ProductsDbContext>()
            .UseNpgsql(context.Database.GetDbConnection());
        return new ProductsDbContext(options.Options);
    }

    private static async Task AssertRecipeRepositoryQueriesAsync(
        FoodDiaryDbContext context,
        RecipesDbContext owned,
        RecipeRepository repository,
        UserId ownerId,
        Recipe publicRecipe,
        Recipe privateRecipe,
        Recipe otherPublic) {
        var recipeOverviewReadService = new RecipeOverviewReadService(context);
        (IReadOnlyList<RecipeOverviewReadItem> searchedItems, int searchedTotal) =
            await recipeOverviewReadService.GetPagedAsync(ownerId, includePublic: false, page: 0, limit: 0, filters: new RecipeQueryFilters("100% Pancake"));
        owned.ChangeTracker.Clear();
        Recipe? withoutSteps = await repository.GetByIdAsync(privateRecipe.Id, ownerId, includeSteps: true);
        Assert.NotNull(withoutSteps);
        Assert.Empty(withoutSteps.Steps);

        Recipe? withSteps = await repository.GetByIdAsync(publicRecipe.Id, ownerId, includeSteps: true, asTracking: true);
        Assert.NotNull(withSteps);
        Assert.NotSame(publicRecipe, withSteps);
        RecipeStep step = Assert.Single(withSteps.Steps);
        RecipeIngredient ingredient = Assert.Single(step.Ingredients);
        Assert.NotNull(ingredient.ProductSnapshot);
        Assert.Multiple(
            () => Assert.Equal(ownerId, withSteps.UserId),
            () => Assert.Equal("100% Pancake", withSteps.Name),
            () => Assert.Equal(2, withSteps.Servings),
            () => Assert.Equal(200, withSteps.TotalCalories),
            () => Assert.Same(withSteps, step.Recipe),
            () => Assert.Equal("Mix ingredients", step.Instruction),
            () => Assert.Same(step, ingredient.RecipeStep),
            () => Assert.Equal(step.Id, ingredient.RecipeStepId),
            () => Assert.Equal(150, ingredient.Amount),
            () => Assert.Equal(ingredient.ProductId, ingredient.ProductSnapshot.Id),
            () => Assert.Equal("Flour", ingredient.ProductSnapshot.Name));
        withSteps.ApplyComputedNutrition(220, 9, 5, 31, 4, 0);
        await repository.UpdateNutritionAsync(withSteps);
        await owned.SaveChangesAsync();
        owned.Entry(withSteps).State = EntityState.Detached;
        await repository.UpdateNutritionAsync(withSteps);
        await owned.SaveChangesAsync();
        var missingRecipe = Recipe.Create(ownerId, "Missing nutrition", servings: 1);
        await Assert.ThrowsAsync<DbUpdateConcurrencyException>(
            () => repository.UpdateNutritionAsync(missingRecipe));

        IReadOnlyDictionary<RecipeId, Recipe> emptyByIds = await repository.GetByIdsAsync([], ownerId);
        IReadOnlyDictionary<RecipeId, Recipe> byIds = await repository.GetByIdsAsync([publicRecipe.Id, otherPublic.Id, otherPublic.Id], ownerId);
        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> emptyUsage = await recipeOverviewReadService.GetByIdsWithUsageAsync([], ownerId);
        IReadOnlyDictionary<RecipeId, RecipeOverviewReadItem> usage = await recipeOverviewReadService.GetByIdsWithUsageAsync([publicRecipe.Id], ownerId);
        (IReadOnlyList<RecipeOverviewReadItem> exploreItems, int exploreTotal) =
            await recipeOverviewReadService.GetExplorePagedAsync(ownerId, page: 1, limit: 10, search: "Public", category: "salads", maxPrepTime: 10, sortBy: "popular");

        await repository.DeleteAsync(privateRecipe);
        await owned.SaveChangesAsync();
        await repository.DeleteAsync(privateRecipe);

        Assert.Single(searchedItems);
        Assert.Equal(1, searchedTotal);
        Assert.Empty(emptyByIds);
        Assert.Equal(2, byIds.Count);
        Assert.Equal(220, byIds[publicRecipe.Id].TotalCalories);
        Assert.Empty(emptyUsage);
        Assert.Equal(1, usage[publicRecipe.Id].UsageCount);
        Assert.Single(exploreItems);
        Assert.Equal(1, exploreTotal);
        Assert.Null(await repository.GetByIdAsync(privateRecipe.Id, ownerId, includePublic: false));
    }

    private static async Task CoverUserLoginEventRepositoryAsync(FoodDiaryDbContext context, UserId userId) {
        var repository = new UserLoginEventRepository(context.UserLoginEvents, new UserLoginEventQuery(context));
        DateTime now = DateTime.UtcNow;
        await repository.AddAsync(UserLoginEvent.Create(
            userId,
            "password",
            "127.0.0.1",
            "agent",
            "Chrome",
            "1",
            "Windows",
            "Desktop",
            now.AddDays(-2)));
        await repository.AddAsync(UserLoginEvent.Create(
            userId,
            "telegram",
            ipAddress: null,
            userAgent: null,
            browserName: null,
            browserVersion: null,
            operatingSystem: null,
            deviceType: null,
            now));
        await context.SaveChangesAsync();

        (IReadOnlyList<UserLoginEventReadModel> items, int total) =
            await repository.GetPagedAsync(page: 0, limit: 500, userId.Value, search: "Chrome");
        IReadOnlyList<UserLoginDeviceSummaryModel> summary =
            await repository.GetDeviceSummaryAsync(now.AddDays(-3), now.AddDays(1));
        int deletedNone = await repository.DeleteOlderThanAsync(now.AddDays(-10), batchSize: 0);
        int deleted = await repository.DeleteOlderThanAsync(now.AddDays(-1), batchSize: 0);

        Assert.Single(items);
        Assert.Equal(1, total);
        Assert.NotEmpty(summary);
        Assert.Equal(0, deletedNone);
        Assert.Equal(1, deleted);
    }

    private static async Task CoverRefreshTokenSessionRepositoryAsync(FoodDiaryDbContext context, UserId userId) {
        var repository = new RefreshTokenSessionRepository(context.UserRefreshTokenSessions, context.Database, TimeProvider.System, Options.Create(new JwtOptions { RefreshTokenExpirationDays = 30, RememberMeRefreshTokenExpirationDays = 90 }));
        DateTime now = DateTime.UtcNow;
        var session = UserRefreshTokenSession.Create(
            RefreshTokenSessionId.New(),
            userId,
            "refresh-hash",
            rememberMe: true,
            authProvider: "password",
            ipAddress: "127.0.0.1",
            userAgent: "agent",
            now);
        var otherSession = UserRefreshTokenSession.Create(
            RefreshTokenSessionId.New(),
            userId,
            "other-refresh-hash",
            rememberMe: false,
            authProvider: "google",
            ipAddress: null,
            userAgent: "Mozilla/5.0 Chrome/120.0 Windows",
            now);
        await repository.AddAsync(session);
        await repository.AddAsync(otherSession);
        await context.SaveChangesAsync();
        bool firstRotation = await repository.TryRotateAsync(
            session.Id,
            userId,
            "refresh-hash",
            "refresh-hash-2",
            rememberMe: false,
            now.AddMinutes(1));
        bool replayRotation = await repository.TryRotateAsync(
            session.Id,
            userId,
            "refresh-hash",
            "attacker-hash",
            rememberMe: false,
            now.AddMinutes(1));
        await context.Entry(session).ReloadAsync();

        Assert.True(firstRotation);
        Assert.False(replayRotation);
        Assert.Equal("refresh-hash-2", session.RefreshTokenHash);

        Assert.NotNull(await repository.GetByIdAsync(session.Id));
        Assert.Equal(2, (await repository.GetActiveByUserIdAsync(userId)).Count);

        await repository.RevokeOtherByIdAsync(otherSession.Id, userId, session.Id, now.AddMinutes(2));
        await repository.RevokeOtherByIdAsync(otherSession.Id, userId, session.Id, now.AddMinutes(2));
        Assert.Single(await repository.GetActiveByUserIdAsync(userId));
        Assert.False(await repository.TryRotateAsync(
            otherSession.Id,
            userId,
            "other-refresh-hash",
            "rotated-after-revoke",
            rememberMe: false,
            now.AddMinutes(3)));

        await repository.RevokeAllOtherAsync(userId, session.Id, now.AddMinutes(3));
        Assert.Single(await repository.GetActiveByUserIdAsync(userId));

        session.Revoke(now.AddMinutes(2));
        await repository.UpdateAsync(session);
        await context.SaveChangesAsync();

        Assert.Empty(await repository.GetActiveByUserIdAsync(userId));

        var survivingSession = UserRefreshTokenSession.Create(
            RefreshTokenSessionId.New(),
            userId,
            "surviving-refresh-hash",
            rememberMe: false,
            authProvider: "password",
            ipAddress: null,
            userAgent: null,
            now.AddMinutes(4));
        await repository.AddAsync(survivingSession);
        await context.SaveChangesAsync();

        await repository.RevokeAllOtherAsync(userId, session.Id, now.AddMinutes(5));
        await repository.RevokeOtherByIdAsync(survivingSession.Id, userId, session.Id, now.AddMinutes(5));

        Assert.Equal(survivingSession.Id, Assert.Single(await repository.GetActiveByUserIdAsync(userId)).Id);
    }

    private static async Task CoverFastingOccurrenceAndCheckInsAsync(
        FoodDiaryDbContext context,
        UserId userId,
        FastingPlanId planId,
        DateTime now) {
        var occurrenceRepository = new FastingOccurrenceRepository(context.FastingOccurrences, new UserRelatedDataReadService(context.Users));
        var active = FastingOccurrence.Create(planId, userId, FastingOccurrenceKind.FastingWindow, now.AddHours(-4), 1, targetHours: 16);
        var scheduled = FastingOccurrence.Schedule(planId, userId, FastingOccurrenceKind.EatingWindow, now.AddHours(20), 2, targetHours: 8);
        await occurrenceRepository.AddAsync(active);
        await occurrenceRepository.AddAsync(scheduled);
        await context.SaveChangesAsync();
        active.UpdateCheckIn(2, 4, 5, ["hungry"], "Fine", now.AddHours(-1));
        await occurrenceRepository.UpdateAsync(active);
        await context.SaveChangesAsync();

        Assert.NotEmpty(await occurrenceRepository.GetActiveAsync());
        Assert.NotNull(await occurrenceRepository.GetCurrentAsync(userId, asTracking: true));
        Assert.NotNull(await occurrenceRepository.GetByIdAsync(active.Id, asTracking: true));
        Assert.Equal(2, (await occurrenceRepository.GetByPlanAsync(planId, includeCompleted: false)).Count);
        Assert.Single(await occurrenceRepository.GetByUserAsync(userId, now.AddDays(-1), now, FastingOccurrenceStatus.Active));
        Assert.Equal(
            1,
            (await occurrenceRepository.GetPagedByUserAsync(userId, page: 0, limit: 0, status: FastingOccurrenceStatus.Active)).TotalItems);

        var checkInRepository = new FastingCheckInRepository(context.FastingCheckIns);
        Assert.Empty(await checkInRepository.GetByOccurrenceIdsAsync([]));
        Assert.Empty(await checkInRepository.GetByOccurrenceIdReadModelsAsync([]));
        await checkInRepository.AddAsync(FastingCheckIn.Create(active.Id, userId, 2, 4, 5, ["hungry"], "Ok", now));
        await context.SaveChangesAsync();
        Assert.Single(await checkInRepository.GetByOccurrenceIdsAsync([active.Id]));
        Assert.Single(await checkInRepository.GetByOccurrenceIdReadModelsAsync([active.Id]));
    }

    private static async Task<FastingSession> CoverFastingSessionsAsync(
        FoodDiaryDbContext context,
        UserId userId,
        DateTime now) {
        var repository = new FastingSessionRepository(context.FastingSessions, FixedTime);
        Assert.Equal(0, await repository.GetCurrentStreakAsync(UserId.New()));
        FastingSession currentSession = await repository.AddAsync(FastingSession.Create(userId, FastingProtocol.Fast16Eat8, 16, now.AddHours(-2)));
        FastingSession completedSession = await repository.AddAsync(FastingSession.Create(userId, FastingProtocol.Fast24, 24, now.AddDays(-2)));
        completedSession.End(now.AddDays(-1));
        await repository.UpdateAsync(completedSession);
        await context.SaveChangesAsync();
        context.Entry(completedSession).State = EntityState.Detached;
        completedSession.UpdateNotes("Detached update");
        await repository.UpdateAsync(completedSession);
        Assert.Equal(EntityState.Modified, context.Entry(completedSession).State);
        context.Entry(completedSession).State = EntityState.Detached;
        var yesterdaySession = FastingSession.Create(userId, FastingProtocol.Fast16Eat8, 16, FixedNow.Date.AddDays(-1).AddHours(1));
        yesterdaySession.End(FixedNow.Date.AddHours(1));
        await repository.AddAsync(yesterdaySession);
        await context.SaveChangesAsync();
        var oldStreakUser = User.Create($"old-streak-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(oldStreakUser);
        await context.SaveChangesAsync();
        var oldSession = FastingSession.Create(oldStreakUser.Id, FastingProtocol.Fast16Eat8, 16, FixedNow.Date.AddDays(-5).AddHours(1));
        oldSession.End(FixedNow.Date.AddDays(-4).AddHours(1));
        await repository.AddAsync(oldSession);
        await context.SaveChangesAsync();

        Assert.NotNull(await repository.GetCurrentAsync(userId));
        Assert.NotNull(await repository.GetByIdAsync(currentSession.Id));
        Assert.NotNull(await repository.GetByIdAsync(currentSession.Id, asTracking: true));
        Assert.Equal(3, (await repository.GetHistoryAsync(userId, now.AddDays(-3), now)).Count);
        Assert.Equal(2, await repository.GetCompletedCountAsync(userId));
        Assert.True(await repository.GetCurrentStreakAsync(userId) > 0);
        Assert.Equal(0, await repository.GetCurrentStreakAsync(oldStreakUser.Id));

        return currentSession;
    }

    private static async Task CoverFastingTelemetryAsync(
        FoodDiaryDbContext context,
        FastingSessionId sessionId,
        DateTime now) {
        var repository = new FastingTelemetryEventRepository(context.FastingTelemetryEvents);
        var currentRecord = new FastingTelemetryEventRecord(
            Name: "fasting.started",
            OccurredAtUtc: now,
            SessionId: sessionId.Value.ToString(),
            Protocol: FastingProtocol.Fast16Eat8.ToString(),
            PlanType: FastingPlanType.Intermittent.ToString(),
            Status: FastingOccurrenceStatus.Active.ToString(),
            OccurrenceKind: FastingOccurrenceKind.FastingWindow.ToString(),
            ReminderPresetId: "preset",
            ReminderSource: "manual",
            FirstReminderHours: 1,
            FollowUpReminderHours: 2,
            PlannedDurationHours: 16,
            ActualDurationHours: null,
            HungerLevel: 2,
            EnergyLevel: 4,
            MoodLevel: 5,
            SymptomsCount: 1,
            HadNotes: true);
        await repository.AddAsync(currentRecord);
        await repository.AddAsync(currentRecord with { OccurredAtUtc = now.AddMinutes(1) });
        await context.SaveChangesAsync();

        Assert.Single(await repository.GetRangeAsync(now.AddMinutes(-1), now));
    }
    private static Product CreateProduct(UserId userId, string name) =>
        Product.Create(
            userId,
            name,
            MeasurementUnit.G,
            100,
            100,
            caloriesPerBase: 120,
            proteinsPerBase: 3,
            fatsPerBase: 1,
            carbsPerBase: 20,
            fiberPerBase: 2,
            alcoholPerBase: 0,
            imageUrl: null);

    [ExcludeFromCodeCoverage]
    private sealed class FixedDateTimeProvider(DateTime utcNow) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => new(utcNow);
    }
}
