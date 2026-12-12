using System.Globalization;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

[Collection(PostgresDatabaseCollection.Name)]
[ExcludeFromCodeCoverage]
public sealed class BillingQueueRetryTests(PostgresDatabaseFixture databaseFixture) {
    private static readonly DateTime Now = new(2026, 11, 8, 12, 0, 0, DateTimeKind.Utc);

    [RequiresDockerFact]
    public async Task DeferredFirstHundred_LeaveNextMinuteForLaterCancellationsInBothQueues() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        BillingCancellation[] rows = await SeedCancellationsAsync(context, count: 102);
        await context.Database.OpenConnectionAsync();
        var clock = new QueueClock();
        BillingCancellationRepository queue = CreateQueue(context, clock);
        IReadOnlyList<BillingCancellationEmailCandidateModel> emails =
            await queue.GetPendingConfirmationsAsync(200, CancellationToken.None);
        IReadOnlyList<BillingCancellationTelegramCandidateModel> telegram =
            await queue.GetPendingTelegramConfirmationsAsync(200, CancellationToken.None);
        Assert.Equal(100, emails.Count);
        Assert.Equal(100, telegram.Count);
        foreach (BillingCancellationEmailCandidateModel candidate in emails) {
            await queue.DeferEmailAsync(candidate, Now, CancellationToken.None);
        }
        foreach (BillingCancellationTelegramCandidateModel candidate in telegram) {
            await queue.DeferTelegramAsync(candidate, Now, rejected: false, CancellationToken.None);
        }

        clock.NowUtc = Now.AddMinutes(1);
        Assert.Equal(rows.Skip(100).Select(row => row.TypedId),
            (await queue.GetPendingConfirmationsAsync(100, CancellationToken.None)).Select(candidate => candidate.Id));
        Assert.Equal(rows.Skip(100).Select(row => row.TypedId),
            (await queue.GetPendingTelegramConfirmationsAsync(100, CancellationToken.None)).Select(candidate => candidate.Id));
        Assert.Null(await queue.GetTelegramConfirmationAsync(rows[0].TypedId, rows[0].UserId, CancellationToken.None));
        clock.NowUtc = Now.AddMinutes(2);
        Assert.Equal(emails[0] with { AttemptCount = 1 }, Assert.Single(await queue.GetPendingConfirmationsAsync(1, CancellationToken.None)));
        Assert.Equal(telegram[0] with { AttemptCount = 1 }, Assert.Single(await queue.GetPendingTelegramConfirmationsAsync(1, CancellationToken.None)));
    }

    [RequiresDockerFact]
    public async Task TenthFailure_RemainsVisibleAndTerminalAcrossContextsForAllThreeQueues() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        BillingCancellation row = Assert.Single(await SeedCancellationsAsync(context, count: 1));
        string connection = context.Database.GetConnectionString()!;
        await context.Database.OpenConnectionAsync();
        var clock = new QueueClock();
        BillingCancellationRepository queue = CreateQueue(context, clock);
        var inbox = new BillingWebhookEventRepository(context.BillingWebhookEvents, clock);
        BillingWebhookEvent webhook = CreateWebhook("failed", Now);
        context.BillingWebhookEvents.Add(webhook);
        await context.SaveChangesAsync();
        for (int attempt = 0; attempt < 10; attempt++) {
            DateTime now = clock.NowUtc;
            BillingCancellationEmailCandidateModel email =
                Assert.Single(await queue.GetPendingConfirmationsAsync(100, CancellationToken.None));
            BillingCancellationTelegramCandidateModel telegram =
                Assert.Single(await queue.GetPendingTelegramConfirmationsAsync(100, CancellationToken.None));
            Assert.Equal(attempt, email.AttemptCount);
            Assert.Equal(attempt, telegram.AttemptCount);
            await queue.DeferEmailAsync(email, now, CancellationToken.None);
            await queue.StartTelegramDispatchAsync(telegram, now, CancellationToken.None);
            await queue.DeferTelegramAsync(telegram, now, rejected: true, CancellationToken.None);
            // A stale worker must not consume the next retry.
            await queue.DeferEmailAsync(email, now, CancellationToken.None);
            await queue.DeferTelegramAsync(telegram, now, rejected: true, CancellationToken.None);
            BillingWebhookEvent due = Assert.Single(await inbox.GetPendingAsync(100, CancellationToken.None));
            BillingWebhookEvent current = (await inbox.GetByIdAsync(due.TypedId, CancellationToken.None))!;
            current.MarkFailed(now, "temporary failure");
            await context.SaveChangesAsync();
            Assert.Empty(await inbox.GetPendingAsync(100, CancellationToken.None));
            clock.NowUtc = now.AddHours(1);
        }

        clock.NowUtc = Now.AddYears(1);
        await using FoodDiaryDbContext verification = databaseFixture.CreateDbContext(connection);
        BillingCancellationRepository restarted = CreateQueue(verification, clock);
        BillingCancellation stored = await verification.BillingCancellations.AsNoTracking().SingleAsync();
        BillingWebhookEvent storedEvent = await verification.BillingWebhookEvents.AsNoTracking().SingleAsync();
        Assert.Multiple(
            () => Assert.Equal(10, stored.ConfirmationEmailAttemptCount),
            () => Assert.Null(stored.ConfirmationEmailNextAttemptAtUtc),
            () => Assert.Equal(10, stored.ConfirmationTelegramAttemptCount),
            () => Assert.Null(stored.ConfirmationTelegramNextAttemptAtUtc),
            () => Assert.Null(stored.ConfirmationTelegramDispatchStartedAtUtc),
            () => Assert.Equal(10, storedEvent.AttemptCount),
            () => Assert.Null(storedEvent.NextAttemptAtUtc));
        Assert.Empty(await restarted.GetPendingConfirmationsAsync(100, CancellationToken.None));
        Assert.Empty(await restarted.GetPendingTelegramConfirmationsAsync(100, CancellationToken.None));
        Assert.Null(await restarted.GetTelegramConfirmationAsync(row.TypedId, row.UserId, CancellationToken.None));
        await Assert.ThrowsAsync<InvalidOperationException>(() => restarted.StartTelegramDispatchAsync(
            new BillingCancellationTelegramCandidateModel(row.TypedId, row.UserId, 10), clock.NowUtc, CancellationToken.None));
        BillingWebhookEvent healthy = CreateWebhook("healthy", clock.NowUtc);
        verification.BillingWebhookEvents.Add(healthy);
        await verification.SaveChangesAsync();
        var restartedInbox = new BillingWebhookEventRepository(verification.BillingWebhookEvents, clock);
        Assert.Equal(healthy.Id, Assert.Single(await restartedInbox.GetPendingAsync(1, CancellationToken.None)).Id);
    }

    [RequiresDockerFact]
    public async Task CompetingDispatch_OnlyOneClaimsTelegramAndUncertainOutcomeDoesNotBlockEmail() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        BillingCancellation row = Assert.Single(await SeedCancellationsAsync(context, count: 1));
        var clock = new QueueClock();
        BillingCancellationRepository queue = CreateQueue(context, clock);
        BillingCancellationTelegramCandidateModel candidate =
            Assert.Single(await queue.GetPendingTelegramConfirmationsAsync(100, CancellationToken.None));
        string connection = context.Database.GetConnectionString()!;
        await using FoodDiaryDbContext competitor = databaseFixture.CreateDbContext(connection);
        BillingCancellationRepository concurrent = CreateQueue(competitor, clock);
        Assert.Equal(candidate, Assert.Single(await concurrent.GetPendingTelegramConfirmationsAsync(100, CancellationToken.None)));
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        Exception?[] claims = await Task.WhenAll(
            Record.ExceptionAsync(() => queue.StartTelegramDispatchAsync(candidate, Now, timeout.Token)),
            Record.ExceptionAsync(() => concurrent.StartTelegramDispatchAsync(candidate, Now, timeout.Token)));
        Assert.Single(claims, error => error is null);
        Assert.Single(claims, error => error is InvalidOperationException);

        await queue.DeferTelegramAsync(candidate, Now, rejected: false, timeout.Token);
        clock.NowUtc = Now.AddDays(7);
        await using FoodDiaryDbContext verification = databaseFixture.CreateDbContext(connection);
        BillingCancellationRepository restarted = CreateQueue(verification, clock);
        Assert.Empty(await restarted.GetPendingTelegramConfirmationsAsync(100, timeout.Token));
        Assert.Null(await restarted.GetTelegramConfirmationAsync(row.TypedId, row.UserId, timeout.Token));
        Assert.Equal(row.TypedId, Assert.Single(await restarted.GetPendingConfirmationsAsync(100, timeout.Token)).Id);
        BillingCancellation stored = await verification.BillingCancellations.SingleAsync(timeout.Token);
        stored.MarkConfirmationEmailHandled(clock.NowUtc);
        await verification.SaveChangesAsync(timeout.Token);
        await verification.Entry(stored).ReloadAsync(timeout.Token);
        Assert.Multiple(
            () => Assert.Equal(Now, stored.ConfirmationTelegramDispatchStartedAtUtc),
            () => Assert.Null(stored.ConfirmationTelegramHandledAtUtc),
            () => Assert.Equal(clock.NowUtc, stored.ConfirmationEmailHandledAtUtc));
    }

    private static BillingWebhookEvent CreateWebhook(string id, DateTime received) =>
        BillingWebhookEvent.CreateReceived(BillingProviderNames.Paddle, id, "payment.failed", externalObjectId: null, received, "{}", "{}");

    private static BillingCancellationRepository CreateQueue(FoodDiaryDbContext context, QueueClock clock) =>
        new(context.BillingCancellations, _ => Task.CompletedTask, clock);

    private static async Task<BillingCancellation[]> SeedCancellationsAsync(FoodDiaryDbContext context, int count) {
        var user = User.Create($"queue-{Guid.NewGuid():N}@example.test", "hash");
        context.Users.Add(user);
        BillingCancellation[] rows = [.. Enumerable.Range(0, count).Select(i => {
            var subscription = BillingSubscription.CreatePending(user.Id, BillingProviderNames.TelegramStars, "customer", "price", "monthly");
            DateTime requested = Now.AddMinutes(i - count);
            subscription.ApplyProviderSnapshot(BillingProviderNames.TelegramStars, "queue-" + i.ToString(CultureInfo.InvariantCulture), externalPaymentMethodId: null,
                "price", "monthly", "active", requested, Now.AddDays(30), cancelAtPeriodEnd: true,
                canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "cancel", requested, webhookOccurredAtUtc: requested);
            return BillingCancellation.Create(subscription, "telegram", requested, Now.AddDays(30));
        })];
        context.BillingCancellations.AddRange(rows);
        await context.SaveChangesAsync();
        return rows;
    }

    [ExcludeFromCodeCoverage]
    private sealed class QueueClock : TimeProvider {
        public DateTime NowUtc { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => new(NowUtc);
    }
}
