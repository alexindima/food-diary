using FoodDiary.Application.Contracts.Common.Abstractions.Events;
using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Infrastructure.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Persistence.Runtime.Persistence;
using FoodDiary.Persistence.Runtime.Persistence.Shared;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;

namespace FoodDiary.Infrastructure.IntegrationTests.Integration;

public sealed partial class PersistenceRepositoryCoverageIntegrationTests {
    [RequiresDockerFact]
    public async Task BillingSubscription_LooksUpExternalIdsAndFindsExpiredPeriodsForRenewal() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        DateTime now = DateTime.UtcNow;
        var subscriptionRepository = new BillingSubscriptionRepository(context.BillingSubscriptions, context.BillingPayments);
        BillingSubscription subscription = await AddRenewableSubscriptionAsync(context, subscriptionRepository, userId, now);

        Assert.NotNull(await subscriptionRepository.GetByUserIdAsync(userId));
        Assert.NotNull(await subscriptionRepository.GetByExternalCustomerIdAsync(BillingProviderNames.Stripe, "cus_test"));
        Assert.NotNull(await subscriptionRepository.GetByExternalSubscriptionIdAsync(BillingProviderNames.Stripe, "sub_test"));
        Assert.NotNull(await subscriptionRepository.GetByExternalPaymentMethodIdAsync(BillingProviderNames.Stripe, "pm_test"));
        Assert.Single(await subscriptionRepository.GetDueForRenewalAsync(BillingProviderNames.Stripe, now, limit: 10));

        subscription.MarkPremiumRoleManagedByBilling(value: true, changedAtUtc: now);
        await subscriptionRepository.UpdateAsync(subscription);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        BillingSubscription? refreshed = await subscriptionRepository.GetByUserIdAsync(userId);
        Assert.NotNull(refreshed);
        Assert.True(refreshed.PremiumRoleManagedByBilling);
    }

    [RequiresDockerFact]
    public async Task DuplicatePayment_ClearsTrackingAndAllowsTheInboxEventToBeProcessed() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        UserId userId = await AddUserAsync(context);
        DateTime now = DateTime.UtcNow;
        var subscriptionRepository = new BillingSubscriptionRepository(context.BillingSubscriptions, context.BillingPayments);
        BillingSubscription subscription = await AddRenewableSubscriptionAsync(context, subscriptionRepository, userId, now);
        subscription.MarkPremiumRoleManagedByBilling(value: true, changedAtUtc: now);
        await subscriptionRepository.UpdateAsync(subscription);
        await context.SaveChangesAsync();
        Guid subscriptionId = subscription.Id;

        var paymentRepository = new BillingPaymentRepository(context.BillingPayments);
        BillingPayment payment = CreateBillingPayment(userId, subscriptionId, "pay_test", "evt_pay", now);
        await paymentRepository.AddAsync(payment);
        await context.SaveChangesAsync();
        Assert.NotNull(await paymentRepository.GetByExternalPaymentIdAsync(BillingProviderNames.Stripe, "pay_test"));
        var webhookRepository = new BillingWebhookEventRepository(context.BillingWebhookEvents);
        var inboxEvent = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Stripe,
            "evt_pay_duplicate_inbox",
            "invoice.paid",
            "invoice_duplicate",
            now,
            "{}",
            "{}");
        await webhookRepository.AddAsync(inboxEvent);
        await context.SaveChangesAsync();
        EfBillingTransactionRunner billingTransactionRunner = CreateBillingRunner(context);

        await Assert.ThrowsAsync<BillingPaymentAlreadyExistsException>(
            () => billingTransactionRunner.ExecuteAsync(
                ct => paymentRepository.AddAsync(
                    CreateBillingPayment(userId, subscriptionId, "pay_test", "evt_pay_duplicate", now),
                    ct)));

        Assert.Empty(context.ChangeTracker.Entries());

        inboxEvent.MarkProcessed(now);
        await billingTransactionRunner.ExecuteAsync(
            ct => webhookRepository.UpdateAsync(inboxEvent, ct));
        context.ChangeTracker.Clear();

        BillingWebhookEvent? persistedInboxEvent = await webhookRepository.GetByIdAsync(inboxEvent.TypedId);
        Assert.NotNull(persistedInboxEvent);
        Assert.NotNull(persistedInboxEvent.ProcessedAtUtc);
        Assert.Multiple(
            () => Assert.Equal(BillingWebhookEvent.ProcessedStatus, persistedInboxEvent.Status),
            () => Assert.Equal(now, persistedInboxEvent.ProcessedAtUtc.Value, TimeSpan.FromMilliseconds(1)));
        context.ChangeTracker.Clear();
    }

    [RequiresDockerFact]
    public async Task AgreementHistory_OnlyIncludesProcessedEventsOfThisProviderAtTheCutoffAsync() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        var events = new BillingWebhookEventRepository(context.BillingWebhookEvents);
        DateTime cutoff = new(2026, 12, 1, 10, 0, 0, DateTimeKind.Utc);
        string agreement = $"sub_{Guid.NewGuid():N}";
        var received = BillingWebhookEvent.CreateReceived(
            BillingProviderNames.Paddle, $"evt_{Guid.NewGuid():N}", "subscription.updated",
            agreement, cutoff.AddMinutes(-1), "{}", "{}");
        context.BillingWebhookEvents.Add(received);
        await context.SaveChangesAsync();
        Assert.False(await events.WasProcessedForAgreementAsync(BillingProviderNames.Paddle, agreement, cutoff));

        received.MarkProcessed(cutoff);
        await context.SaveChangesAsync();
        context.ChangeTracker.Clear();
        Assert.True(await events.WasProcessedForAgreementAsync(BillingProviderNames.Paddle, agreement, cutoff));
        Assert.False(await events.WasProcessedForAgreementAsync(BillingProviderNames.Paddle, agreement, cutoff.AddSeconds(-1)));
        Assert.False(await events.WasProcessedForAgreementAsync(BillingProviderNames.Stripe, agreement, cutoff));
        Assert.False(await events.WasProcessedForAgreementAsync(BillingProviderNames.Paddle, agreement + "_new", cutoff));
    }

    [RequiresDockerFact]
    public async Task DuplicateProcessedWebhook_ReportsTheDuplicateAndClearsTracking() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();
        DateTime now = DateTime.UtcNow;

        var webhookRepository = new BillingWebhookEventRepository(context.BillingWebhookEvents);
        var webhookEvent = BillingWebhookEvent.CreateProcessed(
            BillingProviderNames.Stripe,
            "evt_test",
            "invoice.paid",
            "invoice_test",
            now,
            "{}");
        await webhookRepository.AddAsync(webhookEvent);
        await context.SaveChangesAsync();
        Assert.True(await webhookRepository.ExistsAsync(BillingProviderNames.Stripe, "evt_test"));
        EfBillingTransactionRunner billingTransactionRunner = CreateBillingRunner(context);

        await Assert.ThrowsAsync<BillingWebhookEventAlreadyProcessedException>(
            () => billingTransactionRunner.ExecuteAsync(
                ct => webhookRepository.AddAsync(
                    BillingWebhookEvent.CreateProcessed(
                        BillingProviderNames.Stripe,
                        "evt_test",
                        "invoice.paid",
                        "invoice_test_2",
                        now,
                        "{}"),
                    ct)));

        Assert.Empty(context.ChangeTracker.Entries());
    }

    [RequiresDockerFact]
    public async Task BillingTransactions_RunCallbacksAndPropagateUnmappedDatabaseExceptions() {
        await using FoodDiaryDbContext context = await databaseFixture.CreateDbContextAsync();

        EfBillingTransactionRunner runner = CreateBillingRunner(context);
        bool executed = false;

        await runner.ExecuteAsync(token => {
            executed = !token.IsCancellationRequested;
            return Task.CompletedTask;
        });
        await runner.ExecuteSerializedAsync("billing-webhook:coverage:event", _ => Task.CompletedTask);

        Assert.True(executed);
        await Assert.ThrowsAsync<DbUpdateException>(() =>
            runner.ExecuteAsync(_ => throw CreateDuplicateUpdateException("IX_BillingPayments_Provider_ExternalPaymentId")));
        await Assert.ThrowsAsync<DbUpdateException>(() =>
            runner.ExecuteAsync(_ => throw CreateDuplicateUpdateException("IX_BillingWebhookEvents_Provider_EventId")));
    }

    private static EfBillingTransactionRunner CreateBillingRunner(FoodDiaryDbContext context) =>
        new(new EfModuleTransactionCoordinator(context,
            new EfUnitOfWork(context, Substitute.For<IDomainEventPublisher>(), NullLogger<EfUnitOfWork>.Instance)));

    private static async Task<BillingSubscription> AddRenewableSubscriptionAsync(
        FoodDiaryDbContext context,
        BillingSubscriptionRepository subscriptionRepository,
        UserId userId,
        DateTime now) {
        var subscription = BillingSubscription.CreatePending(userId, BillingProviderNames.Stripe, "cus_test", "price_test", "premium");
        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Stripe,
            externalSubscriptionId: "sub_test",
            externalPaymentMethodId: "pm_test",
            externalPriceId: "price_test",
            plan: "premium",
            status: "active",
            currentPeriodStartUtc: now.AddDays(-30),
            currentPeriodEndUtc: now.AddDays(-1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            trialStartUtc: null,
            trialEndUtc: null,
            webhookEventId: "evt_snapshot",
            syncedAtUtc: now);
        await subscriptionRepository.AddAsync(subscription);
        await context.SaveChangesAsync();
        return subscription;
    }

    private static BillingPayment CreateBillingPayment(
        UserId userId,
        Guid subscriptionId,
        string externalPaymentId,
        string webhookEventId,
        DateTime now) =>
        BillingPayment.Create(
            userId,
            subscriptionId,
            BillingProviderNames.Stripe,
            externalPaymentId,
            "cus_test",
            "sub_test",
            "pm_test",
            "price_test",
            "premium",
            "paid",
            "renewal",
            amount: 10,
            currency: "USD",
            currentPeriodStartUtc: now.AddDays(-30),
            currentPeriodEndUtc: now.AddDays(30),
            webhookEventId,
            providerMetadataJson: "{}");

    private static DbUpdateException CreateDuplicateUpdateException(string constraintName) =>
        new(
            "duplicate",
            new PostgresException(
                messageText: "duplicate key value violates unique constraint",
                severity: "ERROR",
                invariantSeverity: "ERROR",
                sqlState: PostgresErrorCodes.UniqueViolation,
                detail: string.Empty,
                hint: string.Empty,
                position: 0,
                internalPosition: 0,
                internalQuery: string.Empty,
                where: string.Empty,
                schemaName: string.Empty,
                tableName: string.Empty,
                columnName: string.Empty,
                dataTypeName: string.Empty,
                constraintName,
                file: string.Empty,
                line: string.Empty,
                routine: string.Empty));
}
