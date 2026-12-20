using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.ProcessBillingWebhook;
using FoodDiary.Modules.Billing.Application.Commands.ProcessQueuedBillingWebhook;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData("same-second", 0, 1)]
    [InlineData("older", 1, 0)]
    [InlineData("lookup-failed", 0, 2)]
    [InlineData("concurrent-change", 0, 2)]
    [InlineData("provider-past-due", 0, 1)]
    public async Task StripeInbox_ResolvesTiedSnapshotsOutsideTheWriteTransaction(string scenario, int secondsBetweenEvents, int reads) {
        var user = User.Create("stripe-probe@example.com", "hash");
        var users = new FakeUserRepository(user);
        BillingSubscription sub = CreateSubscriptionSnapshot(user, BillingProviderNames.Stripe, "customer", "agreement", externalPaymentMethodId: null,
            "past_due", Now.AddMonths(-1), Now.AddMinutes(-1), "before", Now.AddMinutes(-5));
        var subscriptions = new InMemoryBillingSubscriptionRepository(sub);
        var payments = new RecordingBillingPaymentRepository();
        var events = new RecordingBillingWebhookEventRepository();
        BillingWebhookEventModel stale = CreateWebhookPaymentEvent(user, "old", "agreement") with {
            EventType = "customer.subscription.updated",
            ExternalCustomerId = "customer",
            ExternalPaymentMethodId = null,
            IsAuthoritativeSnapshot = true,
            OccurredAtUtc = Now.AddSeconds(-2),
            Amount = null,
            Currency = null,
            Status = "past_due",
            CurrentPeriodStartUtc = Now.AddMonths(-1),
            CurrentPeriodEndUtc = Now.AddMinutes(-1),
        };
        BillingWebhookEventModel fresh = stale with {
            EventId = "new",
            OccurredAtUtc = stale.OccurredAtUtc!.Value.AddSeconds(secondsBetweenEvents),
            Status = "active",
            CurrentPeriodStartUtc = Now,
            CurrentPeriodEndUtc = Now.AddMonths(1),
        };
        foreach (BillingWebhookEventModel model in new[] { stale, fresh }) {
            ProcessBillingWebhookCommandHandler ingress = CreateWebhookHandler(new FakeBillingProviderGateway(BillingProviderNames.Stripe, webhookEvent: model),
                users, subscriptions, payments, events);
            ResultAssert.Success(await ingress.Handle(new ProcessBillingWebhookCommand(BillingProviderNames.Stripe, "{}", "", QueueOnly: true), CancellationToken.None));
        }
        BillingWebhookEvent old = events.Events.Single(evt => evt.EventId is "old");
        BillingWebhookEvent current = events.Events.Single(evt => evt.EventId is "new");
        old.MarkFailed(Now, "temporary failure");
        IStripeSubscriptionReader reader = Substitute.For<IStripeSubscriptionReader>();
        int fetches = 0;
        NoOpBillingTransactionRunner? attempt = null;
        reader.RefreshAsync(Arg.Any<BillingWebhookEventModel>(), Arg.Any<CancellationToken>()).Returns(call => {
            Assert.Null(attempt!.LastSerializationKey);
            BillingWebhookEventModel received = call.Arg<BillingWebhookEventModel>();
            Assert.Equal("old", received.EventId);
            fetches++;
            if (fetches == 1 && scenario is "lookup-failed") {
                return Result.Failure<BillingWebhookEventModel>(BillingErrors.WebhookProcessingFailed);
            }
            if (fetches == 1 && scenario is "concurrent-change") {
                sub.MarkPremiumRoleManagedByBilling(value: false, Now.AddMinutes(1));
                return Result.Success(received);
            }
            return Result.Success(scenario is "provider-past-due" ? received : fresh with { EventId = received.EventId });
        });

        async Task<Result> ProcessAsync(BillingWebhookEvent evt, DateTime at) {
            var clock = new FixedDateTimeProvider(at);
            attempt = new NoOpBillingTransactionRunner();
            var resolver = new BillingWebhookContextResolver(subscriptions, users, payments);
            var processor = new BillingWebhookEventProcessor(events, attempt, resolver,
                new BillingWebhookSubscriptionWriter(subscriptions, clock), new BillingWebhookPaymentRecorder(payments),
                new BillingWebhookPremiumRoleSyncer(new BillingAccessService(users, subscriptions, clock), new NoOpMarketingConversionRecorder()),
                clock, new BillingCancellationRecorder(Substitute.For<IBillingCancellationRepository>(), clock), reader);
            return await new ProcessQueuedBillingWebhookCommandHandler(events, attempt, processor, clock, resolver)
                .Handle(new ProcessQueuedBillingWebhookCommand(evt.Id), CancellationToken.None);
        }

        ResultAssert.Success(await ProcessAsync(current, Now.AddSeconds(2)));
        Assert.Equal("active", sub.Status);
        Assert.True(user.HasRole(RoleNames.Premium));
        Result replay = await ProcessAsync(old, Now.AddMinutes(2));
        if (scenario is "lookup-failed" or "concurrent-change") {
            Assert.True(replay.IsFailure);
            Assert.Equal(BillingWebhookEvent.FailedStatus, old.Status);
            Assert.Equal("active", sub.Status);
            Assert.True(user.HasRole(RoleNames.Premium));
            replay = await ProcessAsync(old, Now.AddHours(1));
        }

        ResultAssert.Success(replay);
        Assert.Equal(BillingWebhookEvent.ProcessedStatus, old.Status);
        Assert.Equal(scenario is "provider-past-due" ? "past_due" : "active", sub.Status);
        Assert.Equal(scenario is not "provider-past-due", user.HasRole(RoleNames.Premium));
        Assert.Equal(reads, fetches);
    }
}
