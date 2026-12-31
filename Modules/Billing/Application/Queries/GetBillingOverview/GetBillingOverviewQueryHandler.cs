using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Queries.GetBillingOverview;

public sealed class GetBillingOverviewQueryHandler(
    ISender billingUserContextService,
    IBillingSubscriptionReadModelRepository billingSubscriptionRepository,
    BillingCheckoutAvailability checkout,
    TimeProvider dateTimeProvider)
    : IRequestHandler<GetBillingOverviewQuery, Result<BillingOverviewModel>> {
    public async Task<Result<BillingOverviewModel>> Handle(GetBillingOverviewQuery request, CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await BillingCurrentUserAccessResolver.ResolveAsync(
            request.UserId,
            billingUserContextService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return BillingCurrentUserAccessResolver.ToFailure<BillingOverviewModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;

        Result<UserBillingProfileModel> userProfileResult = await billingUserContextService.Send(new GetUserBillingProfileQuery(UserId: userId), cancellationToken);
        if (userProfileResult.IsFailure) {
            return Result.Failure<BillingOverviewModel>(userProfileResult.Error);
        }

        UserBillingProfileModel userProfile = userProfileResult.Value;
        BillingSubscriptionOverviewReadModel? subscription = await billingSubscriptionRepository
            .GetOverviewReadModelByUserIdAsync(userId, cancellationToken);
        DateTime nowUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        var access = BillingPremiumAccessSnapshot.Evaluate(userProfile, subscription, nowUtc);
        bool isTrialActive = access.IsTrialActive && !access.HasSubscriptionAccess &&
            !access.HasPremiumRoleAccess && !access.IsManualPremiumActive;
        bool hasUsedTrial = userProfile.HasUsedPremiumTrial;
        bool isPremium = access.IsPremium;
        bool providerTrialExpired = IsExpiredProviderTrial(subscription, nowUtc);
        string? subscriptionStatus = ResolveSubscriptionStatus(subscription, isTrialActive, providerTrialExpired);
        DateTime? currentPeriodStartUtc = providerTrialExpired ? null : subscription?.CurrentPeriodStartUtc;
        DateTime? currentPeriodEndUtc = providerTrialExpired ? null : subscription?.CurrentPeriodEndUtc;
        string accessState = ResolveAccessState(subscription, userProfile, access, nowUtc);
        if (isTrialActive) {
            currentPeriodStartUtc = userProfile.PremiumTrialStartedAtUtc;
            currentPeriodEndUtc = userProfile.PremiumTrialEndsAtUtc;
        } else if (accessState is "manual") {
            currentPeriodStartUtc = null;
            currentPeriodEndUtc = access.HasPremiumRoleAccess ? userProfile.PremiumAccessEndsAtUtc : userProfile.ManualPremiumEndsAtUtc;
        }
        BillingCheckoutAvailability.Options availability = await checkout.ResolveAsync(userProfile, subscription, nowUtc, cancellationToken);
        // An expired first reservation is not a previous subscription. Resolve payment and
        // reservation state from the full record before projecting the account for the UI.
        if (accessState is "expired" && userProfile.PremiumTrialEndsAtUtc <= nowUtc &&
            subscription is {
                Status: "pending_checkout", HasPremiumPaymentHistory: false,
                CurrentPeriodStartUtc: null, CurrentPeriodEndUtc: null, ExternalSubscriptionId: null, NextBillingAttemptUtc: null,
            } &&
            availability.BlockReason is null or "unavailable" or "email_required" or "telegram_required") {
            subscription = null;
            subscriptionStatus = null;
        }
        BillingPublicConfigModel publicConfig = availability.Config;
        bool stars = subscription?.Provider is BillingProviderNames.TelegramStars;
        bool renewalEnabled = subscription?.NextBillingAttemptUtc is not null &&
            !subscription.CancelAtPeriodEnd;
        bool canStartTrial = !isPremium && !hasUsedTrial && !BillingTrialPolicy.HasSubscriptionHistory(subscription) &&
            (userProfile.TelegramUserId is null || userProfile.HasVerifiedTelegramLink) &&
            (string.IsNullOrWhiteSpace(userProfile.Email) || userProfile.IsEmailConfirmed);

        string? agreementVersion = subscription is {
            Provider: BillingProviderNames.Paddle or BillingProviderNames.TelegramStars, CancelAtPeriodEnd: false,
            ExternalSubscriptionId: { } agreementId, Status: "active" or "trialing" or "past_due" or "paused",
        } && !string.IsNullOrWhiteSpace(agreementId) && !string.IsNullOrWhiteSpace(subscription.ExternalCustomerId)
            ? BillingAgreementVersion.Create(subscription.Id, subscription.Provider, subscription.ExternalCustomerId, agreementId)
            : null;

        return Result.Success(new BillingOverviewModel(
            isPremium,
            subscriptionStatus,
            subscription?.Plan,
            subscription?.Provider,
            currentPeriodStartUtc,
            currentPeriodEndUtc,
            subscription?.NextBillingAttemptUtc,
            subscription?.CancelAtPeriodEnd ?? false,
            renewalEnabled,
            subscription is not null &&
                (subscription.Status is not "pending_checkout" || subscription.HasPremiumPaymentHistory) &&
                !string.Equals(subscription.Provider, BillingProviderNames.YooKassa, StringComparison.OrdinalIgnoreCase) &&
                !stars &&
                !string.IsNullOrWhiteSpace(subscription.ExternalCustomerId),
            userProfile.PremiumTrialStartedAtUtc,
            userProfile.PremiumTrialEndsAtUtc,
            isTrialActive,
            hasUsedTrial,
            canStartTrial,
            publicConfig.Provider,
            publicConfig.PaddleClientToken,
            availability.Providers,
            publicConfig.PaddleMonthlyPriceId,
            publicConfig.PaddleYearlyPriceId,
            agreementVersion is not null,
            userProfile.TelegramUserId is > 0 ? publicConfig.TelegramStarsPrice : null,
            agreementVersion,
            accessState,
            availability.BlockReason,
            availability.PendingUntilUtc,
            availability.PaddleTransactionId));
    }

    private static string ResolveAccessState(BillingSubscriptionOverviewReadModel? subscription,
        UserBillingProfileModel profile, BillingPremiumAccessSnapshot access, DateTime nowUtc) {
        if (access.HasSubscriptionAccess) {
            return subscription?.Status is "trialing" ? "trial" : "paid";
        }
        if (access.HasPremiumRoleAccess || access.IsManualPremiumActive) {
            return "manual";
        }
        if (access.IsTrialActive) {
            return "trial";
        }
        if (subscription?.Status is "paused") {
            return "paused";
        }
        return BillingTrialPolicy.HasSubscriptionHistory(subscription) || profile.PremiumTrialEndsAtUtc <= nowUtc
            ? "expired" : "free";
    }

    private static bool IsExpiredProviderTrial(BillingSubscriptionOverviewReadModel? subscription, DateTime nowUtc) {
        if (subscription is null ||
            !string.Equals(subscription.Status, "trialing", StringComparison.OrdinalIgnoreCase)) {
            return false;
        }

        return !subscription.CurrentPeriodEndUtc.HasValue || subscription.CurrentPeriodEndUtc <= nowUtc;
    }

    private static string? ResolveSubscriptionStatus(
        BillingSubscriptionOverviewReadModel? subscription,
        bool isTrialActive,
        bool providerTrialExpired) {
        if (providerTrialExpired) {
            return isTrialActive ? "trialing" : null;
        }

        return subscription?.Status ?? (isTrialActive ? "trialing" : null);
    }
}
