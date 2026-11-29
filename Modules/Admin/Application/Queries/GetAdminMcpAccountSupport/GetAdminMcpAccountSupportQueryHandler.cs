using FoodDiary.Mediator;
using FoodDiary.Modules.Admin.Contracts.Models;
using FoodDiary.Modules.Admin.Contracts.Queries.GetAdminMcpAccountSupport;
using FoodDiary.Modules.Admin.Contracts.Queries.LookupAdminMcpUser;
using FoodDiary.Modules.Billing.Contracts.Models;
using FoodDiary.Modules.Billing.Contracts.Queries.GetUserPremiumForSupport;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Results;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminMcpAccountSupport;

public sealed class GetAdminMcpAccountSupportQueryHandler(ISender sender)
    : IRequestHandler<GetAdminMcpAccountSupportQuery, Result<AdminMcpAccountSupportModel>> {
    public async Task<Result<AdminMcpAccountSupportModel>> Handle(GetAdminMcpAccountSupportQuery request, CancellationToken cancellationToken) {
        Result<AdminMcpUserModel> lookup = await sender.Send(new LookupAdminMcpUserQuery(request.ActorUserId, request.Email), cancellationToken);
        if (lookup.IsFailure) {
            return Result.Failure<AdminMcpAccountSupportModel>(lookup.Error);
        }

        AdminMcpUserModel user = lookup.Value;
        UserPremiumSupportModel? premium = await sender.Send(new GetUserPremiumForSupportQuery(user.UserId), cancellationToken);
        return premium is null
            ? Result.Failure<AdminMcpAccountSupportModel>(UserErrors.NotFound())
            : Result.Success(new AdminMcpAccountSupportModel(
                user.UserId, user.Email, user.IsActive, premium.IsEmailConfirmed, premium.IsPremium, premium.HasPremiumRoleAccess,
                premium.HasSubscriptionAccess, premium.SubscriptionProvider, premium.SubscriptionStatus, premium.SubscriptionPeriodEndUtc,
                premium.SubscriptionCancelsAtPeriodEnd, premium.IsTrialActive, premium.TrialEndsAtUtc,
                premium.IsManualPremiumActive, premium.ManualPremiumEndsAtUtc));
    }
}
