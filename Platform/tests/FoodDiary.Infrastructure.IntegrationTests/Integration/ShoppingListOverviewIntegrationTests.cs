using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Common;
using FoodDiary.Modules.MealPlanning.Application.Abstractions.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Models;
using FoodDiary.Modules.MealPlanning.Application.ShoppingLists.Queries.GetShoppingListOverview;
using FoodDiary.Modules.MealPlanning.Domain.Entities.Shopping;
using FoodDiary.Modules.MealPlanning.Domain.ValueObjects.Ids;
using FoodDiary.Modules.MealPlanning.Infrastructure;
using FoodDiary.Modules.MealPlanning.Infrastructure.Persistence.ShoppingLists;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class ShoppingListOverviewIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Overview_KeepsTheSummaryAndSelectionTogetherWhenTheListChangesBetweenReads(bool delete) {
        await using FoodDiaryDbContext writer = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("shopping-snapshot@example.test", "hash");
        var list = ShoppingList.Create(user.Id, "Before");
        writer.AddRange(user, list);
        await writer.SaveChangesAsync();

        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>(StringComparer.Ordinal) {
            ["ConnectionStrings:DefaultConnection"] = writer.Database.GetConnectionString(),
        }).Build());
        services.AddMealPlanningPersistence();
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IShoppingListReadModelRepository repository = scope.ServiceProvider.GetRequiredService<IShoppingListReadModelRepository>();
        var gated = new ChangeAfterSummary(repository, async token => {
            if (delete) {
                writer.Remove(list);
            } else {
                list.UpdateName("After");
            }
            await writer.SaveChangesAsync(token);
        });
        ICurrentUserAccessService access = Substitute.For<ICurrentUserAccessService>();
        access.EnsureCanAccessAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Task.FromResult<Error?>(null));
        var handler = new GetShoppingListOverviewQueryHandler(gated, access, scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>());

        ShoppingListOverviewModel overview = ResultAssert.Success(await handler.Handle(
            new GetShoppingListOverviewQuery(user.Id.Value), CancellationToken.None));

        ShoppingListSummaryModel summary = Assert.Single(overview.Lists.Items);
        Assert.Equal("Before", summary.Name);
        Assert.NotNull(overview.SelectedList);
        Assert.Equal(summary.Id, overview.SelectedList.Id);
        Assert.Equal(summary.Name, overview.SelectedList.Name);
        ShoppingListReadModel? after = await repository.GetCurrentReadModelAsync(user.Id);
        if (delete) {
            Assert.Null(after);
        } else {
            Assert.Equal("After", after?.Name);
        }
    }

    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task CurrentAndPageUseTheSameOrderWhenCreationTimesMatch(bool insertLowestFirst) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("shopping-tie@example.test", "hash");
        context.Users.Add(user);
        ShoppingList[] pair = [.. new[] { ShoppingList.Create(user.Id, "A"), ShoppingList.Create(user.Id, "B") }.OrderBy(item => item.Id.Value)];
        foreach (ShoppingList list in insertLowestFirst ? pair.AsEnumerable() : pair.Reverse()) {
            context.ShoppingLists.Add(list);
            await context.SaveChangesAsync();
        }
        var same = new DateTime(2026, 10, 14, 12, 0, 0, DateTimeKind.Utc);
        await context.ShoppingLists.ExecuteUpdateAsync(setters => setters.SetProperty(item => item.CreatedOnUtc, same));
        context.ChangeTracker.Clear();
        var repository = new ShoppingListRepository(context.ShoppingLists);

        ShoppingListSummaryReadModel first = Assert.Single(await repository.GetAllSummaryReadModelsAsync(user.Id, pageSize: 1));
        ShoppingListSummaryReadModel second = Assert.Single(await repository.GetAllSummaryReadModelsAsync(user.Id, page: 2, pageSize: 1));
        Assert.Equal(pair[1].Id.Value, first.Id);
        Assert.Equal(pair[0].Id.Value, second.Id);
        Assert.Equal(first.CreatedAt, second.CreatedAt);
        Assert.Equal(first.Id, (await repository.GetCurrentReadModelAsync(user.Id))?.Id);
        Assert.Equal(first.Id, (await repository.GetCurrentAsync(user.Id))?.Id.Value);
        Assert.Equal(new[] { first.Id, second.Id }, (await repository.GetAllAsync(user.Id)).Select(item => item.Id.Value));
        Assert.Empty(context.ChangeTracker.Entries());
    }

    [ExcludeFromCodeCoverage]
    private sealed class ChangeAfterSummary(IShoppingListReadModelRepository inner, Func<CancellationToken, Task> change)
        : IShoppingListReadModelRepository {
        public Task<ShoppingListReadModel?> GetReadModelByIdAsync(ShoppingListId id, UserId userId, CancellationToken cancellationToken = default) =>
            inner.GetReadModelByIdAsync(id, userId, cancellationToken);

        public Task<ShoppingListReadModel?> GetCurrentReadModelAsync(UserId userId, CancellationToken cancellationToken = default) =>
            inner.GetCurrentReadModelAsync(userId, cancellationToken);

        public async Task<IReadOnlyList<ShoppingListSummaryReadModel>> GetAllSummaryReadModelsAsync(UserId userId,
            CancellationToken cancellationToken = default, int page = 1, int? pageSize = null, string? search = null) {
            IReadOnlyList<ShoppingListSummaryReadModel> rows = await inner.GetAllSummaryReadModelsAsync(userId, cancellationToken, page, pageSize, search);
            await change(cancellationToken);
            return rows;
        }
    }
}
