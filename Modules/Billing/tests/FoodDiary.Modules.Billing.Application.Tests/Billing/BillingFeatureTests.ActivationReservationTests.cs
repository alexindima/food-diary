using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(BillingProviderNames.Stripe, false, true)]
    [InlineData(BillingProviderNames.Paddle, false, true)]
    [InlineData(BillingProviderNames.Stripe, true, true)]
    [InlineData(BillingProviderNames.Paddle, true, true)]
    [InlineData(BillingProviderNames.Stripe, false, false)]
    [InlineData(BillingProviderNames.Paddle, false, false)]
    public async Task ActivationFirstSeenAfterPlanSwitch_OnlyUnresolvedAgreementsStayInInbox(string provider, bool historical, bool queued) {
        var owner = User.Create("switch@example.test", "hash");
        var subscription = BillingSubscription.CreatePending(owner.Id, provider, "customer", "monthly_price", "monthly");
        subscription.UpdateCheckoutContext(provider, "customer", "annual_price", "yearly");
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var users = new FakeUserRepository(owner);
        var payments = new RecordingBillingPaymentRepository();
        payments.Payments.Add(BillingPayment.Create(owner.Id, subscription.Id, provider, "first", "customer",
            externalSubscriptionId: null, externalPaymentMethodId: null, "monthly_price", "monthly",
            BillingSubscription.PendingCheckoutStatus, BillingPaymentKinds.Checkout, amount: null, currency: null,
            currentPeriodStartUtc: null, currentPeriodEndUtc: null, webhookEventId: null, providerMetadataJson: null));
        var inbox = new RecordingBillingWebhookEventRepository();
        if (historical) {
            await inbox.AddAsync(BillingWebhookEvent.CreateProcessed(provider, "previous", "subscription.canceled",
                "agreement", subscription.CreatedOnUtc.AddDays(-1), payloadJson: null));
        }
        BillingWebhookEventModel activation = CreateWebhookPaymentEvent(owner, "activation", "agreement") with {
            EventType = provider is BillingProviderNames.Paddle ? "subscription.activated" : "customer.subscription.created",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            Amount = null,
            Plan = "monthly",
            OccurredAtUtc = Now,
        };
        ProcessBillingWebhookCommandHandler admission = CreateWebhookHandler(new FakeBillingProviderGateway(provider, webhookEvent: activation),
            users, subscriptions, payments, inbox);
        var command = new ProcessBillingWebhookCommand(provider, "{}", "signature", QueueOnly: queued);
        Result result = await admission.Handle(command, CancellationToken.None);
        BillingWebhookEvent received = Assert.Single(inbox.Events, item => item.EventId is "activation");
        if (queued) {
            ResultAssert.Success(result);
            ProcessQueuedBillingWebhookCommandHandler worker = CreateResilientInboxHandler(inbox, users, subscriptions, payments);
            result = await worker.Handle(new ProcessQueuedBillingWebhookCommand(received.Id), CancellationToken.None);
        }
        if (historical) {
            ResultAssert.Success(result);
            Assert.Equal(BillingWebhookEvent.ProcessedStatus, received.Status);
        } else {
            ResultAssert.Failure(result, queued ? "Billing.WebhookProcessingFailed" : BillingWebhookEvent.ActivationConflictCode);
            ResultAssert.Success(await admission.Handle(command, CancellationToken.None));
            Assert.Single(inbox.Events);
            Assert.Equal(BillingWebhookEvent.FailedStatus, received.Status);
            Assert.Equal(BillingWebhookEvent.MaximumAttempts, received.AttemptCount);
            Assert.Null(received.NextAttemptAtUtc);
            Assert.Equal(BillingWebhookEvent.ActivationConflictCode, received.ErrorMessage);
            Assert.Throws<InvalidOperationException>(() => received.MarkFailed(received.ReceivedAtUtc.AddMinutes(5), "retry"));
            Assert.Throws<InvalidOperationException>(() => received.MarkProcessed(received.ReceivedAtUtc.AddMinutes(5)));
            Assert.Throws<InvalidOperationException>(() => received.ResolveQuarantine(received.ReceivedAtUtc.AddMinutes(5), "different"));
            Assert.NotNull(received.ParsedEventJson);
            received.ResolveQuarantine(received.ReceivedAtUtc.AddMinutes(5), "agreement");
            Assert.Null(received.ParsedEventJson);
            Assert.Equal(BillingWebhookEvent.ProcessedStatus, received.Status);
        }
        Assert.Equal("yearly", subscription.Plan);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        Assert.False(owner.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle, BillingProviderNames.Paddle)]
    [InlineData(BillingProviderNames.Stripe, BillingProviderNames.Paddle)]
    [InlineData(BillingProviderNames.Paddle, BillingProviderNames.Stripe)]
    [InlineData(BillingProviderNames.Stripe, BillingProviderNames.Stripe)]
    public async Task Checkout_ActivationAcceptedDuringProviderCallPreservesOriginalReservation(string provider, string destination) {
        var user = User.Create("activation@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var subscription = BillingSubscription.CreatePending(user.Id, provider, "customer", "monthly_price", "monthly");
        var payments = new RecordingBillingPaymentRepository();
        IBillingWebhookEventReadRepository events = Substitute.For<IBillingWebhookEventReadRepository>();
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.Provider.Returns(destination);
        bool accepted = false;
        events.HasPendingActivationAsync(provider, "customer", Arg.Any<CancellationToken>()).Returns(_ => accepted);
        gateway.CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                accepted = true;
                return Result.Success(new BillingCheckoutSessionModel("replacement", "https://example.test", "payer", "price", "yearly"));
            });
        var handler = new CreateCheckoutSessionCommandHandler(new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription), payments, new FakeBillingProviderGatewayAccessor(gateway),
            new FixedDateTimeProvider(subscription.CreatedOnUtc.AddHours(1)), new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(), events);
        var request = new CreateCheckoutSessionCommand(user.Id.Value, "yearly", destination);
        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None), "Billing.CheckoutAlreadyInProgress");
        ResultAssert.Failure(await handler.Handle(request, CancellationToken.None), "Billing.CheckoutAlreadyInProgress");
        await gateway.Received(1).CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());
        Assert.Empty(payments.Payments);
        Assert.Equal(provider, subscription.Provider);
        Assert.Equal("monthly", subscription.Plan);
        Assert.Equal("customer", subscription.ExternalCustomerId);
    }
}
