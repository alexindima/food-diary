using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Billing.Contracts.Models;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData("active", 0, null, "active")]
    [InlineData("canceled", 0, null, "canceled")]
    [InlineData("active", 0, "past_due", "active")]
    [InlineData("active", -1, null, "pending")]
    [InlineData("active", null, null, "pending")]
    [InlineData("active", 1, "pending", "pending")]
    [InlineData("active", 1, "canceled", "canceled")]
    [InlineData("pending", 1, "active", "active")]
    public async Task PendingRenewal_AfterProviderSwitch_UsesPaymentOrdering(
        string responseStatus, int? responseSeconds, string? concurrentPaymentStatus, string expectedStatus) {
        var user = User.Create("renewal-switch@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "old_customer", "pay_pending", "old_method", "past_due", Now.AddMonths(-1), Now.AddHours(-1), "initial", Now.AddHours(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        var users = new FakeUserRepository(user);
        var payment = BillingPayment.Create(user.Id, subscription.Id, BillingProviderNames.YooKassa,
            "pay_pending", "old_customer", "pay_pending", "old_method", "price_monthly", "monthly", "pending",
            BillingPaymentKinds.Renewal, 7.99m, "USD", currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            "initial", providerMetadataJson: null, occurredAtUtc: Now);
        await payments.AddAsync(payment, CancellationToken.None);
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.GetRecurringPaymentAsync("pay_pending", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                subscription.UpdateCheckoutContext(BillingProviderNames.Stripe, "new_customer", "new_price", "yearly");
                if (concurrentPaymentStatus is not null) {
                    payment.ApplyProviderResult(subscription.Id, "old_customer", "pay_pending", "old_method", "price_monthly", "monthly",
                        concurrentPaymentStatus, BillingPaymentKinds.Renewal, 7.99m, "USD", currentPeriodStartUtc: null,
                        currentPeriodEndUtc: null, "concurrent_payment", providerMetadataJson: null,
                        occurredAtUtc: string.Equals(concurrentPaymentStatus, "past_due", StringComparison.Ordinal) ? Now : Now.AddSeconds(2));
                }
                return Result.Success(CreateRenewalPayment("pay_pending", "old_method", "provider_response") with {
                    Status = responseStatus,
                    OccurredAtUtc = responseSeconds is { } seconds ? Now.AddSeconds(seconds) : null,
                });
            });

        await CreateRenewalHandler(subscriptions, payments, users, gateway)
            .Handle(new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10), CancellationToken.None);

        Assert.Same(payment, Assert.Single(payments.Payments));
        Assert.Multiple(
            () => Assert.Equal(expectedStatus, payment.Status),
            () => Assert.Equal(BillingProviderNames.YooKassa, payment.Provider),
            () => Assert.Equal("old_customer", payment.ExternalCustomerId),
            () => Assert.Equal(BillingProviderNames.Stripe, subscription.Provider),
            () => Assert.Equal("new_customer", subscription.ExternalCustomerId),
            () => Assert.Equal("yearly", subscription.Plan),
            () => Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status),
            () => Assert.Null(subscription.NextBillingAttemptUtc),
            () => Assert.Equal(0, subscriptions.UpdateCount),
            () => Assert.Equal(0, users.RoleMembershipWriteCount));
        await gateway.DidNotReceive().CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData("active")]
    [InlineData("pending")]
    [InlineData("canceled")]
    [InlineData("transport-error")]
    public async Task RenewalResponse_AfterNewerWebhook_DoesNotOverwriteSubscription(string responseStatus) {
        User user = CreatePremiumUser("renewal-race@example.com");
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer_race", "pay_initial", "pm_race", "active", Now.AddMonths(-1), Now.AddMinutes(-1), "initial", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        var users = new FakeUserRepository(user);
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                subscription.ApplyProviderSnapshot(BillingProviderNames.YooKassa, "pay_newer", "pm_newer", "price_monthly",
                    "monthly", "active", Now, Now.AddMonths(2), cancelAtPeriodEnd: true, canceledAtUtc: null, trialStartUtc: null, trialEndUtc: null, "webhook_newer", Now.AddSeconds(1), providerMetadataJson: null, Now.AddSeconds(1));
                return string.Equals(responseStatus, "transport-error", StringComparison.Ordinal)
                    ? Result.Failure<BillingRecurringPaymentModel>(BillingErrors.ProviderOperationFailed(BillingProviderNames.YooKassa, "timeout"))
                    : Result.Success(CreateRenewalPayment("pay_old", "pm_race", "old_result") with { Status = responseStatus });
            });
        var transactions = new NoOpBillingTransactionRunner();
        RenewDueSubscriptionsCommandHandler handler = CreateRenewalHandler(subscriptions, payments, users, gateway, transactions);

        await handler.Handle(new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10), CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal("webhook_newer", subscription.LastWebhookEventId),
            () => Assert.Equal("active", subscription.Status),
            () => Assert.Equal("pay_newer", subscription.ExternalSubscriptionId),
            () => Assert.True(subscription.CancelAtPeriodEnd),
            () => Assert.Equal(Now.AddMonths(2), subscription.CurrentPeriodEndUtc),
            () => Assert.Equal(0, subscriptions.UpdateCount),
            () => Assert.Equal(0, users.RoleMembershipWriteCount),
            () => Assert.Equal($"billing-user:{user.Id.Value:N}", transactions.LastSerializationKey));
        if (string.Equals(responseStatus, "transport-error", StringComparison.Ordinal)) {
            Assert.Empty(payments.Payments);
        } else {
            Assert.Equal(responseStatus, Assert.Single(payments.Payments).Status);
        }
    }

    [Theory]
    [InlineData("pending")]
    [InlineData("past_due")]
    public async Task UnresolvedRenewal_IsPolledAfterBackoffWithoutCreatingAnotherPayment(string initialStatus) {
        User user = CreatePremiumUser("pending-renewal@example.com");
        DateTime periodEnd = Now.AddMinutes(-1);
        var subscriptions = new InMemoryBillingSubscriptionRepository(CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer_pending", "pay_initial", "pm_pending", "active", Now.AddMonths(-1), periodEnd, "initial", Now.AddMonths(-1)));
        var payments = new RecordingBillingPaymentRepository();
        var users = new FakeUserRepository(user);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(CreateRenewalPayment("pay_pending", "pm_pending", "pending") with {
                Status = initialStatus,
                CurrentPeriodStartUtc = null,
                CurrentPeriodEndUtc = periodEnd,
            }));
        gateway.GetRecurringPaymentAsync("pay_pending", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(CreateRenewalPayment("pay_pending", "pm_pending", "confirmed")));
        var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, payments, users, new NoOpBillingTransactionRunner(),
            [gateway], new BillingAccessService(users, subscriptions, clock), clock);
        var command = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        await handler.Handle(command, CancellationToken.None);
        Assert.Equal(Now.AddHours(1), Assert.Single(subscriptions.Subscriptions).NextBillingAttemptUtc);
        Assert.Equal(0, (await handler.Handle(command, CancellationToken.None)).Processed);
        clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddHours(1)));
        BillingRenewalRunResult result = await handler.Handle(command, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(1, result.Renewed),
            () => Assert.Equal("active", Assert.Single(payments.Payments).Status),
            () => Assert.Equal("confirmed", subscriptions.Subscriptions[0].LastWebhookEventId));
        await gateway.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        await gateway.Received(1).GetRecurringPaymentAsync("pay_pending", Arg.Is<BillingRecurringPaymentRequestModel>(r => r.CurrentPeriodEndUtc == periodEnd), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task DeclinedRenewal_OpensNewAttemptAfterBackoff_AndTransportFailureReusesItsKey() {
        User user = CreatePremiumUser("declined-renewal@example.com");
        DateTime periodEnd = Now.AddMinutes(-1);
        var subscriptions = new InMemoryBillingSubscriptionRepository(CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer_declined", "pay_initial", "pm_declined", "active", Now.AddMonths(-1), periodEnd, "initial", Now.AddMonths(-1)));
        var payments = new RecordingBillingPaymentRepository();
        var users = new FakeUserRepository(user);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        var keys = new List<string>();
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                keys.Add(call.Arg<BillingRecurringPaymentRequestModel>().IdempotenceKey);
                return keys.Count == 1
                    ? Result.Success(CreateRenewalPayment("pay_declined", "pm_declined", "declined") with {
                        Status = "canceled",
                        CurrentPeriodStartUtc = null,
                        CurrentPeriodEndUtc = periodEnd,
                    })
                    : Result.Failure<BillingRecurringPaymentModel>(BillingErrors.ProviderOperationFailed(BillingProviderNames.YooKassa, "timeout"));
            });
        var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, payments, users, new NoOpBillingTransactionRunner(),
            [gateway], new BillingAccessService(users, subscriptions, clock), clock);
        var command = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        await handler.Handle(command, CancellationToken.None);
        Assert.Equal(0, (await handler.Handle(command, CancellationToken.None)).Processed);
        clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddHours(1)));
        await handler.Handle(command, CancellationToken.None);
        clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddHours(2)));
        await handler.Handle(command, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(3, keys.Count),
            () => Assert.All(keys, key => Assert.Equal(64, key.Length)),
            () => Assert.NotEqual(keys[0], keys[1], StringComparer.Ordinal),
            () => Assert.Equal(keys[1], keys[2]),
            () => Assert.Equal("canceled", Assert.Single(payments.Payments).Status),
            () => Assert.Equal(Now.AddHours(3), subscriptions.Subscriptions[0].NextBillingAttemptUtc));
    }

    [Theory]
    [InlineData(22, true)]
    [InlineData(23, false)]
    [InlineData(25, false)]
    public async Task RenewalTimeout_RetryClockStartsWithFirstAttemptAndSurvivesRestarts(int hours, bool retry) {
        User user = CreatePremiumUser("renewal-window@example.com");
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer", "previous", "pm", "active", Now.AddMonths(-1), Now.AddMinutes(-1), "initial", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(user);
        var payments = new RecordingBillingPaymentRepository();
        TimeProvider clock = Substitute.For<TimeProvider>();
        var requests = new List<string>();
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(call => {
                requests.Add(call.Arg<BillingRecurringPaymentRequestModel>().IdempotenceKey);
                return Result.Failure<BillingRecurringPaymentModel>(BillingErrors.ProviderOperationFailed(BillingProviderNames.YooKassa, "timeout"));
            });

        foreach (int elapsed in new[] { 0, 1, hours }) {
            clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddHours(elapsed)));
            var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, payments, users, new NoOpBillingTransactionRunner(),
                [gateway], new BillingAccessService(users, subscriptions, clock), clock);
            await handler.Handle(new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10), CancellationToken.None);
        }

        Assert.Multiple(
            () => Assert.Equal(retry ? 3 : 2, requests.Count),
            () => Assert.All(requests, key => Assert.Equal(subscription.RenewalAttemptKey, key)),
            () => Assert.Equal(Now, subscription.RenewalAttemptStartedAtUtc),
            () => Assert.Equal(retry ? Now.AddHours(hours + 1) : (DateTime?)null, subscription.NextBillingAttemptUtc),
            () => Assert.Empty(payments.Payments));
    }

    [Theory]
    [InlineData("active", 72)]
    [InlineData("past_due", 1)]
    [InlineData("past_due", 1440)]
    public async Task StaleOrUntrackedAttempt_RequiresReconciliationBeforeCharging(string status, int hours) {
        User user = CreatePremiumUser("reconcile-renewal@example.com");
        DateTime end = Now.AddHours(-hours);
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer", "previous", "pm", status, end.AddMonths(-1), end, "unknown", end.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        RenewDueSubscriptionsCommandHandler handler = CreateRenewalHandler(subscriptions, new RecordingBillingPaymentRepository(), new FakeUserRepository(user), gateway);
        var command = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        BillingRenewalRunResult first = await handler.Handle(command, CancellationToken.None);
        BillingRenewalRunResult second = await handler.Handle(command, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(1, first.Failed),
            () => Assert.Equal(0, second.Processed),
            () => Assert.Equal("past_due", subscription.Status),
            () => Assert.Null(subscription.NextBillingAttemptUtc));
        await gateway.DidNotReceive().CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
    }

    [Fact]
    public async Task ConfirmedDecline_DoesNotOpenANewChargeAfterCollectionWindow() {
        User user = CreatePremiumUser("old-decline@example.com");
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa, "customer", "initial", "pm",
            "active", Now.AddMonths(-1), Now.AddMinutes(-1), "initial", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(user);
        TimeProvider clock = Substitute.For<TimeProvider>();
        clock.GetUtcNow().Returns(new DateTimeOffset(Now));
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(CreateRenewalPayment("declined", "pm", "declined") with { Status = "canceled" }));
        var handler = new RenewDueSubscriptionsCommandHandler(subscriptions, new RecordingBillingPaymentRepository(), users,
            new NoOpBillingTransactionRunner(), [gateway], new BillingAccessService(users, subscriptions, clock), clock);
        var command = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        await handler.Handle(command, CancellationToken.None);
        Assert.Equal(Now.AddHours(1), subscription.NextBillingAttemptUtc);
        clock.GetUtcNow().Returns(new DateTimeOffset(Now.AddMonths(2)));
        await handler.Handle(command, CancellationToken.None);
        Assert.Null(subscription.NextBillingAttemptUtc);
        await gateway.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task OldPendingRenewal_IsVerifiedByIdWithoutChargingForMissedPeriods(bool alreadyExpired) {
        User user = CreatePremiumUser("poll-old-renewal@example.com");
        DateTime expired = Now.AddMonths(-2);
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer", "pending", "pm", "past_due", expired.AddMonths(-1), expired, "initial", expired);
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        payments.Payments.Add(BillingPayment.Create(user.Id, subscription.Id, BillingProviderNames.YooKassa,
            "pending", "customer", "pending", "pm", "price_monthly", "monthly", "pending",
            BillingPaymentKinds.Renewal, 7.99m, "USD", currentPeriodStartUtc: null, currentPeriodEndUtc: null,
            "initial", providerMetadataJson: null, occurredAtUtc: expired));
        DateTime paid = alreadyExpired ? expired.AddHours(1) : Now;
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        gateway.GetRecurringPaymentAsync("pending", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(CreateRenewalPayment("pending", "pm", "succeeded") with {
                CurrentPeriodStartUtc = paid,
                CurrentPeriodEndUtc = paid.AddMonths(1),
                OccurredAtUtc = paid,
            }));
        RenewDueSubscriptionsCommandHandler handler = CreateRenewalHandler(subscriptions, payments, new FakeUserRepository(user), gateway);
        var command = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        await handler.Handle(command, CancellationToken.None);
        BillingRenewalRunResult nextRun = await handler.Handle(command, CancellationToken.None);

        Assert.Multiple(
            () => Assert.Equal(0, nextRun.Processed),
            () => Assert.Equal("active", Assert.Single(payments.Payments).Status),
            () => Assert.Equal(alreadyExpired ? "past_due" : "active", subscription.Status),
            () => Assert.Equal(alreadyExpired ? (DateTime?)null : paid.AddMonths(1), subscription.NextBillingAttemptUtc));
        await gateway.Received(1).GetRecurringPaymentAsync("pending", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        await gateway.DidNotReceive().CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
    }
}
