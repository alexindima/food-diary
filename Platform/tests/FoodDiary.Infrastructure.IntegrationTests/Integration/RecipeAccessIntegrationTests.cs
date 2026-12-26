using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Recipes.Contracts.Common;
using FoodDiary.Modules.Recipes.Contracts.Models;
using FoodDiary.Modules.Recipes.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Recipes.Domain.Entities;
using FoodDiary.Modules.Recipes.Infrastructure;
using FoodDiary.Modules.Recipes.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Abstractions;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Persistence.Runtime.Persistence.Shared;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class RecipeAccessIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerFact]
    public async Task AccessReadsOnlyIdentityAndOwnerAndFollowsTransactionVisibilityAsync() {
        await using FoodDiaryDbContext database = await databaseFixture.CreateDbContextAsync();
        var owner = User.Create("recipe-access-owner@example.com", "hash");
        var viewer = User.Create("recipe-access-viewer@example.com", "hash");
        var recipe = Recipe.Create(owner.Id, "Draft", servings: 1, visibility: Visibility.Private);
        database.AddRange(owner, viewer, recipe);
        await database.SaveChangesAsync();

        var reads = new ProjectionCapture();
        DbContextOptions<FoodDiaryDbContext> options = new DbContextOptionsBuilder<FoodDiaryDbContext>()
            .UseNpgsql(database.Database.GetConnectionString()!)
            .AddInterceptors(reads)
            .Options;
        await using var context = new FoodDiaryDbContext(options);
        var services = new ServiceCollection();
        services.AddSingleton<IModuleContextFactory>(context);
        services.AddSingleton<IModuleTransactionCoordinator>(new EfModuleTransactionCoordinator(context,
            new EfUnitOfWork(context, Substitute.For<IDomainEventPublisher>(), NullLogger<EfUnitOfWork>.Instance)));
        services.AddRecipesPersistence();
        await using ServiceProvider provider = services.BuildServiceProvider();
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IRecipeAccessService access = scope.ServiceProvider.GetRequiredService<IRecipeAccessService>();
        RecipesDbContext recipes = scope.ServiceProvider.GetRequiredService<RecipesDbContext>();

        var expected = new RecipeAccessReadItem(recipe.Id, owner.Id);
        Assert.Equal(expected, await access.GetAccessibleByIdAsync(recipe.Id, owner.Id, includePublic: false));
        Assert.Equal(2, Assert.Single(reads.ColumnCounts));
        Assert.Null(await access.GetAccessibleByIdAsync(recipe.Id, viewer.Id));
        Assert.Null(await access.GetAccessibleByIdAsync(RecipeId.New(), owner.Id));

        await using (IDbContextTransaction transaction = await context.Database.BeginTransactionAsync()) {
            Recipe draft = await context.Recipes.SingleAsync();
            draft.ChangeVisibility(Visibility.Public);
            await context.SaveChangesAsync();

            Assert.Equal(expected, await access.GetAccessibleByIdAsync(recipe.Id, viewer.Id));
            Assert.Same(transaction.GetDbTransaction(), recipes.Database.CurrentTransaction?.GetDbTransaction());
            Assert.Null(await access.GetAccessibleByIdAsync(recipe.Id, viewer.Id, includePublic: false));
            await transaction.RollbackAsync();
        }

        Assert.Null(await access.GetAccessibleByIdAsync(recipe.Id, viewer.Id));
        Assert.Null(recipes.Database.CurrentTransaction);
        Assert.Empty(recipes.ChangeTracker.Entries());
    }

    [ExcludeFromCodeCoverage]
    private sealed class ProjectionCapture : DbCommandInterceptor {
        public List<int> ColumnCounts { get; } = [];

        public override ValueTask<DbDataReader> ReaderExecutedAsync(
            DbCommand command,
            CommandExecutedEventData eventData,
            DbDataReader result,
            CancellationToken cancellationToken = default) {
            ColumnCounts.Add(result.FieldCount);
            return ValueTask.FromResult(result);
        }
    }
}
