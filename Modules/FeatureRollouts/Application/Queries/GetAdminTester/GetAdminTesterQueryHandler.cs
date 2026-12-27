using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Results;
using FoodDiary.Modules.FeatureRollouts.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Access.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.FeatureRollouts.Application.Queries.GetAdminTester;

public sealed class GetAdminTesterQueryHandler(IFeatureRolloutReader reader)
    : IQueryHandler<GetAdminTesterQuery, Result<bool>> {
    public async Task<Result<bool>> Handle(GetAdminTesterQuery query, CancellationToken cancellationToken) {
        Result<UserId> target = UserIdParser.Parse(query.UserId, Errors.Validation.Invalid("userId", "User id must not be empty."));
        if (target.IsFailure) {
            return UserIdParser.ToFailure<bool>(target);
        }
        bool? isTester = await reader.GetTesterAsync(query.UserId, cancellationToken);
        return isTester.HasValue
            ? Result.Success(isTester.Value)
            : Result.Failure<bool>(UserErrors.NotFound(target.Value));
    }
}
