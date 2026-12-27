using FoodDiary.Authentication.Contracts.Authentication.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Queries.CheckUserAccess;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;
using FoodDiary.Modules.Billing.Application.Queries.GetUserPremiumForSupport;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Contracts.Queries.GetUserPremiumForSupport;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Billing.Application.Models;
using System.Globalization;

namespace FoodDiary.Modules.Billing.Application.Tests.Billing;

public partial class BillingFeatureTests {

    [Theory]
    [InlineData("invalid")]
    [InlineData("missing")]
    [InlineData("deleted")]
    public async Task GetUserPremiumForSupport_DoesNotReadSubscriptionsForUnavailableAccounts(string accountState) {
        var userId = UserId.New();
        using var cancellation = new CancellationTokenSource();
        ISender users = Substitute.For<ISender>();
        IBillingSubscriptionReadModelRepository subscriptions = Substitute.For<IBillingSubscriptionReadModelRepository>();
        var profile = new GetUserBillingProfileIncludingDeletedQuery(userId);
        users.Send(profile, cancellation.Token).Returns(accountState is "deleted"
            ? new UserBillingProfileModel(userId, "deleted@example.test", IsActive: false, IsDeleted: true, HasPaidPremium: true,
                PremiumTrialStartedAtUtc: null, PremiumTrialEndsAtUtc: null)
            : null);
        var handler = new GetUserPremiumForSupportQueryHandler(users, subscriptions, new FixedDateTimeProvider(Now));

        UserPremiumSupportModel? result = await handler.Handle(
            new GetUserPremiumForSupportQuery(accountState is "invalid" ? Guid.Empty : userId.Value), cancellation.Token);

        Assert.Null(result);
        await users.Received(accountState is "invalid" ? 0 : 1).Send(profile, cancellation.Token);
        Assert.Empty(subscriptions.ReceivedCalls());
    }

    [Theory]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public async Task GetUserPremiumForSupport_MatchesBillingOverviewAtManualGrantExpiry(int minutesUntilExpiry, bool isPremium) {
        var user = User.Create("manual-premium@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        DateTime end = Now.AddMinutes(minutesUntilExpiry);
        user.SetManualPremiumGrant(end, "Test grant");
        var users = new FakeUserRepository(user);
        var subscriptions = new InMemoryBillingSubscriptionRepository();
        var clock = new FixedDateTimeProvider(Now);
        var supportHandler = new GetUserPremiumForSupportQueryHandler(users, subscriptions, clock);
        GetBillingOverviewQueryHandler overviewHandler = CreateBillingOverviewHandler(users, subscriptions, new FakeBillingPublicConfigProvider(), clock);

        UserPremiumSupportModel? support = await supportHandler.Handle(new GetUserPremiumForSupportQuery(user.Id.Value), CancellationToken.None);
        Result<BillingOverviewModel> overview = await overviewHandler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        Assert.NotNull(support);
        ResultAssert.Success(overview);
        Assert.Multiple(
            () => Assert.Equal(isPremium, support.IsPremium),
            () => Assert.Equal(overview.Value.IsPremium, support.IsPremium),
            () => Assert.Equal(isPremium, support.IsManualPremiumActive),
            () => Assert.Equal(end, support.ManualPremiumEndsAtUtc),
            () => Assert.False(support.HasSubscriptionAccess));
    }

    [Theory]
    [InlineData(-1, false)]
    [InlineData(0, false)]
    [InlineData(1, true)]
    public async Task SupportAndOverview_RecheckPaidRoleExpiryAfterProfileRead(int ticksUntilExpiry, bool isPremium) {
        User user = CreatePremiumUser("support-role@example.com");
        user.SetPremiumAccessEnd(Now.AddTicks(ticksUntilExpiry));
        var users = new FakeUserRepository(user);
        var subscriptions = new InMemoryBillingSubscriptionRepository();
        var clock = new FixedDateTimeProvider(Now);
        var supportHandler = new GetUserPremiumForSupportQueryHandler(users, subscriptions, clock);
        GetBillingOverviewQueryHandler overviewHandler = CreateBillingOverviewHandler(users, subscriptions, new FakeBillingPublicConfigProvider(), clock);

        Assert.True(CreateBillingProfile(user).HasPaidPremium);
        UserPremiumSupportModel? support = await supportHandler.Handle(new GetUserPremiumForSupportQuery(user.Id.Value), CancellationToken.None);
        Result<BillingOverviewModel> overview = await overviewHandler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        Assert.NotNull(support);
        ResultAssert.Success(overview);
        Assert.Equal(isPremium, support.HasPremiumRoleAccess);
        Assert.Equal(isPremium, support.IsPremium);
        Assert.Equal(isPremium, overview.Value.IsPremium);
    }

    [Fact]
    public async Task GetBillingOverview_WithExistingSubscription_ReturnsBillingTimelineAndRenewalState() {
        var premiumRole = Role.Create(RoleNames.Premium);
        var user = User.Create("premium@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        user.ReplaceRoles([premiumRole]);
        var subscription = BillingSubscription.CreatePending(
            user.Id,
            BillingProviderNames.YooKassa,
            "customer_789",
            "price_yearly",
            "yearly");
        subscription.ApplyProviderSnapshot(
            BillingProviderNames.YooKassa,
            "pay_789",
            "pm_789",
            "price_yearly",
            "yearly",
            "active",
            Now,
            Now.AddYears(1),
            cancelAtPeriodEnd: false,
            Now.AddYears(1),
            trialStartUtc: null,
            trialEndUtc: null,
            "evt_789",
            Now,
            "{\"provider\":\"yookassa\"}");
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            new FakeBillingPublicConfigProvider("pri_month", "pri_year"),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.True(result.Value.IsPremium);
        Assert.Equal(BillingProviderNames.YooKassa, result.Value.SubscriptionProvider);
        Assert.Equal("yearly", result.Value.Plan);
        Assert.Equal("active", result.Value.SubscriptionStatus);
        Assert.Equal(Now, result.Value.CurrentPeriodStartUtc);
        Assert.Equal(Now.AddYears(1), result.Value.CurrentPeriodEndUtc);
        Assert.Equal(Now.AddYears(1), result.Value.NextBillingAttemptUtc);
        Assert.True(result.Value.RenewalEnabled);
        Assert.False(result.Value.ManageBillingAvailable);
        Assert.Equal("pri_month", result.Value.PaddleMonthlyPriceId);
        Assert.Equal("pri_year", result.Value.PaddleYearlyPriceId);
    }

    [Fact]
    public async Task GetBillingOverview_WithExpiredProviderTrial_DoesNotGrantPremiumOrOfferAnotherTrial() {
        var user = User.Create("expired-provider-trial@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        var subscription = BillingSubscription.CreatePending(
            user.Id,
            BillingProviderNames.Paddle,
            "customer_trial_expired",
            "price_monthly",
            "monthly");
        subscription.ApplyProviderSnapshot(
            BillingProviderNames.Paddle,
            "sub_trial_expired",
            externalPaymentMethodId: null,
            "price_monthly",
            "monthly",
            "trialing",
            Now.AddDays(-8),
            Now.AddDays(-1),
            cancelAtPeriodEnd: false,
            canceledAtUtc: null,
            Now.AddDays(-8),
            Now.AddDays(-1),
            "evt_trial_expired",
            Now.AddDays(-1));
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value.IsPremium);
        Assert.Null(result.Value.SubscriptionStatus);
        Assert.Null(result.Value.CurrentPeriodStartUtc);
        Assert.Null(result.Value.CurrentPeriodEndUtc);
        Assert.False(result.Value.CanStartPremiumTrial);
    }

    [Fact]
    public async Task GetBillingOverview_WithInvalidUserId_ReturnsInvalidToken() {
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(Guid.Empty), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetBillingOverview_WhenUserIsMissing_ReturnsInvalidToken() {
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(),
            new InMemoryBillingSubscriptionRepository(),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(Guid.NewGuid()), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetBillingOverview_WhenProfileLoadFailsAfterAccessCheck_ReturnsFailure() {
        var userId = UserId.New();
        ISender userContextService = Substitute.For<ISender>();
        userContextService.Send(new CheckUserAccessQuery(UserId: userId), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<Error?>(null));
        userContextService.Send(new GetUserBillingProfileQuery(UserId: userId), Arg.Any<CancellationToken>())
            .Returns(Task.FromResult(Result.Failure<UserBillingProfileModel>(AuthenticationErrors.InvalidToken)));
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            userContextService,
            new InMemoryBillingSubscriptionRepository(),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(userId.Value), CancellationToken.None);

        ResultAssert.Failure(result);
        Assert.Equal("Authentication.InvalidToken", result.Error.Code);
    }

    [Fact]
    public async Task GetBillingOverview_WithBlankSubscriptionStatus_DoesNotGrantPaidPremium() {
        var user = User.Create("blank-status-overview@example.com", "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            "customer_blank_status",
            "sub_blank_status",
            "pm_blank_status",
            "active",
            Now.AddDays(-1),
            Now.AddDays(1),
            "evt_blank_status",
            Now);
        SetPrivateProperty(subscription, nameof(BillingSubscription.Status), " ");
        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.False(result.Value.IsPremium);
        Assert.Equal(" ", result.Value.SubscriptionStatus);
        Assert.True(result.Value.CanStartPremiumTrial);
    }

    [Theory]
    [InlineData("trialing", 1, true, false)]
    [InlineData("past_due", null, false, false)]
    [InlineData("past_due", 0, false, false)]
    [InlineData("past_due", 1, true, false)]
    [InlineData("past_due", -1, false, false)]
    [InlineData("canceled", 1, false, false)]
    public async Task GetBillingOverview_WithPaidSubscriptionStatuses_ReportsPremiumState(
        string status,
        int? periodEndOffsetDays,
        bool expectedPremium,
        bool expectedCanStartTrial) {
        var user = User.Create(string.Create(CultureInfo.InvariantCulture, $"overview-status-{status}-{periodEndOffsetDays ?? 0}@example.com"), "hash");
        user.SetEmailConfirmed(isConfirmed: true);
        DateTime periodEnd = periodEndOffsetDays.HasValue ? Now.AddDays(periodEndOffsetDays.Value) : Now.AddDays(1);
        BillingSubscription subscription = CreateSubscriptionSnapshot(
            user,
            BillingProviderNames.Paddle,
            string.Create(CultureInfo.InvariantCulture, $"customer_overview_{status}_{periodEndOffsetDays ?? 0}"),
            string.Create(CultureInfo.InvariantCulture, $"sub_overview_{status}_{periodEndOffsetDays ?? 0}"),
            string.Create(CultureInfo.InvariantCulture, $"pm_overview_{status}_{periodEndOffsetDays ?? 0}"),
            status,
            Now.AddDays(-1),
            periodEnd,
            string.Create(CultureInfo.InvariantCulture, $"evt_overview_{status}_{periodEndOffsetDays ?? 0}"),
            Now);
        if (!periodEndOffsetDays.HasValue) {
            SetPrivateProperty(subscription, nameof(BillingSubscription.CurrentPeriodEndUtc), (DateTime?)null);
        }

        GetBillingOverviewQueryHandler handler = CreateBillingOverviewHandler(
            new FakeUserRepository(user),
            new InMemoryBillingSubscriptionRepository(subscription),
            new FakeBillingPublicConfigProvider(),
            new FixedDateTimeProvider(Now));

        Result<BillingOverviewModel> result = await handler.Handle(new GetBillingOverviewQuery(user.Id.Value), CancellationToken.None);

        ResultAssert.Success(result);
        Assert.Equal(expectedPremium, result.Value.IsPremium);
        Assert.Equal(expectedCanStartTrial, result.Value.CanStartPremiumTrial);
    }

}
