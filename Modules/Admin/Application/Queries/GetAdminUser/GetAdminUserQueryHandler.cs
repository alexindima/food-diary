using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Admin.Application.Mappings;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.Admin.Application.Models;
using FoodDiary.Results;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;

namespace FoodDiary.Modules.Admin.Application.Queries.GetAdminUser;

public sealed class GetAdminUserQueryHandler(IAdminUserDetailReader reader, TimeProvider clock)
    : IQueryHandler<GetAdminUserQuery, Result<AdminUserModel>> {
    public async Task<Result<AdminUserModel>> Handle(
        GetAdminUserQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = UserIdParser.Parse(
            query.UserId,
            Errors.Validation.Invalid(nameof(query.UserId), "User id must not be empty."));
        if (userIdResult.IsFailure) {
            return UserIdParser.ToFailure<AdminUserModel>(userIdResult);
        }

        UserId userId = userIdResult.Value;
        DateTime nowUtc = clock.GetUtcNow().UtcDateTime;
        AdminUserDetail? detail = await reader.GetAsync(userId, nowUtc, cancellationToken);
        if (detail is null) {
            return Result.Failure<AdminUserModel>(UserErrors.NotFound(userId));
        }

        return Result.Success(detail.User.ToAdminModelWithPremiumAccess(detail.PremiumAccess, nowUtc) with {
            LatestWeightKg = detail.LatestWeightKg,
            LatestWeightDate = detail.LatestWeightDate,
            DiaryActivity = detail.DiaryActivity,
        });
    }
}
