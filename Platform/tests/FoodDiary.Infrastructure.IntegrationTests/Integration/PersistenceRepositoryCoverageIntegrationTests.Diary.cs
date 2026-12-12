using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Images.Domain.Entities.Assets;
using FoodDiary.Modules.Images.Infrastructure.Persistence.Images;
using FoodDiary.Modules.Meals.Contracts.Common;
using FoodDiary.Modules.Meals.Domain.Contracts.Enums;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Meals.Infrastructure.Persistence.Meals;
using FoodDiary.Modules.Products.Contracts.Models;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.Products.Infrastructure.Persistence;
using FoodDiary.Modules.Products.Infrastructure.Persistence.Products;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.RecentItems.Infrastructure.Persistence;
using FoodDiary.Modules.RecentItems.Infrastructure.Persistence.RecentItems;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.ReadModel.Composition.Images;
using FoodDiary.ReadModel.Composition.Meals;
using FoodDiary.ReadModel.Composition.Products;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Caching.Memory;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task Products_SearchByLiteralTextAndRespectOwnershipAcrossUpdatesAndCachedReads() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        UserId otherUserId = await AddUserAsync(context);

        await using ProductsDbContext owned = CreateProductsContext(context);
        var repository = new ProductRepository(owned, new ProductUsageQuery(context));
        var searchable = Product.Create(
            userId,
            "100% Milk_One",
            MeasurementUnit.Ml,
            100,
            250,
            65,
            3,
            2,
            5,
            0,
            0,
            barcode: "milk_100",
            brand: "Brand%",
            productType: ProductType.Dairy,
            category: "Dairy",
            visibility: Visibility.Public);
        var privateProduct = Product.Create(userId, "Private oats", MeasurementUnit.G, 100, 50, 380, 10, 7, 60, 8, 0, visibility: Visibility.Private);
        var otherPublic = Product.Create(otherUserId, "Other public", MeasurementUnit.G, 100, 100, 120, 1, 1, 20, 1, 0);

        await repository.AddAsync(searchable);
        await repository.AddAsync(privateProduct);
        await repository.AddAsync(otherPublic);
        await owned.SaveChangesAsync();

        var meal = Meal.Create(userId, DateTime.UtcNow, MealType.Breakfast);
        meal.AddProduct(searchable.Id, ProductUnitQuantity.FromUnits(200));
        context.Meals.Add(meal);
        await context.SaveChangesAsync();

        var productOverviewReadService = new ProductOverviewReadService(context);
        (IReadOnlyList<ProductOverviewReadItem> searchedItems, int searchedTotal) =
            await productOverviewReadService.GetPagedAsync(userId, includePublic: true, page: 0, limit: 0, filters: new ProductQueryFilters("100% Milk_", [ProductType.Dairy]));
        Product? publicById = await repository.GetByIdAsync(otherPublic.Id, userId);
        Product? privateByIdWithoutPublic = await repository.GetByIdAsync(privateProduct.Id, userId, includePublic: false);
        Product? tracked = await repository.GetByIdForUpdateAsync(searchable.Id, userId, includePublic: false);
        Assert.NotNull(tracked);
        tracked.UpdateCoreIdentity(name: "Updated milk");
        await repository.UpdateAsync(tracked);
        await owned.SaveChangesAsync();

        IReadOnlyDictionary<ProductId, Product> emptyByIds = await repository.GetByIdsAsync([], userId);
        IReadOnlyDictionary<ProductId, Product> byIds = await repository.GetByIdsAsync([searchable.Id, otherPublic.Id, otherPublic.Id], userId);
        IReadOnlyDictionary<ProductId, ProductOverviewReadItem> emptyUsage = await productOverviewReadService.GetByIdsWithUsageAsync([], userId);
        IReadOnlyDictionary<ProductId, ProductOverviewReadItem> usage = await productOverviewReadService.GetByIdsWithUsageAsync([searchable.Id], userId);

        await AssertCachedProductOperationsAsync(repository, searchable.Id, userId);
        await DeleteExistingProductAsync(owned, repository, privateProduct.Id, userId);

        Assert.Single(searchedItems);
        Assert.Equal(1, searchedTotal);
        Assert.NotNull(publicById);
        Assert.NotNull(privateByIdWithoutPublic);
        Assert.Empty(emptyByIds);
        Assert.Equal(2, byIds.Count);
        Assert.Empty(emptyUsage);
        Assert.Equal(1, usage[searchable.Id].UsageCount);
    }

    private static async Task DeleteExistingProductAsync(
        ProductsDbContext context,
        ProductRepository repository,
        ProductId productId,
        UserId userId) {
        context.ChangeTracker.Clear();
        Product? product = await repository.GetByIdForUpdateAsync(productId, userId, includePublic: false);
        Assert.NotNull(product);
        await repository.DeleteAsync(product);
        await context.SaveChangesAsync();
        await repository.DeleteAsync(product);
    }

    private static async Task AssertCachedProductOperationsAsync(
        ProductRepository repository,
        ProductId productId,
        UserId userId) {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var cachedRepository = new CachedProductRepository(repository, cache);
        Assert.NotNull(await cachedRepository.GetByIdAsync(productId, userId));
        Assert.NotNull(await cachedRepository.GetByIdAsync(productId, userId));
        Assert.NotNull(await cachedRepository.GetByIdForUpdateAsync(productId, userId, includePublic: false));
        Assert.Single(await cachedRepository.GetByIdsAsync([productId], userId));

        var cacheAdded = Product.Create(userId, "Cache add", MeasurementUnit.G, 100, 100, 1, 1, 1, 1, 1, 0);
        await cachedRepository.AddAsync(cacheAdded);
        cacheAdded.UpdateCoreIdentity(name: "Cache updated");
        await cachedRepository.UpdateAsync(cacheAdded);
        await cachedRepository.DeleteAsync(cacheAdded);
    }

    [RequiresDockerFact]
    public async Task Meals_QueryUpdatedMealsAndRecognitionByDateBeforeIdempotentDeletion() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);

        var repository = new MealRepository(context.Meals, new MealProductNutritionQuery(context), new ProductSnapshotReadService(context.Products), new MealSourceSnapshotQuery(context));
        DateTime now = DateTime.UtcNow;
        var meal = Meal.Create(userId, DateTime.SpecifyKind(now.Date.AddHours(8), DateTimeKind.Unspecified), MealType.Breakfast, "Start");
        meal.AddAiSession(
            imageAssetId: null,
            AiRecognitionSource.Text,
            now.Date.AddHours(8).AddMinutes(5),
            notes: "Recognized",
            [
                MealAiItemData.Create("Oats", nameLocal: null, 50, "g", 190, 6, 4, 32, 5, 0),
            ]);
        await repository.AddAsync(meal);
        var secondMeal = Meal.Create(userId, now.Date.AddHours(12), MealType.Lunch, "Second");
        await repository.AddAsync(secondMeal);
        await context.SaveChangesAsync();

        meal.UpdateComment("Updated");
        await repository.UpdateAsync(meal);
        await context.SaveChangesAsync();

        Assert.NotNull(await repository.GetByIdAsync(meal.Id, userId));
        Assert.NotNull(await repository.GetByIdAsync(meal.Id, userId, includeItems: true, asTracking: true));
        Assert.NotEmpty((await repository.GetPagedAsync(userId, page: 0, limit: 0, filters: new MealQueryFilters(now.Date.ToLocalTime(), now.Date))).Items);
        Assert.NotEmpty((await repository.GetPagedAsync(userId, page: 1, limit: 10, filters: new MealQueryFilters(DateFrom: DateTime.SpecifyKind(now.Date, DateTimeKind.Local), DateTo: null))).Items);
        Assert.NotEmpty((await repository.GetPagedAsync(userId, page: 1, limit: 10, filters: new MealQueryFilters(DateFrom: null, DateTo: now.Date.AddHours(23)))).Items);
        Assert.NotEmpty((await repository.GetPagedAsync(userId, page: 1, limit: 10, filters: new MealQueryFilters(DateFrom: DateTime.SpecifyKind(now.Date, DateTimeKind.Unspecified), DateTo: null))).Items);
        Assert.NotEmpty((await repository.GetPagedMealProjectionsAsync(userId, page: 1, limit: 10, filters: new MealQueryFilters(DateFrom: null, DateTo: null))).Items);
        Assert.NotNull(await repository.GetByIdMealProjectionAsync(meal.Id, userId));
        Assert.True(await repository.GetCountAsync(userId, new MealQueryFilters(DateFrom: null, DateTo: null)) >= 1);
        Assert.NotEmpty(await repository.GetByPeriodAsync(userId, now.Date.AddDays(-1), now.Date.AddDays(1)));
        Assert.NotEmpty(await repository.GetByPeriodMealProjectionsAsync(userId, now.Date.AddDays(-1), now.Date.AddDays(1)));
        Assert.Single(await repository.GetByPeriodMealProjectionsAsync(userId, now.Date.AddDays(-1), now.Date.AddDays(1), limit: 1, dateToExclusive: false));
        Assert.NotEmpty(await repository.GetDistinctMealDatesAsync(userId, now.Date.AddDays(-1), now.Date.AddDays(1)));
        Assert.True(await repository.GetTotalMealCountAsync(userId) >= 1);
        Assert.NotNull(await repository.GetWithItemsAndProductsAsync(userId, now.Date));

        await repository.DeleteAsync(meal);
        await repository.DeleteAsync(secondMeal);
        await context.SaveChangesAsync();
        await repository.DeleteAsync(meal);
    }

    [RequiresDockerFact]
    public async Task RecentItems_CountRepeatedUsageOncePerRequestAndClampLimits() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);

        DateTime baseline = new(2026, 6, 14, 12, 0, 0, DateTimeKind.Utc);
        await using var repositoryContext = new RecentItemsDbContext(new DbContextOptionsBuilder<RecentItemsDbContext>()
            .UseNpgsql(context.Database.GetDbConnection()).Options);
        var repository = new RecentItemRepository(repositoryContext, () => context.Database.CurrentTransaction?.GetDbTransaction(), new FixedDateTimeProvider(baseline));
        var productId = ProductId.New();
        var recipeId = RecipeId.New();

        await repository.RegisterUsageAsync(userId, [], []);
        await repository.RegisterUsageAsync(userId, [productId, productId], [recipeId]);
        await context.SaveChangesAsync();
        await repository.RegisterUsageAsync(userId, [productId], [recipeId]);
        await context.SaveChangesAsync();

        IReadOnlyList<RecentProductUsage> products = await repository.GetRecentProductsAsync(userId, limit: 0);
        IReadOnlyList<RecentRecipeUsage> recipes = await repository.GetRecentRecipesAsync(userId, limit: 500);

        Assert.Equal(2, Assert.Single(products).UsageCount);
        Assert.Equal(2, Assert.Single(recipes).UsageCount);
    }

    [RequiresDockerFact]
    public async Task ImageAssets_FindUnusedImagesAndPreserveProductReferences() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);

        var repository = new ImageAssetRepository(context.ImageAssets, new ImageAssetUsageQuery(context));
        ImageAsset asset = await repository.AddAsync(ImageAsset.Create(userId, $"images/{Guid.NewGuid():N}.webp", "https://cdn.example.com/image.webp"));
        ImageAsset usedAsset = await repository.AddAsync(ImageAsset.Create(userId, $"images/{Guid.NewGuid():N}.webp", "https://cdn.example.com/used.webp"));
        await context.SaveChangesAsync();
        var product = Product.Create(userId, "Product with image", MeasurementUnit.G, 100, 100, 10, 1, 1, 1, 1, 0, imageAssetId: usedAsset.Id);
        context.Products.Add(product);
        await context.SaveChangesAsync();

        Assert.NotNull(await repository.GetByIdAsync(asset.Id));
        Assert.True(await repository.IsAssetInUseAsync(usedAsset.Id));
        Assert.False(await repository.IsAssetInUseAsync(asset.Id));
        Assert.Contains(await new ImageAssetUsageQuery(context).GetUnusedCandidatesOlderThanAsync(DateTime.UtcNow.AddDays(1), batchSize: 10), item => item.Id == asset.Id);

        await repository.DeleteAsync(asset);
        await context.SaveChangesAsync();
        Assert.Null(await repository.GetByIdAsync(asset.Id));
    }
}
