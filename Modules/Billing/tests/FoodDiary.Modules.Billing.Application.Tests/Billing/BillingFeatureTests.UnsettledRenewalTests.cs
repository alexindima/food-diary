using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(BillingProviderNames.YooKassa)]
    [InlineData(BillingProviderNames.Paddle)]
    public async Task DeclinedRenewal_AfterPendingAtTheSameProviderTime_AllowsAnotherCheckout(string checkoutProvider) {
        User user = CreatePremiumUser("declined-renewal@example.test");
        user.SetEmailConfirmed(isConfirmed: true);
        var users = new FakeUserRepository(user);
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer", "original", "method", "active", Now.AddMonths(-1), Now.AddMinutes(-5), "initial", Now.AddMonths(-1));
        subscription.MarkPremiumRoleManagedByBilling(value: true, Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        IBillingRecurringProviderGateway recurring = Substitute.For<IBillingRecurringProviderGateway>();
        recurring.Provider.Returns(BillingProviderNames.YooKassa);
        BillingRecurringPaymentModel pending = CreateRenewalPayment("charge", "method", "yookassa-renewal:charge:pending") with {
            Status = "pending",
            CurrentPeriodStartUtc = null,
            CurrentPeriodEndUtc = null,
            OccurredAtUtc = Now,
        };
        // Both replies carry the same CreatedAt when there is no capture.
        BillingRecurringPaymentModel declined = pending with { EventId = "yookassa-renewal:charge:canceled", Status = "canceled" };
        recurring.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(pending));
        recurring.GetRecurringPaymentAsync("charge", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(declined));
        var run = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);

        await CreateRenewalHandler(subscriptions, payments, users, recurring).Handle(run, CancellationToken.None);
        BillingPayment payment = Assert.Single(payments.Payments);
        Assert.Equal("pending", payment.Status);
        Assert.Equal(Now, payment.OccurredAtUtc);

        var clock = new FixedDateTimeProvider(Now.AddHours(2));
        await new RenewDueSubscriptionsCommandHandler(subscriptions, payments, users, new NoOpBillingTransactionRunner(), [recurring],
            new BillingAccessService(users, subscriptions, clock), clock).Handle(run, CancellationToken.None);

        await recurring.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        await recurring.Received(1).GetRecurringPaymentAsync("charge", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        Assert.Same(payment, Assert.Single(payments.Payments));
        Assert.Equal("canceled", payment.Status);
        Assert.Equal(Now, payment.OccurredAtUtc);
        Assert.Equal("past_due", subscription.Status);
        Assert.Null(subscription.RenewalAttemptKey);
        Assert.False(user.HasRole(RoleNames.Premium));

        var gateway = new FakeBillingProviderGateway(checkoutProvider);
        var checkout = new CreateCheckoutSessionCommandHandler(users, subscriptions, payments, new FakeBillingProviderGatewayAccessor(gateway),
            clock, new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());
        ResultAssert.Success(await checkout.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly", checkoutProvider),
            CancellationToken.None));

        Assert.NotNull(gateway.LastCheckoutRequest);
        Assert.Equal(checkoutProvider, subscription.Provider);
        Assert.Equal(BillingSubscription.PendingCheckoutStatus, subscription.Status);
        Assert.Null(subscription.NextBillingAttemptUtc);
        Assert.Single(payments.Payments, item => item.Kind is BillingPaymentKinds.Checkout);
        Assert.Equal("canceled", payment.Status);
        Assert.False(user.HasRole(RoleNames.Premium));
    }

    [Theory]
    [InlineData("pending")]
    [InlineData("past_due")]
    public async Task Checkout_RechecksTheRenewalLedgerEvenIfOnlyThePaymentChangedDuringProviderHttp(string unresolvedStatus) {
        var user = User.Create("renewal-race@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        BillingSubscription subscription = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa,
            "customer", "charge", "method", "past_due", Now.AddMonths(-1), Now.AddMinutes(-5), "initial", Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(subscription);
        var payments = new RecordingBillingPaymentRepository();
        DateTime? dueBefore = subscription.NextBillingAttemptUtc;
        DateTime? versionBefore = subscription.ModifiedOnUtc;
        IBillingProviderGateway gateway = Substitute.For<IBillingProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.Paddle);
        gateway.CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(_ => {
                // Another request records the renewal without rewriting the subscription version.
                payments.Payments.Add(BillingPayment.CreateWithFinancials(user.Id, subscription.TypedId, BillingProviderNames.YooKassa,
                    "charge", "customer", "charge", "method", "price_monthly", "monthly", unresolvedStatus, BillingPaymentKinds.Renewal,
                    BillingPaymentFinancials.FromFields(299m, "RUB"), currentPeriodStartUtc: null, currentPeriodEndUtc: null,
                    "renewal-receipt", providerMetadataJson: null, Now));
                return Result.Success(new BillingCheckoutSessionModel("replacement", "https://example.invalid/new", "payer", "price", "monthly"));
            });
        var checkout = new CreateCheckoutSessionCommandHandler(new FakeUserRepository(user), subscriptions, payments,
            new FakeBillingProviderGatewayAccessor(gateway), new FixedDateTimeProvider(Now), new NoopBillingCheckoutLock(),
            new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        ResultAssert.Failure(await checkout.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly", BillingProviderNames.Paddle),
            CancellationToken.None), "Billing.CheckoutAlreadyInProgress");

        await gateway.Received(1).CreateCheckoutSessionAsync(Arg.Any<BillingCheckoutSessionRequestModel>(), Arg.Any<CancellationToken>());
        Assert.Equal(BillingPaymentKinds.Renewal, Assert.Single(payments.Payments).Kind);
        Assert.Equal(BillingProviderNames.YooKassa, subscription.Provider);
        Assert.Equal("charge", subscription.ExternalSubscriptionId);
        Assert.Equal("past_due", subscription.Status);
        Assert.Equal(dueBefore, subscription.NextBillingAttemptUtc);
        Assert.Equal(versionBefore, subscription.ModifiedOnUtc);
    }
}
