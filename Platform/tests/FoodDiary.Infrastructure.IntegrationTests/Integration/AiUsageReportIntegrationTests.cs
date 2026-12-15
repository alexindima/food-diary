using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Application.Queries.GetAiUsageForUser;
using FoodDiary.Modules.Ai.Application.Queries.GetAiUsageSummary;
using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Modules.Ai.Contracts.Queries.GetAiUsageForUser;
using FoodDiary.Modules.Ai.Contracts.Queries.GetAiUsageSummary;
using FoodDiary.Modules.Ai.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.ReadModel.Composition.Ai;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AiUsageReportIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Report_UsesOneSnapshotWhileUsageArrives(bool filterByUser) {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        string connection = seed.Database.GetConnectionString()!;
        var user = User.Create("ai-report@example.com", "hash");
        seed.Users.Add(user);
        var first = AiUsage.Create(user.Id, "vision", "model", 10, 20, 30);
        seed.AiUsages.Add(first);
        await seed.SaveChangesAsync();

        var insert = new BeforeSecondRead(async token => {
            seed.AiUsages.Add(AiUsage.Create(user.Id, "vision", "model", 5, 7, 12));
            await seed.SaveChangesAsync(token);
        });
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) { ["ConnectionStrings:DefaultConnection"] = connection }).Build());
        services.ConfigureDbContext<SharedPersistenceDbContext>(options => options.AddInterceptors(insert));
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        IReadSnapshotExecutor executor = scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>();
        var query = new AiUsageQuery(scope.ServiceProvider.GetRequiredService<ICompositionReadContext>());
        DateTime from = first.CreatedOnUtc.AddDays(-1);
        DateTime to = first.CreatedOnUtc.AddDays(1);
        Task<AiUsageSummary> ReadAsync(CancellationToken token) => filterByUser
            ? new GetAiUsageForUserQueryHandler(query, executor).Handle(new GetAiUsageForUserQuery(from, to, user.Id), token)
            : new GetAiUsageSummaryQueryHandler(query, executor).Handle(new GetAiUsageSummaryQuery(from, to), token);

        AiUsageSummary before = await ReadAsync(CancellationToken.None);
        AiUsageSummary after = await ReadAsync(CancellationToken.None);
        AssertTotals(before, 30);
        AssertTotals(after, 42);
    }

    [RequiresDockerFact]
    public async Task Report_AccumulatesBeyondInt32InAllBreakdowns() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("ai-report-large@example.com", "hash");
        context.Users.Add(user);
        // Compact fixture: the same sums can be reached across many months of smaller events.
        for (int i = 0; i < 3; i++) {
            context.AiUsages.Add(AiUsage.Create(user.Id, "vision", "model", 800_000_000, 900_000_000, 1_700_000_000));
        }
        await context.SaveChangesAsync();
        var query = new AiUsageQuery(context);
        DateTime recorded = context.AiUsages.Local.First().CreatedOnUtc;
        AiUsageSummary report = await query.GetSummaryAsync(recorded.AddDays(-1), recorded.AddDays(1), CancellationToken.None);

        AssertTotals(report, 5_100_000_000);
        Assert.Multiple(
            () => Assert.Equal(2_400_000_000, report.InputTokens),
            () => Assert.Equal(2_700_000_000, report.OutputTokens));
    }

    private static void AssertTotals(AiUsageSummary report, long expected) {
        Assert.Multiple(
            () => Assert.Equal(expected, report.TotalTokens),
            () => Assert.Equal(expected, report.ByDay.Sum(day => day.TotalTokens)),
            () => Assert.Equal(expected, report.ByModel.Sum(model => model.TotalTokens)),
            () => Assert.Equal(expected, report.ByOperation.Sum(operation => operation.TotalTokens)),
            () => Assert.Equal(expected, report.ByUser.Sum(user => user.TotalTokens)));
    }

    [ExcludeFromCodeCoverage]
    private sealed class BeforeSecondRead(Func<CancellationToken, Task> insert) : DbCommandInterceptor {
        private int _reads;

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command,
            CommandEventData eventData,
            InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            if (command.CommandText.Contains("AiUsages", StringComparison.Ordinal) && ++_reads == 2) {
                await insert(cancellationToken);
            }
            return result;
        }
    }
}
