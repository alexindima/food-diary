using FoodDiary.Mediator;
using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Contracts.Queries.GetUserPremiumForSupport;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Contracts.Queries.GetUserBillingProfileIncludingDeleted;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Billing.Application.Queries.GetUserPremiumForSupport;

public sealed class GetUserPremiumForSupportQueryHandler(
    ISender sender, IBillingSubscriptionReadModelRepository subscriptions, TimeProvider clock)
    : IRequestHandler<GetUserPremiumForSupportQuery, UserPremiumSupportModel?> {
    public async Task<UserPremiumSupportModel?> Handle(GetUserPremiumForSupportQuery request, CancellationToken cancellationToken) {
        Result<UserId> parsedUserId = UserIdParser.Parse(request.UserId);
        if (parsedUserId.IsFailure) {
            return null;
        }
        UserId userId = parsedUserId.Value;
        UserBillingProfileModel? user = await sender.Send(new GetUserBillingProfileIncludingDeletedQuery(userId), cancellationToken);
        if (user is null or { IsDeleted: true }) {
            return null;
        }

        BillingSubscriptionOverviewReadModel? subscription = await subscriptions.GetOverviewReadModelByUserIdAsync(userId, cancellationToken);
        var access = BillingPremiumAccessSnapshot.Evaluate(user, subscription, clock.GetUtcNow().UtcDateTime);
        return new UserPremiumSupportModel(
            user.IsEmailConfirmed, user.IsActive && access.IsPremium, access.HasPremiumRoleAccess,
            access.HasSubscriptionAccess, subscription?.Provider, subscription?.Status, subscription?.CurrentPeriodEndUtc,
            subscription?.CancelAtPeriodEnd ?? false, access.IsTrialActive, user.PremiumTrialEndsAtUtc,
            access.IsManualPremiumActive, user.ManualPremiumEndsAtUtc);
    }
}
