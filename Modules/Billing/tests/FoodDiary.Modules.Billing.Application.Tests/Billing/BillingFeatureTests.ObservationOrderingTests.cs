using System.Text.Json;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(true, false)]
    [InlineData(false, false)]
    [InlineData(false, true)]
    public async Task YooKassaInbox_UnpaidCheckoutCannotSupersedeAnotherPaidPeriod(bool canceledFirst, bool refundPaidPayment) {
        const string provider = BillingProviderNames.YooKassa;
        var owner = User.Create("checkout-order@example.com", "hash");
        var subscription = BillingSubscription.CreatePending(owner.Id, provider, "customer", "price_monthly", "monthly");
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        foreach (string paymentId in new[] { "paid", "abandoned" }) {
            await payments.AddAsync(BillingPayment.CreateWithFinancials(owner.Id, subscription.TypedId, provider, paymentId, "customer",
                externalSubscriptionId: null, externalPaymentMethodId: null, "price_monthly", "monthly", BillingSubscription.PendingCheckoutStatus,
                BillingPaymentKinds.Checkout, BillingPaymentFinancials.FromFields(300m, "RUB"),
                currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        }
        var inbox = new RecordingBillingWebhookEventRepository();
        ProcessQueuedBillingWebhookCommandHandler worker = CreateResilientInboxHandler(inbox, new FakeUserRepository(owner), subscriptions, payments);
        DateTime paidAt = Now.AddMinutes(-2);
        BillingWebhookEventModel success = CreateWebhookPaymentEvent(owner, "succeeded", "paid") with {
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = "method",
            Amount = 300m,
            Currency = "RUB",
            CurrentPeriodStartUtc = paidAt,
            CurrentPeriodEndUtc = paidAt.AddMonths(1),
            OccurredAtUtc = paidAt,
            IsAuthoritativeSnapshot = true,
        };
        BillingWebhookEventModel cancellation = success with {
            EventId = "canceled",
            EventType = "payment.canceled",
            Status = "canceled",
            ExternalSubscriptionId = "abandoned",
            ExternalPaymentMethodId = "abandoned",
            CurrentPeriodStartUtc = null,
            CurrentPeriodEndUtc = null,
            OccurredAtUtc = paidAt.AddMinutes(1),
        };

        await ProcessAsync(canceledFirst ? cancellation : success);
        Assert.Equal(!canceledFirst, owner.HasRole(RoleNames.Premium));
        await ProcessAsync(canceledFirst ? success : cancellation);

        Assert.Multiple(
            () => Assert.Equal("paid", subscription.ExternalSubscriptionId),
            () => Assert.Equal("active", subscription.Status),
            () => Assert.Equal(paidAt.AddMonths(1), subscription.CurrentPeriodEndUtc),
            () => Assert.Equal(paidAt, subscription.LastWebhookOccurredAtUtc),
            () => Assert.True(owner.HasRole(RoleNames.Premium)),
            () => Assert.Contains(payments.Payments, p => p is { ExternalPaymentId: "paid", Status: "active" }),
            () => Assert.Contains(payments.Payments, p => p is { ExternalPaymentId: "abandoned", Status: "canceled" }));

        // A normalized cancellation or refund of the payment that funded this period still revokes it.
        BillingWebhookEventModel reversal = cancellation with {
            EventId = "reversal",
            ExternalSubscriptionId = "paid",
            ExternalPaymentMethodId = "method",
            OccurredAtUtc = Now,
        };
        if (refundPaidPayment) {
            reversal = reversal with { EventType = "refund.succeeded", FinancialAction = BillingPaymentKinds.Refund, Status = "refunded" };
        }
        await ProcessAsync(reversal);
        Assert.Equal(reversal.Status, subscription.Status);
        Assert.False(owner.HasRole(RoleNames.Premium));

        async Task ProcessAsync(BillingWebhookEventModel message) {
            BillingWebhookEvent stored = await inbox.AddAsync(BillingWebhookEvent.CreateReceived(provider, message.EventId, message.EventType,
                message.GetExternalObjectId(), Now, "{}", JsonSerializer.Serialize(message)));
            var command = new ProcessQueuedBillingWebhookCommand(stored.Id);
            ResultAssert.Success(await worker.Handle(command, CancellationToken.None));
            ResultAssert.Success(await worker.Handle(command, CancellationToken.None));
            Assert.Equal(BillingWebhookEvent.ProcessedStatus, stored.Status);
        }
    }

    [Theory]
    [InlineData(25, 0)]
    [InlineData(25, 1)]
    [InlineData(31, 0)]
    [InlineData(31, 1)]
    public async Task Stars_RefundedPeriodCannotBeReopenedByStateUpdates(long stateId, int failures) {
        var fixture = new StarsFixture(cancellationFailures: failures);
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Refund(30, "first_charge")));
        Assert.Equal(failures, (await fixture.RecoverAsync()).Failed);
        Assert.False(fixture.Profile.HasPaidPremium);

        ResultAssert.Success(await fixture.SendAsync(fixture.State(stateId, "failed")));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(32, "active")));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(stateId, "failed")));
        if (failures > 0) {
            Assert.Equal("refunded", fixture.Subscription.Status);
            Assert.Equal(1, (await fixture.RecoverAsync()).Processed);
        }
        Assert.False(fixture.Profile.HasPaidPremium);
        Assert.False(fixture.Subscription.PremiumRoleManagedByBilling);
        Assert.Equal("canceled", fixture.Subscription.Status);
        Assert.True(fixture.Subscription.CancelAtPeriodEnd);
        Assert.Null(fixture.Subscription.ProviderMetadataJson);

        ResultAssert.Success(await fixture.SendAsync(fixture.Payment() with {
            UpdateId = 40,
            PaymentChargeId = "confirmed_renewal",
            IsFirstRecurring = false,
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        }));
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.Equal(fixture.Now.AddDays(60), fixture.AccessEnd);
        ResultAssert.Success(await fixture.SendAsync(fixture.State(29, "failed")));
        Assert.Equal("active", fixture.Subscription.Status);
    }

    [Fact]
    public async Task Stars_FailedRenewalPreservesTheUnrefundedPaidPeriod() {
        var fixture = new StarsFixture();
        ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout()));
        ResultAssert.Success(await fixture.SendAsync(fixture.Payment()));
        ResultAssert.Success(await fixture.SendAsync(fixture.State(30, "failed")));

        Assert.Equal("past_due", fixture.Subscription.Status);
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.Equal(fixture.Now.AddDays(30), fixture.AccessEnd);
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle)]
    [InlineData(BillingProviderNames.Stripe)]
    public async Task AgreementReplacement_RequiresCheckoutAndIgnoresLaterEventsFromThePreviousContract(string provider) {
        var owner = User.Create("replace-agreement@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, provider, "customer", "old", externalPaymentMethodId: null,
            "past_due", Now.AddMonths(-2), Now.AddMonths(-1), "old_expired", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        var inbox = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel activation = CreateWebhookPaymentEvent(owner, "new_active", "new") with {
            EventType = "subscription.activated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            OccurredAtUtc = Now,
            IsAuthoritativeSnapshot = provider is BillingProviderNames.Stripe,
        };
        BillingWebhookEventModel cancellation = activation with {
            EventId = "old_canceled",
            EventType = "subscription.canceled",
            ExternalSubscriptionId = "old",
            Status = "canceled",
            CanceledAtUtc = Now.AddMinutes(1),
            OccurredAtUtc = Now.AddMinutes(1),
        };
        async Task DispatchAsync(BillingWebhookEventModel message) {
            ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(new FakeBillingProviderGateway(provider, webhookEvent: message),
                users, subscriptions, payments, inbox);
            ResultAssert.Success(await handler.Handle(new ProcessBillingWebhookCommand(provider, "{}", "signature"), CancellationToken.None));
        }

        await DispatchAsync(activation with { EventId = "unrelated_activation" });
        Assert.Equal("old", subscription.ExternalSubscriptionId);
        Assert.False(owner.HasRole(RoleNames.Premium));
        subscription.UpdateCheckoutContext(provider, "customer", "price_monthly", "monthly");
        await DispatchAsync(cancellation with { EventId = "while_pending" });
        await DispatchAsync(activation with { EventId = "other_plan", ExternalSubscriptionId = "other", Plan = "yearly" });
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        await DispatchAsync(activation);
        Assert.True(owner.HasRole(RoleNames.Premium));

        await DispatchAsync(cancellation);
        await DispatchAsync(cancellation);
        Assert.Equal("new", subscription.ExternalSubscriptionId);
        Assert.Equal("new_active", subscription.LastWebhookEventId);
        Assert.Equal("active", subscription.Status);
        Assert.True(owner.HasRole(RoleNames.Premium));
        Assert.Equal(5, inbox.Events.Count);

        await DispatchAsync(cancellation with { EventId = "new_canceled", ExternalSubscriptionId = "new" });
        Assert.Equal("canceled", subscription.Status);
        Assert.False(owner.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle)]
    [InlineData(BillingProviderNames.Stripe)]
    public async Task PendingCheckout_AnOlderAgreementCannotClaimTheThirdReservation(string provider) {
        var owner = User.Create("historical-agreement@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, provider, "customer", "second", externalPaymentMethodId: null,
            "past_due", Now.AddMonths(-2), Now.AddMonths(-1), "second_expired", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        var inbox = new RecordingBillingWebhookEventRepository();
        await inbox.AddAsync(BillingWebhookEvent.CreateProcessed(provider, "first_active", "subscription.activated",
            "first", Now.AddMonths(-3), payloadJson: null));
        subscription.UpdateCheckoutContext(provider, "customer", "price_monthly", "monthly");

        BillingWebhookEventModel activation = CreateWebhookPaymentEvent(owner, "third_active", "third") with {
            EventType = "subscription.activated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            OccurredAtUtc = Now,
        };
        BillingWebhookEventModel historical = activation with {
            EventId = "first_canceled",
            EventType = "subscription.canceled",
            ExternalSubscriptionId = "first",
            Status = "canceled",
            CanceledAtUtc = Now.AddMinutes(1),
            OccurredAtUtc = Now.AddMinutes(1),
        };
        async Task DispatchAsync(BillingWebhookEventModel message) {
            ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(new FakeBillingProviderGateway(provider, webhookEvent: message),
                users, subscriptions, payments, inbox);
            ResultAssert.Success(await handler.Handle(new ProcessBillingWebhookCommand(provider, "{}", "signature"), CancellationToken.None));
        }

        await DispatchAsync(historical);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        Assert.Equal("second", subscription.ExternalSubscriptionId);
        await DispatchAsync(activation);
        Assert.Equal("third", subscription.ExternalSubscriptionId);
        Assert.Equal("active", subscription.Status);
        Assert.True(owner.HasRole(RoleNames.Premium));
        Assert.Equal(3, inbox.Events.Count);
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle, false)]
    [InlineData(BillingProviderNames.Paddle, true)]
    [InlineData(BillingProviderNames.Stripe, false)]
    [InlineData(BillingProviderNames.Stripe, true)]
    public async Task ReturningToProvider_OnlyTheNewAgreementCanClaimCheckoutEvenWhenItsPaymentArrivesFirst(string provider, bool queued) {
        var owner = User.Create("returning-customer@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, provider, "customer", "old", externalPaymentMethodId: null,
            "canceled", Now.AddMonths(-2), Now.AddMonths(-1), "old_expired", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        var inbox = new RecordingBillingWebhookEventRepository();
        await inbox.AddAsync(BillingWebhookEvent.CreateProcessed(provider, "old_expired", "subscription.canceled",
            "old", subscription.CreatedOnUtc, payloadJson: null));
        subscription.UpdateCheckoutContext(BillingProviderNames.YooKassa, "another_customer", "other_price", "monthly");
        subscription.UpdateCheckoutContext(provider, "customer", "price_monthly", "monthly");
        Assert.Null(subscription.LastSyncedAtUtc);
        Assert.Null(subscription.ExternalSubscriptionId);

        async Task DispatchAsync(BillingWebhookEventModel message) {
            ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(new FakeBillingProviderGateway(provider, webhookEvent: message),
                users, subscriptions, payments, inbox);
            ResultAssert.Success(await handler.Handle(new ProcessBillingWebhookCommand(provider, "{}", "signature", queued), CancellationToken.None));
            if (queued) {
                BillingWebhookEvent received = Assert.Single(inbox.Events, item => string.Equals(item.EventId, message.EventId, StringComparison.Ordinal));
                ProcessQueuedBillingWebhookCommandHandler worker = CreateResilientInboxHandler(inbox, users, subscriptions, payments);
                ResultAssert.Success(await worker.Handle(new ProcessQueuedBillingWebhookCommand(received.Id), CancellationToken.None));
                Assert.Equal(BillingWebhookEvent.ProcessedStatus, received.Status);
            }
        }

        BillingWebhookEventModel activation = CreateWebhookPaymentEvent(owner, "new_active", "new") with {
            EventType = provider is BillingProviderNames.Paddle ? "subscription.activated" : "customer.subscription.created",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            OccurredAtUtc = Now,
        };
        await DispatchAsync(activation with { EventId = "late_old", ExternalSubscriptionId = "old", OccurredAtUtc = Now.AddMinutes(1) });
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        Assert.Null(subscription.ExternalSubscriptionId);
        Assert.False(owner.HasRole(RoleNames.Premium));

        await DispatchAsync(activation with {
            EventType = provider is BillingProviderNames.Paddle ? "transaction.completed" : "invoice.paid",
            EventId = "new_payment",
            ExternalPaymentId = "transaction",
            Status = "completed",
            Amount = 7.99m,
            UpdatesSubscription = false,
        });
        Assert.Equal("transaction", Assert.Single(inbox.Events, item => item.EventId is "new_payment").ExternalObjectId);
        Assert.Equal("new", Assert.Single(payments.Payments).ExternalSubscriptionId);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        await DispatchAsync(activation);
        Assert.Equal("new", subscription.ExternalSubscriptionId);
        Assert.Equal("active", subscription.Status);
        Assert.True(owner.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle)]
    [InlineData(BillingProviderNames.Stripe)]
    public async Task Checkout_NewAgreementCancellationDeliveredFirstPreventsOlderActivation(string provider) {
        var owner = User.Create("reordered-agreement@example.com", "hash");
        var subscription = BillingSubscription.CreatePending(owner.Id, provider, "customer", "price_monthly", "monthly");
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        var inbox = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel activation = CreateWebhookPaymentEvent(owner, "active", "new") with {
            EventType = "subscription.activated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            OccurredAtUtc = Now,
        };
        BillingWebhookEventModel cancellation = activation with {
            EventType = "subscription.canceled",
            EventId = "canceled",
            Status = "canceled",
            OccurredAtUtc = Now.AddMinutes(1),
            CanceledAtUtc = Now.AddMinutes(1),
        };
        foreach (BillingWebhookEventModel message in new[] { cancellation, activation }) {
            ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(new FakeBillingProviderGateway(provider, webhookEvent: message),
                users, subscriptions, payments, inbox);
            ResultAssert.Success(await handler.Handle(new ProcessBillingWebhookCommand(provider, "{}", "signature"), CancellationToken.None));
        }

        Assert.Equal("new", subscription.ExternalSubscriptionId);
        Assert.Equal("canceled", subscription.Status);
        Assert.Equal("canceled", subscription.LastWebhookEventId);
        Assert.False(owner.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData(false, 0)]
    [InlineData(true, 0)]
    [InlineData(true, 1)]
    public async Task StripeInbox_CancellationSurvivesDelayedSnapshotButAllowsNewCheckout(bool retry, int offsetSeconds) {
        const string provider = BillingProviderNames.Stripe;
        User owner = CreatePremiumUser("stripe-inbox@example.com");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, provider, "customer", "original", externalPaymentMethodId: null,
            "active", Now.AddDays(-1), Now.AddDays(29), "started", Now.AddDays(-1));
        subscription.MarkPremiumRoleManagedByBilling(value: true, Now.AddDays(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var inbox = new RecordingBillingWebhookEventRepository();
        ProcessQueuedBillingWebhookCommandHandler worker = CreateResilientInboxHandler(inbox, new FakeUserRepository(owner), subscriptions);
        DateTime occurred = Now.AddMinutes(-3);
        BillingWebhookEventModel active = CreateWebhookPaymentEvent(owner, "updated", "original") with {
            EventType = "customer.subscription.updated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            Currency = null,
            OccurredAtUtc = occurred.AddSeconds(offsetSeconds),
            IsAuthoritativeSnapshot = true,
        };
        BillingWebhookEvent update = await EnqueueAsync(active);
        BillingWebhookEvent cancellation = await EnqueueAsync(active with {
            EventId = "deleted",
            EventType = "customer.subscription.deleted",
            Status = "canceled",
            CanceledAtUtc = occurred,
            OccurredAtUtc = occurred,
        });
        if (retry) {
            update.MarkFailed(occurred.AddSeconds(5), "Transient processing failure");
        } else {
            await ProcessAsync(update);
            Assert.Equal("updated", subscription.LastWebhookEventId);
        }

        await ProcessAsync(cancellation);
        Assert.False(owner.HasRole(RoleNames.Premium));
        if (retry) {
            await ProcessAsync(update);
        }
        Assert.Multiple(
            () => Assert.Equal("canceled", subscription.Status),
            () => Assert.Equal("deleted", subscription.LastWebhookEventId),
            () => Assert.Equal(occurred, subscription.CanceledAtUtc),
            () => Assert.False(owner.HasRole(RoleNames.Premium)));

        subscription.UpdateCheckoutContext(provider, "customer", "price_monthly", "monthly");
        await ProcessAsync(await EnqueueAsync(active with {
            EventId = "created",
            EventType = "customer.subscription.created",
            ExternalSubscriptionId = "replacement",
            OccurredAtUtc = Now,
        }));
        Assert.Equal("replacement", subscription.ExternalSubscriptionId);
        Assert.True(owner.HasRole(RoleNames.Premium));

        Task<BillingWebhookEvent> EnqueueAsync(BillingWebhookEventModel message) =>
            inbox.AddAsync(BillingWebhookEvent.CreateReceived(provider, message.EventId, message.EventType,
                message.GetExternalObjectId(), message.OccurredAtUtc!.Value, "{}", JsonSerializer.Serialize(message)));

        async Task ProcessAsync(BillingWebhookEvent message) {
            ResultAssert.Success(await worker.Handle(new ProcessQueuedBillingWebhookCommand(message.Id), CancellationToken.None));
            Assert.Equal(BillingWebhookEvent.ProcessedStatus, message.Status);
        }
    }

    [Theory]
    [InlineData(null)]
    [InlineData(-1)]
    [InlineData(0)]
    [InlineData(1)]
    public async Task PaddlePayment_CompletedTransactionCannotReturnToReady(int? minutes) {
        var owner = User.Create("payment-ordering@example.com", "hash");
        BillingSubscription subscription = CreateSubscriptionSnapshot(owner, BillingProviderNames.Paddle, "customer",
            "current", externalPaymentMethodId: null, "active", Now, Now.AddMonths(1), "subscription_active", Now);
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        var inbox = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel completed = CreateWebhookPaymentEvent(owner, "completed", "historical") with {
            EventType = "transaction.completed",
            ExternalCustomerId = "customer",
            ExternalPaymentId = "txn",
            ExternalPaymentMethodId = null,
            Status = "completed",
            OccurredAtUtc = Now,
            UpdatesSubscription = false,
        };
        async Task DispatchAsync(BillingWebhookEventModel message) {
            ProcessBillingWebhookCommandHandler handler = CreateWebhookHandler(new FakeBillingProviderGateway(BillingProviderNames.Paddle, webhookEvent: message),
                users, subscriptions, payments, inbox);
            ResultAssert.Success(await handler.Handle(new ProcessBillingWebhookCommand(BillingProviderNames.Paddle, "{}", "signature"),
                CancellationToken.None));
        }

        await DispatchAsync(completed with { EventType = "transaction.ready", EventId = "initial", Status = "ready" });
        await DispatchAsync(completed);
        await DispatchAsync(completed with {
            EventType = "transaction.ready",
            EventId = "late_ready",
            Status = "ready",
            Amount = 1,
            OccurredAtUtc = minutes.HasValue ? Now.AddMinutes(minutes.Value) : null,
        });
        BillingPayment payment = Assert.Single(payments.Payments);
        Assert.Equal("completed", payment.Status);
        Assert.Equal("completed", payment.WebhookEventId);
        Assert.Equal(7.99m, payment.Amount);
        Assert.Equal(Now, payment.OccurredAtUtc);
        Assert.Equal("historical", payment.ExternalSubscriptionId);
        Assert.Equal("current", subscription.ExternalSubscriptionId);
        Assert.Equal(3, inbox.Events.Count);

        await DispatchAsync(completed with {
            EventType = "adjustment.updated",
            EventId = "adjustment",
            ExternalPaymentId = "adj",
            RelatedTransactionId = "txn",
            Status = "approved",
            FinancialAction = "refund",
            Amount = -7.99m,
        });
        Assert.Contains(payments.Payments, item => item.Kind is BillingPaymentKinds.Refund && item.Amount == -7.99m);
    }
}
