using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Commands.CreateCheckoutSession;
using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {
    [Fact]
    public async Task PaidSubscriptionDuringTrial_ShowsPaidPeriodAndRetainsTrialHistory() {
        var user = User.Create("overlap@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.StartPremiumTrial(Now.AddDays(-3), TimeSpan.FromDays(7));
        BillingSubscription sub = CreateSubscriptionSnapshot(user, BillingProviderNames.Paddle, "customer", "sub", "payment",
            "active", Now.AddHours(-1), Now.AddDays(29), "evt_paid", Now);
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(sub), new FakeBillingPublicConfigProvider(), new FixedDateTimeProvider(Now));

        BillingOverviewModel overview = ResultAssert.Success(await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal("paid", overview.AccessState),
            () => Assert.Equal("active", overview.CheckoutBlockReason),
            () => Assert.False(overview.PremiumTrialActive),
            () => Assert.True(overview.PremiumTrialUsed),
            () => Assert.Equal(Now.AddDays(4), overview.PremiumTrialEndUtc),
            () => Assert.Equal(Now.AddDays(29), overview.CurrentPeriodEndUtc));
    }

    [Theory]
    [InlineData(1, "trial")]
    [InlineData(0, "expired")]
    [InlineData(-1, "expired")]
    public async Task TrialWithoutSubscription_UsesExclusiveDeadlineAndPreservesEnd(int minutesRemaining, string expected) {
        var user = User.Create("ended@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.StartPremiumTrial(Now.AddDays(-7).AddMinutes(minutesRemaining), TimeSpan.FromDays(7));
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(), new FakeBillingPublicConfigProvider(), new FixedDateTimeProvider(Now));

        BillingOverviewModel overview = ResultAssert.Success(await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal(expected, overview.AccessState),
            () => Assert.False(overview.CanStartPremiumTrial),
            () => Assert.Null(overview.CheckoutBlockReason),
            () => Assert.Equal(Now.AddMinutes(minutesRemaining), overview.PremiumTrialEndUtc));
    }

    [Theory]
    [InlineData(14, false, false, false, "checkout_pending", true)]
    [InlineData(15, false, false, false, null, false)]
    [InlineData(20, false, true, false, "payment_pending", true)]
    [InlineData(20, true, false, false, null, true)]
    [InlineData(20, false, false, true, null, true)]
    public async Task ExpiredTrial_OnlyOmitsAnExpiredFirstUnpaidCheckout(
        int ageMinutes, bool paid, bool activation, bool previousAgreement, string? expectedBlock, bool showCheckout) {
        var user = User.Create("expired-trial@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.StartPremiumTrial(Now.AddDays(-9), TimeSpan.FromDays(7));
        IBillingSubscriptionReadModelRepository subscriptions = Substitute.For<IBillingSubscriptionReadModelRepository>();
        subscriptions.GetOverviewReadModelByUserIdAsync(user.Id, CancellationToken.None).Returns(
            new BillingSubscriptionOverviewReadModel(Guid.NewGuid(), user.Id.Value, BillingProviderNames.Paddle, "customer",
                "yearly", BillingSubscription.PendingCheckoutStatus, CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null,
                CancelAtPeriodEnd: false, NextBillingAttemptUtc: null, ExternalSubscriptionId: previousAgreement ? "sub" : null,
                HasPremiumPaymentHistory: paid, CheckoutChangedUtc: Now.AddMinutes(-ageMinutes), PendingPaddleTransactionId: "txn_original"));
        IBillingWebhookEventReadRepository inbox = Substitute.For<IBillingWebhookEventReadRepository>();
        inbox.HasPendingActivationAsync(BillingProviderNames.Paddle, "customer", CancellationToken.None).Returns(activation);
        var checkout = new BillingCheckoutAvailability(new FakeBillingPublicConfigProvider(), inbox,
            Substitute.For<IStarsRefundRecoveryReadRepository>(), Substitute.For<IBillingSettlementReadRepository>());
        var handler = new GetBillingOverviewQueryHandler(new FakeUserRepository(user), subscriptions, checkout, new FixedDateTimeProvider(Now));

        BillingOverviewModel overview = ResultAssert.Success(await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal("expired", overview.AccessState),
            () => Assert.Equal(Now.AddDays(-2), overview.PremiumTrialEndUtc),
            () => Assert.False(overview.CanStartPremiumTrial),
            () => Assert.Equal(expectedBlock, overview.CheckoutBlockReason),
            () => Assert.Equal(showCheckout ? BillingSubscription.PendingCheckoutStatus : null, overview.SubscriptionStatus),
            () => Assert.Equal(showCheckout ? BillingProviderNames.Paddle : null, overview.SubscriptionProvider),
            () => Assert.Equal(showCheckout ? "yearly" : null, overview.Plan));
    }

    [Theory]
    [InlineData(14, false, "checkout_pending")]
    [InlineData(15, false, null)]
    [InlineData(14, true, "payment_pending")]
    [InlineData(20, true, "payment_pending")]
    public async Task PendingPaddle_OnlyResumesOriginalWhileReservedAndBeforeActivation(int ageMinutes, bool activation, string? expected) {
        var user = User.Create("pending@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        IBillingSubscriptionReadModelRepository subscriptions = Substitute.For<IBillingSubscriptionReadModelRepository>();
        subscriptions.GetOverviewReadModelByUserIdAsync(user.Id, CancellationToken.None).Returns(
            new BillingSubscriptionOverviewReadModel(Guid.NewGuid(), user.Id.Value, BillingProviderNames.Paddle, "customer",
                "yearly", BillingSubscription.PendingCheckoutStatus, CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null,
                CancelAtPeriodEnd: false, NextBillingAttemptUtc: null, CheckoutChangedUtc: Now.AddMinutes(-ageMinutes),
                PendingPaddleTransactionId: "txn_original"));
        IBillingWebhookEventReadRepository inbox = Substitute.For<IBillingWebhookEventReadRepository>();
        inbox.HasPendingActivationAsync(BillingProviderNames.Paddle, "customer", CancellationToken.None).Returns(activation);
        var checkout = new BillingCheckoutAvailability(new FakeBillingPublicConfigProvider(), inbox,
            Substitute.For<IStarsRefundRecoveryReadRepository>(), Substitute.For<IBillingSettlementReadRepository>());
        var handler = new GetBillingOverviewQueryHandler(new FakeUserRepository(user), subscriptions, checkout, new FixedDateTimeProvider(Now));

        BillingOverviewModel overview = ResultAssert.Success(await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        Assert.Multiple(
            () => Assert.Equal("free", overview.AccessState),
            () => Assert.False(overview.ManageBillingAvailable),
            () => Assert.Equal(expected, overview.CheckoutBlockReason),
            () => Assert.Equal(expected is "checkout_pending" ? "txn_original" : null, overview.PaddleTransactionId),
            () => Assert.Equal(expected is "checkout_pending" ? Now.AddMinutes(1) : (DateTime?)null, overview.PendingCheckoutUntilUtc));
    }

    [Theory]
    [InlineData(BillingProviderNames.Paddle, "paused", "paused", "paused")]
    [InlineData(BillingProviderNames.TelegramStars, "active", "expired", "renewal_pending")]
    [InlineData(BillingProviderNames.TelegramStars, "past_due", "expired", "renewal_pending")]
    public async Task ExistingAgreement_OverviewAndCommandBothBlockNewCheckout(string provider, string status,
        string expectedState, string expectedBlock) {
        var user = User.Create("blocked@example.test", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        BillingSubscription sub = CreateSubscriptionSnapshot(user, provider, "customer", "subscription", "method",
            status, Now.AddMonths(-1), Now.AddMinutes(-1), "evt_existing", Now);
        var users = new FakeUserRepository(user);
        var subscriptions = new InMemoryBillingSubscriptionRepository(sub);
        var clock = new FixedDateTimeProvider(Now);
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(users, subscriptions, new FakeBillingPublicConfigProvider(), clock);
        var gateway = new FakeBillingProviderGateway(BillingProviderNames.Paddle);
        var checkout = new CreateCheckoutSessionCommandHandler(users, subscriptions, new RecordingBillingPaymentRepository(),
            new FakeBillingProviderGatewayAccessor(gateway), clock, new NoopBillingCheckoutLock(), new NoOpBillingTransactionRunner(),
            new RecordingBillingWebhookEventRepository());

        BillingOverviewModel overview = ResultAssert.Success(await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None));
        ResultAssert.Failure(await checkout.Handle(new CreateCheckoutSessionCommand(user.Id.Value, "monthly",
            BillingProviderNames.Paddle, "fresh"), CancellationToken.None), "Billing.SubscriptionAlreadyActive");
        Assert.Multiple(
            () => Assert.Equal(expectedState, overview.AccessState),
            () => Assert.Equal(expectedBlock, overview.CheckoutBlockReason),
            () => Assert.False(overview.IsPremium),
            () => Assert.Null(gateway.LastCheckoutRequest));
    }

    [Theory]
    [InlineData(null, null, "email_required")]
    [InlineData("pending@example.test", null, "email_required")]
    [InlineData(null, 42L, null)]
    public async Task NoVerifiedEmail_OnlyLinkedTelegramCanPay(string? email, long? telegram, string? expectedReason) {
        IBillingPublicConfigProvider config = Substitute.For<IBillingPublicConfigProvider>();
        config.GetPublicConfig().Returns(new BillingPublicConfigModel(BillingProviderNames.Paddle, "token",
            [BillingProviderNames.Paddle, BillingProviderNames.Stripe, BillingProviderNames.YooKassa, BillingProviderNames.TelegramStars]));
        UserBillingProfileModel profile = CreateBillingProfile(User.Create("email@example.test", "hash")) with {
            Email = email,
            TelegramUserId = telegram,
            IsEmailConfirmed = false,
        };
        BillingCheckoutAvailability.Options result = await CreateCheckoutAvailability(config).ResolveAsync(profile,
            subscription: null, Now, CancellationToken.None);
        string[] expectedProviders = telegram.HasValue ? [BillingProviderNames.TelegramStars] : [];
        Assert.Multiple(
            () => Assert.Equal(expectedReason, result.BlockReason),
            () => Assert.Equal(expectedProviders, result.Providers));
    }
}
