using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Application.Contracts.Common.Models;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Favorites.Contracts.FavoriteRecipes.Queries.ReadFavoriteRecipeOverview;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.MealPlans.Common;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Models;
using FoodDiary.Modules.MealPlanning.Application.MealPlans.Queries.GetMealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Entities.MealPlans;
using FoodDiary.Modules.MealPlanning.Domain.Enums;
using FoodDiary.Modules.MealPlanning.Infrastructure;
using FoodDiary.Modules.RecentItems.Contracts.Common;
using FoodDiary.Modules.RecentItems.Contracts.Queries.ReadRecentRecipes;
using FoodDiary.Modules.Recipes.Application.Abstractions.Moderation;
using FoodDiary.Modules.Recipes.Application.Models;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipes;
using FoodDiary.Modules.Recipes.Application.Queries.GetRecipesOverview;
using FoodDiary.Modules.Recipes.Application.Services;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Infrastructure;
using FoodDiary.Modules.Users.Contracts.Common;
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
            var overviewHandler = new GetRecipesOverviewQueryHandler(reader, new RecentRecipeLoader(sender, reader), sender, access, snapshots, queue);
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

        public void Arm(int readNumber, Func<CancellationToken, Task> change) {
            _remainingReads = readNumber;
            _change = change;
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (_change is not null && --_remainingReads == 0) {
                await _change(cancellationToken);
                Triggered = true;
            }
            return result;
        }
    }
}
