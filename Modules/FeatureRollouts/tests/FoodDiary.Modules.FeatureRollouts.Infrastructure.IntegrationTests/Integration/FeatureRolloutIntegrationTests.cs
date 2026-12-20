using FoodDiary.Infrastructure.IntegrationTests.Integration;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Models;
using FoodDiary.Modules.FeatureRollouts.Domain.Entities;
using FoodDiary.Modules.FeatureRollouts.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.ReadModel.Composition;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Modules.FeatureRollouts.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class FeatureRolloutIntegrationTests(PostgresDatabaseFixture database) {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ConcurrentFirstWrites_ReadOnlyCommittedPreviousValues(bool membershipFirst) {
        await using FoodDiaryDbContext owner = await database.CreateDbContextAsync();
        var user = User.Create($"rollout-{Guid.NewGuid():N}@example.com", "hash");
        owner.Users.Add(user);
        owner.Add(new FeatureRollout("retired", "Everyone"));
        await owner.SaveChangesAsync();
        await using FoodDiaryDbContext waiter = database.CreateDbContext(owner.Database.GetConnectionString()!);
        await using ServiceProvider first = Provider(owner);
        await using ServiceProvider second = Provider(waiter);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = timeout.Token;
        await using IDbContextTransaction winner = await BeginAsync(first, token);
        await using IDbContextTransaction loser = await BeginAsync(second, token);
        IFeatureRolloutWriter writer = first.GetRequiredService<IFeatureRolloutWriter>();
        IFeatureRolloutWriter other = second.GetRequiredService<IFeatureRolloutWriter>();
        Assert.False(await writer.SetTesterAsync(user.Id.Value, isTester: true, token));
        Assert.Equal("Off", await writer.SetModeAsync("current", "Testers", token));
        await first.GetRequiredService<FeatureRolloutsDbContext>().SaveChangesAsync(token);

        // Force contention on both keys in separate runs and verify the audit inputs after the wait.
        Task<(bool? Membership, string Mode)> edit = CompetingEditAsync();
        int pid = ((NpgsqlConnection)waiter.Database.GetDbConnection()).ProcessID;
        while (!await owner.Database.SqlQuery<bool>(
                   $"SELECT pg_backend_pid() = ANY(pg_blocking_pids({pid})) AS \"Value\"").SingleAsync(token)) {
            Assert.False(edit.IsCompleted, "The second edit must await the first transaction.");
            await Task.Delay(TimeSpan.FromMilliseconds(25), token);
        }

        await winner.CommitAsync(token);
        (bool? previous, string mode) = await edit;
        Assert.Multiple(() => Assert.True(previous), () => Assert.Equal("Testers", mode));
        await second.GetRequiredService<FeatureRolloutsDbContext>().SaveChangesAsync(token);
        await loser.RollbackAsync(token);

        IFeatureRolloutReader reader = first.GetRequiredService<IFeatureRolloutReader>();
        FeatureRolloutSnapshot? snapshot = await reader.ReadAsync(user.Id.Value, ["current"], token);
        Assert.NotNull(snapshot);
        Assert.True(snapshot.IsTester);
        Assert.Equal(new KeyValuePair<string, string>("current", "Testers"), Assert.Single(snapshot.Modes));

        user.Deactivate();
        await owner.SaveChangesAsync(token);
        Assert.True(await reader.GetTesterAsync(user.Id.Value, token));
        Assert.Null(await reader.ReadAsync(user.Id.Value, ["current", "retired"], token));

        user.MarkDeleted(DateTime.UtcNow);
        await owner.SaveChangesAsync(token);
        Assert.Null(await reader.GetTesterAsync(user.Id.Value, token));
        Assert.Null(await reader.ReadAsync(user.Id.Value, ["current"], token));

        owner.Users.Remove(user);
        await owner.SaveChangesAsync(token);
        Assert.False(await owner.Set<FeatureTester>().AnyAsync(token));
        Assert.Null(await reader.GetTesterAsync(user.Id.Value, token));
        Assert.Null(await reader.ReadAsync(user.Id.Value, ["current"], token));

        async Task<(bool?, string)> CompetingEditAsync() {
            if (membershipFirst) {
                return (await other.SetTesterAsync(user.Id.Value, isTester: false, token),
                    await other.SetModeAsync("current", "Everyone", token));
            }

            string previousMode = await other.SetModeAsync("current", "Everyone", token);
            return (await other.SetTesterAsync(user.Id.Value, isTester: false, token), previousMode);
        }
    }

    private static async Task<IDbContextTransaction> BeginAsync(IServiceProvider provider, CancellationToken token) {
        IDbContextTransaction transaction = await provider.GetRequiredService<FoodDiaryDbContext>().Database.BeginTransactionAsync(token);
        await provider.GetRequiredService<FeatureRolloutsDbContext>().Database.UseTransactionAsync(transaction.GetDbTransaction(), token);
        return transaction;
    }

    private static ServiceProvider Provider(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().Build());
        services.AddSingleton<SharedPersistenceDbContext>(context);
        services.AddSingleton(context);
        services.AddFeatureRolloutsPersistence();
        services.AddReadModelComposition();
        return services.BuildServiceProvider();
    }
}
