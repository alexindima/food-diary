using FoodDiary.Modules.Cycles.Application.Abstractions.Common;
using FoodDiary.Modules.Cycles.Application.Abstractions.Models;
using FoodDiary.Modules.Cycles.Application.Mappings;
using FoodDiary.Modules.Cycles.Application.Services;
using FoodDiary.Modules.Cycles.Contracts.Queries.GetCurrentCycle;
using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Results;
using FoodDiary.Modules.Cycles.Contracts.Models;
using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Cycles.Application.Queries.GetCurrentCycle;

public sealed class GetCurrentCycleQueryHandler(
    ICycleReadModelRepository cycleRepository,
    ICurrentUserAccessService currentUserAccessService,
    IUserLocalDayReader calendar,
    TimeProvider timeProvider)
    : IQueryHandler<GetCurrentCycleQuery, Result<CycleModel?>> {
    public async Task<Result<CycleModel?>> Handle(
        GetCurrentCycleQuery query,
        CancellationToken cancellationToken) {
        Result<UserId> userIdResult = await CurrentUserAccessResolver.ResolveAsync(
            query.UserId,
            currentUserAccessService,
            cancellationToken);
        if (userIdResult.IsFailure) {
            return CurrentUserAccessResolver.ToFailure<CycleModel?>(userIdResult);
        }

        DateOnly currentDate = query.CurrentDate ?? await calendar.GetCurrentDayAsync(userIdResult.Value, cancellationToken);

        UserId userId = userIdResult.Value;
        CycleProfileReadModel? profile = await cycleRepository.GetCurrentReadModelAsync(userId, cancellationToken);
        return Result.Success(profile?.ToModel(CyclePredictionService.CalculatePredictions(profile, currentDate: currentDate, timeProvider: timeProvider), currentDate));
    }
}
