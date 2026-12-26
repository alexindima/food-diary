using System.Data;
using System.Data.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Ai.Infrastructure;
using FoodDiary.Modules.AiPromptTemplates.Contracts.Queries.ResolveAiPrompt;
using FoodDiary.Modules.Users.Infrastructure;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection.Extensions;
using FoodDiary.Persistence.Runtime;
using FoodDiary.Persistence.Runtime.Persistence;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Text.Json;
using FoodDiary.Domain.Primitives;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Application.Abstractions.Common;
using FoodDiary.Modules.Ai.Application.Abstractions.Models;
using FoodDiary.Modules.Ai.Application.Queries.GetUserAiUsageSummary;
using FoodDiary.Modules.Ai.Application.Services;
using FoodDiary.Modules.Ai.Domain.ValueObjects;
using FoodDiary.Modules.Ai.Infrastructure.Persistence;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Options;
using FoodDiary.Modules.Ai.Infrastructure.Providers.Services.OpenAi;
using FoodDiary.Modules.Ai.PersistenceModel;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.ReadModel.Composition.Ai;
using FoodDiary.Results;
using FoodDiary.Testing.Assertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class AiQuotaAccountingIntegrationTests(PostgresDatabaseFixture databaseFixture) {
    [RequiresDockerTheory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public async Task ReserveAcrossMonthBoundary_ChargesOnlyTheReservedWindow(bool openNextPeriodFirst, bool crossBeforeInsert) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime january = new(2027, 1, 1, 0, 0, 0, DateTimeKind.Utc);
        DateTime december = january.AddMonths(-1);
        var clock = new Clock(january.AddSeconds(-1));
        using IDisposable time = DomainTime.Override(clock);
        (User user, DbContextOptions<AiDbContext> options) = await CreateAccountAsync(context);
        var repository = new AiQuotaRepository(options, clock);
        var first = new AiQuotaReservationRequest(new string('a', 64), user.Id, december, "nutrition",
            100, 50, 100, 50, january.AddMinutes(15), ReservedAtUtc: clock.Now);
        if (crossBeforeInsert) {
            clock.Now = january;
        }
        Assert.Equal(AiQuotaReservationStatus.Acquired, await repository.ReserveAsync(first));

        clock.Now = january;
        AiQuotaReservationRequest next = first with { RequestId = new string('b', 64), PeriodStartUtc = january, ReservedAtUtc = january };
        var usage = new AiQuotaUsage(first.Operation, "model", AiTokenUsage.FromCounts(100, 50, 150));
        if (openNextPeriodFirst) {
            Assert.Equal(AiQuotaReservationStatus.Acquired, await repository.ReserveAsync(next));
        }
        await repository.ReconcileAsync(first.RequestId, usage);
        if (!openNextPeriodFirst) {
            Assert.Equal(AiQuotaReservationStatus.Acquired, await repository.ReserveAsync(next));
        }
        await repository.ReconcileAsync(next.RequestId, usage);
        await repository.ReconcileAsync(first.RequestId, usage);

        var query = new AiUsageQuery(context);
        AiUsageTotals prior = await query.GetUserTotalsAsync(user.Id, december, january, isTrial: false);
        AiUsageTotals current = await query.GetUserTotalsAsync(user.Id, january, january.AddMonths(1), isTrial: false);
        await using var check = new AiDbContext(options);
        List<AiQuotaPeriod> periods = await check.AiQuotaPeriods.AsNoTracking().Where(x => x.UserId == user.Id).ToListAsync();
        Assert.Multiple(
            () => Assert.Equal(new AiUsageTotals(100, 50), prior),
            () => Assert.Equal(prior, current),
            () => Assert.Equal(2, periods.Count),
            () => Assert.All(periods, period => Assert.Equal((100L, 50L), (period.ConsumedInputTokens, period.ConsumedOutputTokens))));
    }

    [RequiresDockerFact]
    public async Task InvalidOutput_WithKnownUsage_IsChargedOnceAndUnusedQuotaRemainsAvailable() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(new DateTime(2027, 2, 12, 11, 0, 0, DateTimeKind.Utc));
        using IDisposable time = DomainTime.Override(clock);
        (User user, DbContextOptions<AiDbContext> options) = await CreateAccountAsync(context);
        var repository = new AiQuotaRepository(options, clock);
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserAiProfileModel(user.Id, "en", 5000, 4200, HasAcceptedAiConsent: true, HasAssignedPremium: true)));
        ISender prompts = Substitute.For<ISender>();
        prompts.Send(new ResolveAiPromptQuery("text-parse", "en"), Arg.Any<CancellationToken>()).Returns("prompt");
        using var transport = new MeteredResponses();
        using var http = new HttpClient(transport);
        var client = new OpenAiFoodClient(http, Options.Create(new OpenAiOptions { ApiKey = "offline", MaxOutputTokens = 4096 }),
            NullLogger<OpenAiFoodClient>.Instance);
        var service = new OpenAiFoodService(client, repository, profiles, clock, prompts);
        await using ServiceProvider provider = CreateSnapshotProvider(context);
        await using AiDbContext reader = context.CreateModuleContext<AiDbContext>(scopedOptions => new AiDbContext(scopedOptions));
        var summary = new GetUserAiUsageSummaryQueryHandler(profiles, new AiUsageQuery(context), new AiQuotaBalanceQuery(reader),
            provider.GetRequiredService<IReadSnapshotExecutor>(), clock);

        ResultAssert.Failure(await service.ParseFoodTextAsync("apple", user.Id, new string('a', 64), CancellationToken.None), "Ai.InvalidResponse");
        clock.Now = clock.Now.AddMinutes(16);
        UserAiUsageModel afterError = ResultAssert.Success(await summary.Handle(new GetUserAiUsageSummaryQuery(user.Id.Value), CancellationToken.None));
        ResultAssert.Success(await service.ParseFoodTextAsync("bread", user.Id, new string('b', 64), CancellationToken.None));
        UserAiUsageModel afterRetry = ResultAssert.Success(await summary.Handle(new GetUserAiUsageSummaryQuery(user.Id.Value), CancellationToken.None));

        await using var check = new AiDbContext(options);
        AiQuotaPeriod period = await check.AiQuotaPeriods.AsNoTracking().SingleAsync(x => x.UserId == user.Id);
        Assert.Multiple(
            () => Assert.Equal(2, transport.Calls),
            () => Assert.Equal((150L, 64L), (afterError.InputUsed, afterError.OutputUsed)),
            () => Assert.Equal((300L, 128L), (afterRetry.InputUsed, afterRetry.OutputUsed)),
            () => Assert.Equal(afterRetry.OutputUsed, period.ConsumedOutputTokens),
            () => Assert.Equal(0, period.ReservedOutputTokens));
    }

    [RequiresDockerFact]
    public async Task Usage_DistinguishesMissingCountersFromIdenticalRealCountersAndCorrectsTheOriginalEntry() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(new DateTime(2027, 2, 12, 11, 0, 0, DateTimeKind.Utc));
        using IDisposable time = DomainTime.Override(clock);
        (User user, DbContextOptions<AiDbContext> options) = await CreateAccountAsync(context);
        var repository = new AiQuotaRepository(options, clock);
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserAiProfileModel(user.Id, "en", 5000, 9000, HasAcceptedAiConsent: true, HasAssignedPremium: true)));
        ISender prompts = Substitute.For<ISender>();
        prompts.Send(new ResolveAiPromptQuery("text-parse", "en"), Arg.Any<CancellationToken>()).Returns("prompt");
        using var transport = new MeteredResponses(compareEstimates: true);
        using var http = new HttpClient(transport);
        var client = new OpenAiFoodClient(http, Options.Create(new OpenAiOptions { ApiKey = "offline", MaxOutputTokens = 4096 }),
            NullLogger<OpenAiFoodClient>.Instance);
        var service = new OpenAiFoodService(client, repository, profiles, clock, prompts);
        await using ServiceProvider provider = CreateSnapshotProvider(context);
        await using AiDbContext reader = context.CreateModuleContext<AiDbContext>(scopedOptions => new AiDbContext(scopedOptions));
        var summary = new GetUserAiUsageSummaryQueryHandler(profiles, new AiUsageQuery(context), new AiQuotaBalanceQuery(reader),
            provider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var query = new GetUserAiUsageSummaryQuery(user.Id.Value);

        string estimatedRequest = new('a', 64);
        ResultAssert.Success(await service.ParseFoodTextAsync("apple", user.Id, estimatedRequest, CancellationToken.None));
        ResultAssert.Success(await service.ParseFoodTextAsync("bread", user.Id, new string('b', 64), CancellationToken.None));
        UserAiUsageModel before = ResultAssert.Success(await summary.Handle(query, CancellationToken.None));
        var actual = new AiQuotaUsage("text-parse", "model", AiTokenUsage.FromCounts(100, 40, 140));
        await repository.ReconcileAsync(estimatedRequest, actual);
        await repository.ReconcileAsync(estimatedRequest, actual);
        UserAiUsageModel after = ResultAssert.Success(await summary.Handle(query, CancellationToken.None));
        AiUsageTotals report = await new AiUsageQuery(context).GetUserTotalsAsync(
            user.Id, clock.Now.Date, clock.Now.Date.AddDays(1), isTrial: false);
        Assert.Multiple(
            () => Assert.Equal((150L, 4096L), (before.InputEstimated, before.OutputEstimated)),
            () => Assert.Equal((150L, 4096L), (before.InputUsed, before.OutputUsed)),
            () => Assert.Equal((4700L, 808L), (before.InputRemaining, before.OutputRemaining)),
            () => Assert.Equal((0L, 0L), (after.InputEstimated, after.OutputEstimated)),
            () => Assert.Equal((250L, 4136L), (after.InputUsed, after.OutputUsed)),
            () => Assert.Equal(new AiUsageTotals(250, 4136), report));
    }

    [RequiresDockerTheory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Usage_SeparatesHoldsEstimatesAndSettledTokensAcrossExpiry(bool trial) {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var clock = new Clock(new DateTime(2027, 2, 12, 11, 0, 0, DateTimeKind.Utc));
        using IDisposable time = DomainTime.Override(clock);
        (User user, DbContextOptions<AiDbContext> options) = await CreateAccountAsync(context);
        var ledger = new AiQuotaRepository(options, clock);
        DateTime start = trial ? clock.Now.AddDays(-1) : new DateTime(2027, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        var reservation = new AiQuotaReservationRequest(new string('a', 64), user.Id,
            trial ? AiQuotaReservationRequest.TrialPeriodKeyUtc : start, "vision", 100, 50, 100, 50,
            clock.Now.AddMinutes(15), TrialStartedAtUtc: trial ? start : null);
        IUserAiProfileReadService profiles = Substitute.For<IUserAiProfileReadService>();
        profiles.GetAiProfileAsync(user.Id, Arg.Any<CancellationToken>()).Returns(Result.Success(
            new UserAiProfileModel(user.Id, "en", 100, 50, HasAcceptedAiConsent: true, HasAssignedPremium: !trial,
                PremiumTrialStartedAtUtc: trial ? start : null, PremiumTrialEndsAtUtc: trial ? start.AddDays(7) : null)));
        await using ServiceProvider provider = CreateSnapshotProvider(context);
        await using AiDbContext reader = context.CreateModuleContext<AiDbContext>(scopedOptions => new AiDbContext(scopedOptions));
        var handler = new GetUserAiUsageSummaryQueryHandler(profiles, new AiUsageQuery(context), new AiQuotaBalanceQuery(reader),
            provider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var request = new GetUserAiUsageSummaryQuery(user.Id.Value);
        Assert.Equal(AiQuotaReservationStatus.Acquired, await ledger.ReserveAsync(reservation));
        UserAiUsageModel held = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));
        clock.Now = reservation.ExpiresOnUtc;
        UserAiUsageModel onExpiry = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));
        Assert.Equal(AiQuotaReservationStatus.QuotaExceeded, await ledger.ReserveAsync(reservation with {
            RequestId = new string('b', 64),
            InputTokens = 1,
            OutputTokens = 1,
            ExpiresOnUtc = clock.Now.AddMinutes(15),
        }));
        UserAiUsageModel expired = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));
        var usage = new AiQuotaUsage("vision", "model", AiTokenUsage.FromCounts(10, 20, 30));
        await ledger.ReconcileAsync(reservation.RequestId, usage);
        await ledger.ReconcileAsync(reservation.RequestId, usage);
        UserAiUsageModel settled = ResultAssert.Success(await handler.Handle(request, CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal((100L, 50L), (held.InputReserved, held.OutputReserved)),
            () => Assert.Equal((0L, 0L), (held.InputRemaining, held.OutputRemaining)),
            () => Assert.Equal((0L, 0L), (held.InputEstimated, held.OutputEstimated)),
            () => Assert.Equal(expired, onExpiry),
            () => Assert.Equal((0L, 0L), (expired.InputReserved, expired.OutputReserved)),
            () => Assert.Equal((100L, 50L), (expired.InputEstimated, expired.OutputEstimated)),
            () => Assert.Equal((0L, 0L), (expired.InputUsed, expired.OutputUsed)),
            () => Assert.Equal((0L, 0L), (expired.InputRemaining, expired.OutputRemaining)),
            () => Assert.Equal((0L, 0L), (settled.InputEstimated, settled.OutputEstimated)),
            () => Assert.Equal((10L, 20L), (settled.InputUsed, settled.OutputUsed)),
            () => Assert.Equal((90L, 30L), (settled.InputRemaining, settled.OutputRemaining)));
    }

    [RequiresDockerFact]
    public async Task Usage_UsesOneBoundedSnapshotWhenTheFirstReservationArrivesAfterProfileRead() {
        await using FoodDiaryDbContext seed = await databaseFixture.CreateDbContextAsync();
        string connection = seed.Database.GetConnectionString()!;
        var start = new DateTime(2027, 2, 1, 0, 0, 0, DateTimeKind.Utc);
        var clock = new Clock(start.AddDays(1));
        using IDisposable time = DomainTime.Override(clock);
        (User user, DbContextOptions<AiDbContext> options) = await CreateAccountAsync(seed);
        var ledger = new AiQuotaRepository(options, clock);
        var reservation = new AiQuotaReservationRequest(new string('c', 64), user.Id, start, "vision",
            100, 50, 100, 50, clock.Now.AddMinutes(15));
        var reads = new SnapshotReads(async token =>
            Assert.Equal(AiQuotaReservationStatus.Acquired, await ledger.ReserveAsync(reservation, token)));
        var services = new ServiceCollection();
        services.AddInfrastructure(new ConfigurationBuilder().AddInMemoryCollection(
            new Dictionary<string, string?>(StringComparer.Ordinal) { ["ConnectionStrings:DefaultConnection"] = connection }).Build());
        services.AddUsersPersistence().AddAiPersistence();
        services.ConfigureDbContext<SharedPersistenceDbContext>(builder => builder.AddInterceptors(reads));
        services.Replace(ServiceDescriptor.Singleton(Substitute.For<IDomainEventPublisher>()));
        await using ServiceProvider provider = services.BuildServiceProvider(new ServiceProviderOptions { ValidateScopes = true });
        await using AsyncServiceScope scope = provider.CreateAsyncScope();
        var handler = new GetUserAiUsageSummaryQueryHandler(
            scope.ServiceProvider.GetRequiredService<IUserAiProfileReadService>(),
            new AiUsageQuery(scope.ServiceProvider.GetRequiredService<ICompositionReadContext>()),
            scope.ServiceProvider.GetRequiredService<IAiQuotaBalanceQuery>(),
            scope.ServiceProvider.GetRequiredService<IReadSnapshotExecutor>(), clock);
        var query = new GetUserAiUsageSummaryQuery(user.Id.Value);

        UserAiUsageModel before = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(0, before.InputReserved);
        Assert.Equal(3, reads.Count);
        reads.Reset();

        UserAiUsageModel after = ResultAssert.Success(await handler.Handle(query, CancellationToken.None));
        Assert.Equal(100, after.InputReserved);
        Assert.Equal(2, reads.Count);
    }

    [ExcludeFromCodeCoverage]
    private sealed class SnapshotReads(Func<CancellationToken, Task> onFirstBalanceRead) : DbCommandInterceptor {
        private DbTransaction? _transaction;
        private bool _inserted;
        public int Count { get; private set; }

        public void Reset() {
            Count = 0;
            _transaction = null;
        }

        public override async ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
            DbCommand command, CommandEventData eventData, InterceptionResult<DbDataReader> result,
            CancellationToken cancellationToken = default) {
            Assert.NotNull(command.Transaction);
            Assert.Equal(IsolationLevel.RepeatableRead, command.Transaction.IsolationLevel);
            _transaction ??= command.Transaction;
            Assert.Same(_transaction, command.Transaction);
            Count++;
            if (!_inserted && command.CommandText.Contains("AiQuotaPeriods", StringComparison.Ordinal)) {
                Assert.Equal(2, Count);
                _inserted = true;
                await onFirstBalanceRead(cancellationToken);
            }
            return result;
        }
    }

    private static ServiceProvider CreateSnapshotProvider(FoodDiaryDbContext context) {
        var services = new ServiceCollection();
        services.AddPersistenceRuntime(new ConfigurationBuilder().Build());
        services.AddSingleton<SharedPersistenceDbContext>(context);
        return services.BuildServiceProvider();
    }

    private static async Task<(User User, DbContextOptions<AiDbContext> Options)> CreateAccountAsync(FoodDiaryDbContext context) {
        DbContextOptions<AiDbContext> options = new DbContextOptionsBuilder<AiDbContext>()
            .UseNpgsql(context.Database.GetDbConnection().ConnectionString).Options;
        var user = User.Create($"ai-quota-{Guid.NewGuid():N}@example.com", "hash");
        context.Users.Add(user);
        await context.SaveChangesAsync();
        return (user, options);
    }

    [ExcludeFromCodeCoverage]
    private sealed class Clock(DateTime now) : TimeProvider {
        public DateTime Now { get; set; } = now;
        public override DateTimeOffset GetUtcNow() => new(Now);
    }

    [ExcludeFromCodeCoverage]
    private sealed class MeteredResponses(bool compareEstimates = false) : HttpMessageHandler {
        public int Calls { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) {
            if (request.RequestUri!.AbsolutePath.EndsWith("/input_tokens", StringComparison.Ordinal)) {
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("""{"input_tokens":150}""") });
            }
            Calls++;
            string text = Calls == 1 && !compareEstimates ? "{}" : """{"items":[]}""";
            int outputTokens = compareEstimates ? 4096 : 64;
            string body = JsonSerializer.Serialize(new {
                output = new[] { new { content = new[] { new { type = "output_text", text } } } },
                usage = compareEstimates && Calls == 1 ? null : new { input_tokens = 150, output_tokens = outputTokens, total_tokens = 150 + outputTokens },
            });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body) });
        }
    }
}
