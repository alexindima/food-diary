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
using FoodDiary.Modules.Products.Application.Models;
using FoodDiary.Modules.Products.Application.Queries.GetProducts;
using FoodDiary.Modules.Products.Application.Queries.GetProductsOverview;
using FoodDiary.Modules.Products.Application.Queries.GetRecentProducts;
using FoodDiary.Modules.Products.Application.Services;
using FoodDiary.Modules.Products.Contracts.Common;
using FoodDiary.Modules.Products.Domain.Contracts.Enums;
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
            var handler = new GetProductsOverviewQueryHandler(reader, new RecentProductLoader(sender, reader), sender, access, snapshots);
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
            var handler = new GetProductsQueryHandler(reader, access, sender, snapshots);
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
