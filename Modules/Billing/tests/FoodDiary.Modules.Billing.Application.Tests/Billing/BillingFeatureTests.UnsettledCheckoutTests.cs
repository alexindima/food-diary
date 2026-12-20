using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Contracts.Commands.RenewDueSubscriptions;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Theory]
    [InlineData(BillingProviderNames.TelegramStars, 14)]
    [InlineData(BillingProviderNames.TelegramStars, 16)]
    [InlineData(BillingProviderNames.Paddle, 1440)]
    public async Task ApprovedStarsInvoice_SurvivesNewCheckoutUntilPaymentAndRenewal(string provider, int minutes) {
        var fixture = new StarsFixture();
        fixture.Profile = fixture.Profile with { Email = "payer@example.com", IsEmailConfirmed = true };
        Assert.True(ResultAssert.Success(await fixture.SendAsync(fixture.PreCheckout())).CheckoutApproved);
        var gateway = new FakeBillingProviderGateway(provider,
            new BillingCheckoutSessionModel("replacement", "https://example.invalid/new", "customer", "price", "monthly"));
        var checkout = new CreateCheckoutSessionCommandHandler(fixture.Sender, fixture.Subscriptions, fixture.Payments,
            new FakeBillingProviderGatewayAccessor(gateway), new FixedDateTimeProvider(fixture.Now.AddMinutes(minutes)),
            new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        ResultAssert.Failure(await checkout.Handle(new CreateCheckoutSessionCommand(fixture.Profile.UserId.Value,
            "monthly", provider, "fresh-key"), CancellationToken.None), "Billing.CheckoutAlreadyInProgress");
        Assert.Null(gateway.LastCheckoutRequest);
        Assert.Equal("invoice_owned", fixture.Subscription.ExternalSubscriptionId);
        Assert.False(fixture.Profile.HasPaidPremium);

        TelegramStarsUpdateModel payment = fixture.Payment();
        ResultAssert.Success(await fixture.SendAsync(payment));
        ResultAssert.Success(await fixture.SendAsync(payment));
        Assert.True(fixture.Profile.HasPaidPremium);
        Assert.Equal(payment.SubscriptionExpirationUtc, fixture.AccessEnd);
        Assert.Single(fixture.Payments.Payments, item => item.Kind is BillingPaymentKinds.Transaction);

        ResultAssert.Success(await fixture.SendAsync(payment with {
            UpdateId = 30,
            PaymentChargeId = "renewal",
            IsFirstRecurring = false,
            PaymentOccurredAtUtc = fixture.Now.AddDays(30),
            SubscriptionExpirationUtc = fixture.Now.AddDays(60),
        }));
        Assert.Equal(fixture.Now.AddDays(60), fixture.AccessEnd);
        Assert.Equal(payment.PaymentChargeId, fixture.Subscription.ExternalPaymentMethodId);
    }

    [Theory]
    [InlineData(BillingProviderNames.YooKassa)]
    [InlineData(BillingProviderNames.Paddle)]
    public async Task PendingRenewal_BlocksCheckoutAndRemainsDueForPaymentLookup(string checkout) {
        User user = CreatePremiumUser("renewal-probe@example.com");
        user.SetEmailConfirmed(isConfirmed: true);
        var users = new FakeUserRepository(user);
        BillingSubscription sub = CreateSubscriptionSnapshot(user, BillingProviderNames.YooKassa, "customer", "initial", "method",
            "active", Now.AddMonths(-1), Now.AddMinutes(-5), "before", Now.AddMonths(-1));
        sub.MarkPremiumRoleManagedByBilling(value: true, Now.AddMonths(-1));
        var subscriptions = new InMemoryBillingSubscriptionRepository(sub);
        var payments = new RecordingBillingPaymentRepository();
        IBillingRecurringProviderGateway gateway = Substitute.For<IBillingRecurringProviderGateway>();
        gateway.Provider.Returns(BillingProviderNames.YooKassa);
        BillingRecurringPaymentModel pending = CreateRenewalPayment("R", "method", "yookassa-renewal:R:pending") with {
            Status = "pending",
            CurrentPeriodStartUtc = null,
            CurrentPeriodEndUtc = null,
            OccurredAtUtc = Now,
        };
        BillingRecurringPaymentModel succeeded = CreateRenewalPayment("R", "method", "yookassa-renewal:R:succeeded") with { OccurredAtUtc = Now.AddMinutes(15) };
        gateway.CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(pending));
        gateway.GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>())
            .Returns(Result.Success(succeeded));
        var request = new RenewDueSubscriptionsCommand(BillingProviderNames.YooKassa, 10);
        await CreateRenewalHandler(subscriptions, payments, users, gateway).Handle(request, CancellationToken.None);
        Assert.Equal("past_due", sub.Status);
        Assert.Equal(Now.AddHours(1), sub.NextBillingAttemptUtc);
        Assert.False(user.HasRole(RoleNames.Premium));
        Assert.Equal("pending", Assert.Single(payments.Payments).Status);

        var other = new FakeBillingProviderGateway(checkout,
            new BillingCheckoutSessionModel("second_checkout", "https://example.invalid/checkout", "customer", "price_monthly", "monthly"));
        var handler = new CreateCheckoutSessionCommandHandler(users, subscriptions, payments, new FakeBillingProviderGatewayAccessor(other),
            new FixedDateTimeProvider(Now.AddMinutes(1)), new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());
        ResultAssert.Failure(await handler.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly", checkout), CancellationToken.None),
            "Billing.CheckoutAlreadyInProgress");
        Assert.Null(other.LastCheckoutRequest);
        Assert.Equal(Now.AddHours(1), sub.NextBillingAttemptUtc);
        Assert.Equal("R", sub.ExternalSubscriptionId);

        var clock = new FixedDateTimeProvider(Now.AddHours(2));
        await new RenewDueSubscriptionsCommandHandler(subscriptions, payments, users, new NoOpBillingTransactionRunner(), [gateway],
            new BillingAccessService(users, subscriptions, clock), clock).Handle(request, CancellationToken.None);
        await gateway.Received(1).GetRecurringPaymentAsync("R", Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        await gateway.Received(1).CreateRecurringPaymentAsync(Arg.Any<BillingRecurringPaymentRequestModel>(), Arg.Any<CancellationToken>());
        Assert.Equal("active", Assert.Single(payments.Payments).Status);
        Assert.True(user.HasRole(RoleNames.Premium));
    }
}
