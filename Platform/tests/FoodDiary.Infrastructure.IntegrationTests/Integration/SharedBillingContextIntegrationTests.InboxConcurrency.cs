using System.Text.Json;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class SharedBillingContextIntegrationTests {
    [RequiresDockerTheory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task PaddleBindingAppears_StaleWorkerCannotReplayEffectsOrOverwriteCompletionAsync(bool delayFailure) {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        CancellationToken token = timeout.Token;
        await using FoodDiaryDbContext observer = await databaseFixture.CreateDbContextAsync();
        var user = User.Create("paddle-inbox-race@example.com", "hash");
        var model = new BillingWebhookEventModel("evt_race", "transaction.completed", "ctm_race",
            ExternalSubscriptionId: null, ExternalPaymentMethodId: null, ExternalPriceId: null, Plan: null,
            Status: "completed", CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null, CancelAtPeriodEnd: false,
            CanceledAtUtc: null, TrialStartUtc: null, TrialEndUtc: null, Amount: 12m, Currency: "USD",
            ProviderMetadataJson: null, UserId: null, ExternalPaymentId: "txn_race", UpdatesSubscription: false);
        var inbox = BillingWebhookEvent.CreateReceived(BillingProviderNames.Paddle, model.EventId, model.EventType,
            externalObjectId: null, DateTime.UtcNow, "{}", JsonSerializer.Serialize(model));
        observer.Users.Add(user);
        observer.BillingWebhookEvents.Add(inbox);
        await observer.SaveChangesAsync(token);
        string connection = observer.Database.GetConnectionString()!;
        await using FoodDiaryDbContext staleDb = databaseFixture.CreateDbContext(connection);
        await using FoodDiaryDbContext winnerDb = databaseFixture.CreateDbContext(connection);
        await staleDb.Database.OpenConnectionAsync(token);
        int stalePid = ((NpgsqlConnection)staleDb.Database.GetDbConnection()).ProcessID;
        await using ServiceProvider stale = CreateProvider(staleDb);
        await using ServiceProvider winner = CreateProvider(winnerDb);
        var command = new ProcessQueuedBillingWebhookCommand(inbox.Id);
        IBillingWebhookEventWriteRepository events = stale.GetRequiredService<IBillingWebhookEventWriteRepository>();
        await Assert.ThrowsAsync<InvalidOperationException>(() => events.GetByIdForUpdateAsync(inbox.TypedId, token));

        // Delay either the business transaction or the separate error write after it chose the fallback key.
        var delayed = new PausedInboxRunner(stale.GetRequiredService<IBillingTransactionRunner>(), beforeTransaction: true);
        var completing = new PausedInboxRunner(winner.GetRequiredService<IBillingTransactionRunner>(), beforeTransaction: false);
        ISender staleUsers = WorkflowUsers(user);
        Task<Result> late = InboxHandler(stale, staleUsers, delayed, delayFailure).Handle(command, token);
        string fallbackKey = await delayed.WaitForPauseAsync(late, token);
        observer.BillingPayments.Add(BillingPayment.Create(user.Id, billingSubscriptionId: (Guid?)null,
            BillingProviderNames.Paddle, "txn_race", "ctm_race", externalSubscriptionId: null, externalPaymentMethodId: null,
            externalPriceId: null, plan: null, status: "pending", kind: "payment", amount: 12m, currency: "USD",
            currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        await observer.SaveChangesAsync(token);

        Task<Result> first = InboxHandler(winner, WorkflowUsers(user), completing, delayFailure: false).Handle(command, token);
        try {
            string userKey = await completing.WaitForPauseAsync(first, token);
            Assert.NotEqual(fallbackKey, userKey, StringComparer.Ordinal);
            delayed.Continue();
            // Wait for real PostgreSQL contention, not a scheduling delay. Without the row lock the
            // stale worker can enter the business callback or stage a failure before the winner commits.
            while (!await observer.Database.SqlQuery<bool>(
                       $"SELECT cardinality(pg_blocking_pids({stalePid})) > 0 AS \"Value\"").SingleAsync(token)) {
                Assert.False(late.IsCompleted, "The stale worker did not wait for the inbox row.");
                await Task.Delay(10, token);
            }
        } finally {
            delayed.Continue();
            completing.Continue();
            await Task.WhenAll(first, late);
        }
        Assert.True((await first).IsSuccess);
        Assert.True((await late).IsSuccess);
        Assert.Empty(staleUsers.ReceivedCalls());
        BillingWebhookEvent stored = await observer.BillingWebhookEvents.AsNoTracking().SingleAsync(token);
        Assert.Equal(BillingWebhookEvent.ProcessedStatus, stored.Status);
        Assert.Equal(0, stored.AttemptCount);
        Assert.Null(stored.NextAttemptAtUtc);
        Assert.Null(stored.ParsedEventJson);
        Assert.Equal(model.EventId, (await observer.BillingPayments.AsNoTracking().SingleAsync(token)).WebhookEventId);
    }

    private static ProcessQueuedBillingWebhookCommandHandler InboxHandler(ServiceProvider provider, ISender users,
        IBillingTransactionRunner paused, bool delayFailure) {
        var resolver = new BillingWebhookContextResolver(provider.GetRequiredService<IBillingSubscriptionWriteRepository>(),
            users, provider.GetRequiredService<IBillingPaymentWriteRepository>());
        IBillingTransactionRunner runner = provider.GetRequiredService<IBillingTransactionRunner>();
        return new ProcessQueuedBillingWebhookCommandHandler(provider.GetRequiredService<IBillingWebhookEventWriteRepository>(),
            delayFailure ? paused : runner, WorkflowProcessor(provider, users, Substitute.For<ISender>(), delayFailure ? runner : paused),
            TimeProvider.System, resolver);
    }

    [ExcludeFromCodeCoverage]
    private sealed class PausedInboxRunner(IBillingTransactionRunner inner, bool beforeTransaction) : IBillingTransactionRunner {
        private readonly TaskCompletionSource<string> _paused = new(TaskCreationOptions.RunContinuationsAsynchronously);
        private readonly TaskCompletionSource _release = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public void Continue() => _release.TrySetResult();

        public async Task<string> WaitForPauseAsync(Task<Result> processing, CancellationToken token) {
            if (await Task.WhenAny(processing, _paused.Task.WaitAsync(token)) == processing) {
                Assert.Fail($"Worker finished without reaching the expected transaction. Success: {(await processing).IsSuccess}.");
            }
            return await _paused.Task.WaitAsync(token);
        }

        public Task ExecuteAsync(Func<CancellationToken, Task> operation, CancellationToken cancellationToken = default) =>
            inner.ExecuteAsync(operation, cancellationToken);

        public async Task ExecuteSerializedAsync(string serializationKey, Func<CancellationToken, Task> operation,
            CancellationToken cancellationToken = default) {
            if (beforeTransaction) {
                _paused.TrySetResult(serializationKey);
                await _release.Task.WaitAsync(cancellationToken);
            }
            await inner.ExecuteSerializedAsync(serializationKey, async ct => {
                await operation(ct);
                if (!beforeTransaction) {
                    _paused.TrySetResult(serializationKey);
                    await _release.Task.WaitAsync(ct);
                }
            }, cancellationToken);
        }
    }
}
