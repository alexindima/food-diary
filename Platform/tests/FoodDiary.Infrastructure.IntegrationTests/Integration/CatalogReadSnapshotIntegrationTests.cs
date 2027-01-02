using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteProducts;
using FoodDiary.Modules.Favorites.Domain.Entities.FavoriteRecipes;
using FoodDiary.Modules.Favorites.Infrastructure;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Queries.ReadFavoriteRecipeOverview;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Infrastructure;
using FoodDiary.Modules.Meals.Domain.Entities;
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Application.Queries.GetProductById;
using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Favorites.Domain.ValueObjects;
using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
using FoodDiary.Modules.Products.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Products.Domain.Entities;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.RecentItems.Domain.Entities.Recents;
using FoodDiary.Modules.RecentItems.Domain.Enums;
using FoodDiary.Modules.RecentItems.Infrastructure;
using FoodDiary.Modules.RecentItems.Contracts.Queries.ReadRecentRecipes;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Infrastructure;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.ReadModel.Composition;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class CatalogReadSnapshotIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task Products_RepeatPortions_UsesLatestCompatibleDiaryLinesInOneReadSnapshot() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("portion-owner@example.test", "hash");
        var other = User.Create("portion-other@example.test", "hash");
        var milk = Product.Create(other.Id, "Milk", MeasurementUnit.Ml, 100, 250, 64, 3, 3, 5, 0, 0, barcode: "00123456", comment: "private");
        var eggs = Product.Create(owner.Id, "Eggs", MeasurementUnit.Pcs, 1, 1, 72, 6, 5, 1, 0, 0, visibility: Visibility.Private);
        var hidden = Product.Create(other.Id, "Hidden", MeasurementUnit.G, 100, 50, 60, 2, 1, 8, 0, 0, visibility: Visibility.Private);
        var mismatched = Product.Create(owner.Id, "Wrong unit", MeasurementUnit.G, 100, 50, 60, 2, 1, 8, 0, 0);
        var favorite = FavoriteProduct.Create(owner.Id, milk.Id, preferredPortionAmount: 185);
        var now = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        var current = Meal.Create(owner.Id, now);
        var previous = Meal.Create(owner.Id, now.AddMinutes(-1));
        var earlier = Meal.Create(owner.Id, now.AddHours(-1));
        var future = Meal.Create(owner.Id, now.AddSeconds(1));
        var foreign = Meal.Create(other.Id, now);
        AddLine(current, milk, 127.5);
        AddLine(current, hidden, 20);
        AddLine(current, mismatched, 30, MeasurementUnit.Ml);
        AddLine(previous, eggs, 1.5);
        AddLine(earlier, milk, 150);
        AddLine(future, milk, 300);
        AddLine(foreign, milk, 400);
        writer.AddRange(owner, other, milk, eggs, hidden, mismatched, favorite, current, previous, earlier, future, foreign);
        await writer.SaveChangesAsync();

        var gate = new ChangeBetweenQueries();
        await using ServiceProvider services = CreateProvider(writer, gate);
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IProductOverviewReadService reader = scope.ServiceProvider.GetRequiredService<IProductOverviewReadService>();
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(now));
        var handler = new GetProductsOverviewQueryHandler(reader, new RecentProductLoader(sender, reader), sender,
            AccessFor(owner), scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var query = new GetProductsOverviewQuery(owner.Id.Value, 1, 10, Search: null, IncludePublic: true, RecentLimit: 2,
            FavoriteLimit: 0, RepeatPortionsOnly: true);
        var pageHandler = new GetProductsQueryHandler(reader, AccessFor(owner), sender,
            scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var scan = new GetProductsQuery(owner.Id.Value, 1, 10, Search: "eggs", IncludePublic: true, ProductTypes: ["Fruit"],
            CaloriesFrom: 1000, HasImage: true, Barcode: " 00123456 ");
        ProductModel scanned = Assert.Single(ResultAssert.Success(await pageHandler.Handle(scan, CancellationToken.None)).Data);
        ProductOverviewModel favorites = ResultAssert.Success(await handler.Handle(
            query with { FavoritesOnly = true, RepeatPortionsOnly = false }, CancellationToken.None));
        ProductModel saved = Assert.Single(favorites.AllProducts.Data);
        Assert.Multiple(
            () => Assert.Equal(milk.Id.Value, scanned.Id),
            () => Assert.Equal(127.5, scanned.LastPortionAmount),
            () => Assert.Equal(185, scanned.PreferredPortionAmount),
            () => Assert.Null(scanned.Comment),
            () => Assert.Equal(127.5, saved.LastPortionAmount));
        gate.Reads.Clear();
        gate.Arm(2, async token => {
            milk.UpdateMeasurement(defaultPortionAmount: 300);
            await writer.SaveChangesAsync(token);
        });

        ProductOverviewModel during = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.True(gate.Triggered);
        Assert.Equal([milk.Id.Value, eggs.Id.Value], during.RecentItems.Select(item => item.Id));
        ProductModel first = during.RecentItems[0];
        Assert.Multiple(
            () => Assert.Equal(127.5, first.LastPortionAmount),
            () => Assert.Equal(185, first.PreferredPortionAmount),
            () => Assert.Equal(250, first.DefaultPortionAmount),
            () => Assert.Null(first.Comment),
            () => Assert.Equal(favorite.Id.Value, first.FavoriteProductId),
            () => Assert.Equal(1.5, during.RecentItems[1].LastPortionAmount),
            () => Assert.Empty(during.FavoriteItems),
            () => Assert.Equal(1, during.FavoriteTotalCount));

        ProductOverviewModel after = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(eggs.Id.Value, Assert.Single(after.RecentItems).Id);
        ProductModel edited = Assert.Single(after.AllProducts.Data, product => product.Id == milk.Id.Value);
        Assert.Equal(300, edited.DefaultPortionAmount);
        Assert.Null(edited.PreferredPortionAmount);
        ProductModel rescanned = Assert.Single(ResultAssert.Success(await pageHandler.Handle(scan, CancellationToken.None)).Data);
        Assert.Multiple(
            () => Assert.Null(rescanned.LastPortionAmount),
            () => Assert.Null(rescanned.PreferredPortionAmount),
            () => Assert.Equal(300, rescanned.DefaultPortionAmount));

        // Updating the old favorite, even to its previous quantity, explicitly
        // confirms the new basis. An unrelated edit must keep that choice.
        favorite.UpdatePreferredQuantity(PreferredProductQuantity.FromAmount(185), milk.MeasurementRevision);
        var latest = Meal.Create(owner.Id, now);
        AddLine(latest, milk, 145);
        writer.Add(latest);
        await writer.SaveChangesAsync();
        milk.UpdateCoreIdentity(name: "Milk, renamed");
        await writer.SaveChangesAsync();

        var details = new GetProductByIdQueryHandler(reader, AccessFor(owner), sender,
            scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var requested = new GetProductByIdQuery(owner.Id.Value, milk.Id.Value);
        ProductModel renamed = Assert.Single(ResultAssert.Success(await pageHandler.Handle(scan, CancellationToken.None)).Data);
        ProductOverviewModel renamedOverview = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(185, renamed.PreferredPortionAmount);
        Assert.Equal(185, Assert.Single(renamedOverview.AllProducts.Data, item => item.Id == milk.Id.Value).PreferredPortionAmount);

        gate.Reads.Clear();
        gate.Arm(2, async token => {
            milk.UpdateMeasurement(defaultPortionAmount: 350);
            await writer.SaveChangesAsync(token);
        });
        ProductModel original = ResultAssert.Success(await details.Handle(requested, CancellationToken.None));
        Assert.True(gate.Triggered);
        Assert.Multiple(
            () => Assert.True(original.IsFavorite),
            () => Assert.Equal(favorite.Id.Value, original.FavoriteProductId),
            () => Assert.Equal(185, original.PreferredPortionAmount),
            () => Assert.Equal(145, original.LastPortionAmount),
            () => Assert.Equal(300, original.DefaultPortionAmount),
            () => Assert.Null(original.Comment));
        ProductModel changed = ResultAssert.Success(await details.Handle(requested, CancellationToken.None));
        Assert.Multiple(
            () => Assert.True(changed.IsFavorite),
            () => Assert.Null(changed.PreferredPortionAmount),
            () => Assert.Null(changed.LastPortionAmount),
            () => Assert.Equal(350, changed.DefaultPortionAmount));

        static void AddLine(Meal meal, Product product, double amount, MeasurementUnit? unit = null) =>
            meal.AddProduct(product.Id, ProductUnitQuantity.FromUnits(amount)).ApplyProductSnapshot(
                product.Name, product.ImageUrl, unit ?? product.BaseUnit, product.BaseAmount, product.CaloriesPerBase,
                product.ProteinsPerBase, product.FatsPerBase, product.CarbsPerBase, product.FiberPerBase,
                product.AlcoholPerBase, measurementRevision: product.MeasurementRevision);
    }

    [RequiresDockerFact]
    public async Task Products_FavoritesOnly_AppliesVisibilityAndFiltersBeforePagingAndRetainsGlobalCount() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("favorite-owner@example.test", "hash");
        var other = User.Create("favorite-other@example.test", "hash");
        var oats = Product.Create(owner.Id, "Oats", MeasurementUnit.G, 100, 50, 370, 10, 5, 60, 4, 0);
        var milk = Product.Create(other.Id, "Milk", MeasurementUnit.Ml, 100, 250, 64, 3, 3, 5, 0, 0);
        var hidden = Product.Create(other.Id, "Hidden", MeasurementUnit.G, 100, 50, 60, 2, 1, 8, 0, 0, visibility: Visibility.Private);
        var ordinary = Product.Create(owner.Id, "Other", MeasurementUnit.G, 100, 50, 66, 2, 1, 8, 0, 0);
        writer.AddRange(owner, other, oats, milk, hidden, ordinary, FavoriteProduct.Create(owner.Id, oats.Id),
            FavoriteProduct.Create(owner.Id, milk.Id, "Latte_100%"), FavoriteProduct.Create(owner.Id, hidden.Id),
            FavoriteProduct.Create(other.Id, ordinary.Id));
        await writer.SaveChangesAsync();

        await using ServiceProvider services = CreateProvider(writer, new ChangeBetweenQueries());
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IProductOverviewReadService reader = scope.ServiceProvider.GetRequiredService<IProductOverviewReadService>();
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        var handler = new GetProductsOverviewQueryHandler(reader, new RecentProductLoader(sender, reader), sender,
            AccessFor(owner), scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>(), TimeProvider.System);
        var query = new GetProductsOverviewQuery(owner.Id.Value, 1, 1, Search: null, IncludePublic: true,
            FavoriteLimit: 0, FavoritesOnly: true, RepeatPortionsOnly: true);
        ProductOverviewModel first = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        ProductOverviewModel second = ResultAssert.Success(await handler.Handle(query with { Page = 2 }, CancellationToken.None));
        Assert.Equal(2, first.AllProducts.TotalItems);
        Assert.Equal(2, second.AllProducts.TotalPages);
        ProductModel[] rows = [Assert.Single(first.AllProducts.Data), Assert.Single(second.AllProducts.Data)];
        Assert.All(rows, row => Assert.True(row.IsFavorite));
        Assert.Equal(new[] { milk.Id.Value, oats.Id.Value }.Order(), rows.Select(row => row.Id).Order());
        Assert.Empty(first.RecentItems);

        ProductOverviewModel byName = ResultAssert.Success(await handler.Handle(
            query with { Search = "latte_100%", CaloriesTo = 70 }, CancellationToken.None));
        ProductOverviewModel byCalories = ResultAssert.Success(await handler.Handle(
            query with { CaloriesFrom = 100 }, CancellationToken.None));
        Assert.Equal(milk.Id.Value, Assert.Single(byName.AllProducts.Data).Id);
        Assert.Equal(oats.Id.Value, Assert.Single(byCalories.AllProducts.Data).Id);
        Assert.Equal(1, byName.AllProducts.TotalItems);
        Assert.Equal(2, byName.FavoriteTotalCount);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Products_DeleteDuringPageRead_KeepsCountFavoritesAndRecentItemsConsistent(bool overview) {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("products-page@example.test", "hash");
        var product = Product.Create(owner.Id, "Rice", MeasurementUnit.G, 100, 100, 130, 2, 1, 28, 4, 0);
        var favorite = FavoriteProduct.Create(owner.Id, product.Id);
        var recent = RecentItem.Create(owner.Id, RecentItemType.Product, product.Id.Value);
        writer.AddRange(owner, product, favorite, recent);
        await writer.SaveChangesAsync();

        var gate = new ChangeBetweenQueries();
        await using ServiceProvider services = CreateProvider(writer, gate);
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IProductOverviewReadService reader = scope.ServiceProvider.GetRequiredService<IProductOverviewReadService>();
        IReadSnapshotExecutor snapshots = scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>();
        ISender sender = scope.ServiceProvider.GetRequiredService<ISender>();
        ICurrentUserAccessService access = AccessFor(owner);
        // Delete just before the next read. A short first page needs no separate count.
        gate.Arm(2, async token => {
            writer.RemoveRange(favorite, recent, product);
            await writer.SaveChangesAsync(token);
        });

        PagedResponse<ProductModel> during;
        PagedResponse<ProductModel> after;
        if (overview) {
            var handler = new GetProductsOverviewQueryHandler(reader, new RecentProductLoader(sender, reader), sender, access, snapshots, TimeProvider.System);
            var query = new GetProductsOverviewQuery(owner.Id.Value, 1, 10, Search: null, IncludePublic: false);
            ProductOverviewModel original = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
            during = original.AllProducts;
            Assert.Equal(product.Id.Value, Assert.Single(original.RecentItems).Id);
            Assert.Equal(favorite.Id.Value, Assert.Single(original.RecentItems).FavoriteProductId);
            Assert.Equal(favorite.Id.Value, Assert.Single(original.FavoriteItems).Id);
            Assert.Equal(1, original.FavoriteTotalCount);
            ProductOverviewModel updated = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
            after = updated.AllProducts;
            Assert.Empty(updated.RecentItems);
            Assert.Empty(updated.FavoriteItems);
            Assert.Equal(0, updated.FavoriteTotalCount);
        } else {
            var handler = new GetProductsQueryHandler(reader, access, sender, snapshots, TimeProvider.System);
            var query = new GetProductsQuery(owner.Id.Value, 1, 10, Search: null, IncludePublic: false);
            during = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
            Assert.DoesNotContain(gate.Reads, sql => sql.StartsWith("SELECT count(", StringComparison.OrdinalIgnoreCase));
            string favoriteSql = Assert.Single(gate.Reads, sql => sql.Contains("\"FavoriteProducts\"", StringComparison.Ordinal));
            Assert.DoesNotContain("\"ProductImages\"", favoriteSql, StringComparison.Ordinal);
            gate.Reads.Clear();
            after = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
            Assert.DoesNotContain(gate.Reads, sql => sql.Contains("\"FavoriteProducts\"", StringComparison.Ordinal));
        }

        Assert.True(gate.Triggered);
        Assert.Equal(1, during.TotalItems);
        Assert.Equal(1, during.TotalPages);
        ProductModel item = Assert.Single(during.Data);
        Assert.Equal(product.Id.Value, item.Id);
        Assert.Equal(favorite.Id.Value, item.FavoriteProductId);
        Assert.True(item.IsFavorite);
        Assert.Empty(after.Data);
        Assert.Equal(0, after.TotalItems);
        Assert.Equal(0, after.TotalPages);
    }

    [RequiresDockerFact]
    public async Task RecentProducts_DeleteAfterReadingUsage_KeepsTheOriginalProductUntilTheNextRequest() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("products-recent@example.test", "hash");
        var product = Product.Create(owner.Id, "Oats", MeasurementUnit.G, 100, 100, 130, 2, 1, 28, 4, 0);
        var recent = RecentItem.Create(owner.Id, RecentItemType.Product, product.Id.Value);
        writer.AddRange(owner, product, recent);
        await writer.SaveChangesAsync();

        var gate = new ChangeBetweenQueries();
        await using ServiceProvider services = CreateProvider(writer, gate);
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        var loader = new RecentProductLoader(scope.ServiceProvider.GetRequiredService<ISender>(),
            scope.ServiceProvider.GetRequiredService<IProductOverviewReadService>());
        var handler = new GetRecentProductsQueryHandler(loader, AccessFor(owner), scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>());
        var query = new GetRecentProductsQuery(owner.Id.Value, 10, IncludePublic: false);
        gate.Arm(2, async token => {
            writer.RemoveRange(recent, product);
            await writer.SaveChangesAsync(token);
        });

        IReadOnlyList<ProductModel> during = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.True(gate.Triggered);
        Assert.Equal(product.Id.Value, Assert.Single(during).Id);
        Assert.Empty(ResultAssert.Success(await handler.Handle(query, CancellationToken.None)));
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task PersonalPlans_InsertOrDeleteBetweenCountAndPage_KeepsTheFirstPageConsistent(bool delete) {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("plans-page@example.test", "hash");
        var plan = MealPlan.CreateForUser(owner.Id, "Personal", description: null, DietType.Balanced, durationDays: 3, targetCaloriesPerDay: null);
        writer.Users.Add(owner);
        if (delete) {
            writer.MealPlans.Add(plan);
        }
        await writer.SaveChangesAsync();

        var gate = new ChangeBetweenQueries();
        gate.Arm(2, async token => {
            if (delete) {
                writer.MealPlans.Remove(plan);
            } else {
                writer.MealPlans.Add(plan);
            }
            await writer.SaveChangesAsync(token);
        });
        await using ServiceProvider services = CreateProvider(writer, gate);
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        var handler = new GetMealPlansQueryHandler(scope.ServiceProvider.GetRequiredService<IMealPlanReadModelRepository>(),
            AccessFor(owner), scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>());
        var query = new GetMealPlansQuery(owner.Id.Value, DietType: null, Page: 1, Limit: 20, IsCurated: false);

        PagedResponse<MealPlanSummaryModel> page = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.True(gate.Triggered);
        Assert.Equal(delete ? 1 : 0, page.TotalItems);
        Assert.Equal(page.TotalItems, page.TotalPages);
        Assert.Equal(page.TotalItems, page.Data.Count);
        PagedResponse<MealPlanSummaryModel> after = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(delete ? 0 : 1, after.TotalItems);
        Assert.Equal(after.TotalItems, after.TotalPages);
        Assert.Equal(after.TotalItems, after.Data.Count);
    }

    [RequiresDockerFact]
    public async Task Recipes_LibraryScopesReturnAccessibleTotalsAndPreviewAfterFilteringAsync() {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("recipe-library@example.test", "hash");
        var other = User.Create("shared-library@example.test", "hash");
        var owned = Recipe.Create(owner.Id, "Rice", 4, visibility: Visibility.Private);
        owned.SetManualNutrition(1200, 40, 20, 100, 0, 0);
        var second = Recipe.Create(owner.Id, "Soup", 2, visibility: Visibility.Private);
        second.SetManualNutrition(1400, 40, 20, 100, 0, 0);
        var shared = Recipe.Create(other.Id, "Salsa", 2, visibility: Visibility.Public);
        DateTime today = new(2026, 5, 1, 9, 0, 0, DateTimeKind.Utc);
        writer.AddRange(owner, other, owned, second, shared, FavoriteRecipe.Create(owner.Id, shared.Id),
            RecentItem.Create(owner.Id, RecentItemType.Recipe, shared.Id.Value, today),
            RecentItem.Create(owner.Id, RecentItemType.Recipe, owned.Id.Value, today.AddDays(-1)));
        await writer.SaveChangesAsync();

        await using ServiceProvider services = CreateProvider(writer, new ChangeBetweenQueries());
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IServiceProvider service = scope.ServiceProvider;
        ISender sender = service.GetRequiredService<ISender>();
        var handler = new GetRecipesOverviewQueryHandler(service.GetRequiredService<IRecipeOverviewReadService>(),
            new RecentRecipeLoader(sender), sender, AccessFor(owner), service.GetRequiredService<IReadSnapshotExecutor>(),
            service.GetRequiredService<IRecipePublicationQueue>());
        var query = new GetRecipesOverviewQuery(owner.Id.Value, 1, 10, Search: null, IncludePublic: true,
            RecentLimit: 1, FavoriteLimit: 0, Scope: "mine");

        RecipeOverviewModel mine = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(2, mine.AllRecipes.TotalItems);
        Assert.Equal(2, mine.MineTotalCount);
        Assert.Equal(1, mine.FavoriteTotalCount);
        Assert.Equal(owned.Id.Value, Assert.Single(mine.RecentItems).Id);
        RecipeOverviewModel filtered = ResultAssert.Success(await handler.Handle(query with {
            CaloriesFrom = 300,
            CaloriesTo = 400,
        }, CancellationToken.None));
        Assert.Equal(owned.Id.Value, Assert.Single(filtered.AllRecipes.Data).Id);
        Assert.Empty(filtered.RecentItems);
        Assert.Equal(2, filtered.MineTotalCount);
        RecipeOverviewModel recent = ResultAssert.Success(await handler.Handle(query with {
            Scope = "recent",
            IncludePublic = false,
            Limit = 1,
        }, CancellationToken.None));
        Assert.Equal(2, recent.AllRecipes.TotalItems);
        Assert.Equal(shared.Id.Value, Assert.Single(recent.AllRecipes.Data).Id);
        Assert.True(Assert.Single(recent.AllRecipes.Data).IsFavorite);
        RecipeOverviewModel favorites = ResultAssert.Success(await handler.Handle(query with {
            Scope = "favorites",
            IncludePublic = false,
        }, CancellationToken.None));
        Assert.Equal(shared.Id.Value, Assert.Single(favorites.AllRecipes.Data).Id);
        Assert.Empty(favorites.RecentItems);
        Assert.Equal(2, favorites.MineTotalCount);
        Assert.Equal(1, favorites.FavoriteTotalCount);
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Recipes_EditBetweenRootAndChildren_KeepsTheWholeCommittedRevision(bool overview) {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("recipes-page@example.test", "hash");
        var recipe = Recipe.Create(owner.Id, "Before", 1, visibility: Visibility.Private);
        recipe.AddStep(1, "Before");
        recipe.SetManualNutrition(100, 5, 4, 11, 0, 0);
        writer.AddRange(owner, recipe);
        await writer.SaveChangesAsync();

        var gate = new ChangeBetweenQueries();
        await using ServiceProvider services = CreateProvider(writer, gate);
        await using AsyncServiceScope scope = services.CreateAsyncScope();
        IRecipeOverviewReadService reader = scope.ServiceProvider.GetRequiredService<IRecipeOverviewReadService>();
        IReadSnapshotExecutor snapshots = scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>();
        IRecipePublicationQueue queue = scope.ServiceProvider.GetRequiredService<IRecipePublicationQueue>();
        ICurrentUserAccessService access = AccessFor(owner);
        ISender sender = Substitute.For<ISender>();
        sender.Send(Arg.Any<ReadRecentRecipesQuery>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<IReadOnlyList<RecentRecipeUsage>>([new(recipe.Id, 1, recipe.CreatedOnUtc)]));
        sender.Send(Arg.Any<ReadFavoriteRecipeOverviewQuery>(), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(new FavoriteRecipeOverviewModel([], [], 0)));

        async Task<RecipeModel> ReadAsync(CancellationToken token) {
            if (!overview) {
                var handler = new GetRecipesQueryHandler(reader, access, snapshots, queue);
                PagedResponse<RecipeModel> page = ResultAssert.Success(await handler.Handle(
                    new GetRecipesQuery(owner.Id.Value, 1, 20, Search: null, IncludePublic: false), token));
                return Assert.Single(page.Data);
            }
            var overviewHandler = new GetRecipesOverviewQueryHandler(reader, new RecentRecipeLoader(sender), sender, access, snapshots, queue);
            RecipeOverviewModel response = ResultAssert.Success(await overviewHandler.Handle(
                new GetRecipesOverviewQuery(owner.Id.Value, 1, 20, Search: null, IncludePublic: false), token));
            RecipeModel item = Assert.Single(response.AllRecipes.Data);
            Assert.Equal(item.Revision, Assert.Single(response.RecentItems).Revision);
            return item;
        }

        RecipeModel before = await ReadAsync(CancellationToken.None);
        // The split projection reads the count and roots before fetching child collections.
        gate.Arm(3, async token => {
            recipe.UpdateIdentity(name: "After");
            recipe.ClearSteps();
            recipe.AddStep(1, "After");
            await writer.SaveChangesAsync(token);
        });
        RecipeModel during = await ReadAsync(CancellationToken.None);
        Assert.True(gate.Triggered);
        Assert.Equal("Before", during.Name);
        Assert.Equal("Before", Assert.Single(during.Steps).Instruction);
        Assert.False(string.IsNullOrEmpty(during.Revision));
        Assert.Equal(before.Revision, during.Revision);

        RecipeModel after = await ReadAsync(CancellationToken.None);
        Assert.Equal("After", after.Name);
        Assert.Equal("After", Assert.Single(after.Steps).Instruction);
        Assert.NotEqual(after.Revision, during.Revision, StringComparer.Ordinal);
    }

    private static ICurrentUserAccessService AccessFor(User owner) {
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(owner.Id, Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(null));
        return access;
    }

    private static ServiceProvider CreateProvider(FoodDiaryDbContext writer, ChangeBetweenQueries gate) {
        var services = new ServiceCollection();
        IConfiguration configuration = new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) {
                ["ConnectionStrings:DefaultConnection"] = writer.Database.GetConnectionString(),
            }).Build();
        services.AddSingleton(configuration);
        services.AddInfrastructure(configuration);
        services.AddFavoritesModule();
        services.AddRecentItemsModule();
        services.AddRecipesPersistence();
        services.AddMealPlanningPersistence();
        services.AddReadModelComposition();
        services.ConfigureDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(gate));
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        return services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
    }

    [ExcludeFromCodeCoverage]
    private sealed class ChangeBetweenQueries : DbCommandInterceptor {
        private int _remainingReads;
        private Func<CancellationToken, Task>? _change;
        public bool Triggered { get; private set; }
        public List<string> Reads { get; } = [];

        public void Arm(int readNumber, Func<CancellationToken, Task> change) {
            Triggered = false;
            _remainingReads = readNumber;
            _change = change;
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            Reads.Add(command.CommandText);
            if (_change is not null && --_remainingReads == 0) {
                await _change(cancellationToken);
                Triggered = true;
            }
            return result;
        }
    }
}
