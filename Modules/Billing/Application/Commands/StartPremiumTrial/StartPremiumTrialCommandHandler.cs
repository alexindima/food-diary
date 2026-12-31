using FoodDiary.Modules.Users.Contracts.Commands.StartUserPremiumTrial;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfile;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Application.Models;
using FoodDiary.Modules.Billing.Application.Services;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Commands.StartPremiumTrial;

public sealed class StartPremiumTrialCommandHandler(
    ISender billingUserContextService,
    IBillingSubscriptionReadModelRepository billingSubscriptionRepository,
    BillingCheckoutAvailability checkout,
    TimeProvider dateTimeProvider)
    : IRequestHandler<StartPremiumTrialCommand, Result<BillingOverviewModel>> {
    private static readonly TimeSpan TrialDuration = TimeSpan.FromDays(7);

    public async Task<Result<BillingOverviewModel>> Handle(
        StartPremiumTrialCommand request,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await BillingCurrentUserAccessResolver.ResolveAsync(
            request.UserId,
            billingUserContextService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return BillingCurrentUserAccessResolver.ToFailure<BillingOverviewModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        Result<UserBillingProfileModel> userResult = await billingUserContextService.Send(new GetUserBillingProfileQuery(UserId: userId), cancellationToken);
        if (userResult.IsFailure) {
            return Result.Failure<BillingOverviewModel>(userResult.Error);
        }

        UserBillingProfileModel user = userResult.Value;
        BillingSubscriptionOverviewReadModel? subscription = await billingSubscriptionRepository.GetOverviewReadModelByUserIdAsync(userId, cancellationToken);
        DateTime nowUtc = dateTimeProvider.GetUtcNow().UtcDateTime;
        if (user.HasPaidPremium || user.ManualPremiumEndsAtUtc > nowUtc ||
            BillingPremiumAccessPolicy.GrantsPremiumAccess(subscription?.Status, subscription?.CurrentPeriodEndUtc, nowUtc, subscription?.Provider)) {
            return Result.Failure<BillingOverviewModel>(BillingErrors.SubscriptionAlreadyActive);
        }

        if (user.HasUsedPremiumTrial) {
            return Result.Failure<BillingOverviewModel>(BillingErrors.TrialAlreadyUsed);
        }
        if (BillingTrialPolicy.HasSubscriptionHistory(subscription)) {
            return Result.Failure<BillingOverviewModel>(BillingErrors.TrialUnavailable);
        }

        if (!string.IsNullOrWhiteSpace(user.Email) && !user.IsEmailConfirmed) {
            return Result.Failure<BillingOverviewModel>(UserErrors.EmailRequired);
        }

        Result<UserBillingProfileModel> startedTrialResult = await billingUserContextService.Send(new StartUserPremiumTrialCommand(UserId: userId, StartedAtUtc: nowUtc, Duration: TrialDuration), cancellationToken);
        if (startedTrialResult.IsFailure) {
            return Result.Failure<BillingOverviewModel>(string.Equals(startedTrialResult.Error.Code, UserErrors.PremiumTrialAlreadyUsed.Code, StringComparison.Ordinal)
                ? BillingErrors.TrialAlreadyUsed
                : startedTrialResult.Error);
        }

        UserBillingProfileModel updatedUser = startedTrialResult.Value;

        BillingCheckoutAvailability.Options availability = await checkout.ResolveAsync(updatedUser, subscription, nowUtc, cancellationToken);
        BillingPublicConfigModel publicConfig = availability.Config;
        return Result.Success(new BillingOverviewModel(
            IsPremium: true,
            "trialing",
            subscription?.Plan,
            subscription?.Provider,
            updatedUser.PremiumTrialStartedAtUtc,
            updatedUser.PremiumTrialEndsAtUtc,
            NextBillingAttemptUtc: null,
            CancelAtPeriodEnd: false,
            RenewalEnabled: false,
            ManageBillingAvailable: false,
            updatedUser.PremiumTrialStartedAtUtc,
            updatedUser.PremiumTrialEndsAtUtc,
            PremiumTrialActive: true,
            PremiumTrialUsed: true,
            CanStartPremiumTrial: false,
            publicConfig.Provider,
            publicConfig.PaddleClientToken,
            availability.Providers,
            publicConfig.PaddleMonthlyPriceId,
            publicConfig.PaddleYearlyPriceId,
            TelegramStarsPrice: updatedUser.TelegramUserId is > 0 ? publicConfig.TelegramStarsPrice : null,
            AccessState: "trial",
            CheckoutBlockReason: availability.BlockReason,
            PendingCheckoutUntilUtc: availability.PendingUntilUtc,
            PaddleTransactionId: availability.PaddleTransactionId));
    }
}
