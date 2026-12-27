using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Cycles.Application.Queries.GetCyclePrivacy;

public sealed class GetCyclePrivacyQueryHandler(
    ICycleReadModelRepository cycleRepository,
    ICurrentUserAccessService currentUserAccessService)
    : IQueryHandler<GetCyclePrivacyQuery, Result<CyclePrivacyReadModel?>> {
    public async Task<Result<CyclePrivacyReadModel?>> Handle(GetCyclePrivacyQuery query, CancellationToken cancellationToken) {
        Result<UserId> userId = await CurrentUserAccessResolver.ResolveAsync(query.UserId, currentUserAccessService, cancellationToken);
        if (userId.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<CyclePrivacyReadModel?>(userId);
        }

        return Result.Success(await cycleRepository.GetPrivacyAsync(userId.Value, cancellationToken));
    }
}
