using FoodDiary.Results;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Application.Common;
using FoodDiary.Modules.Users.Contracts.Commands.InitializePendingBodyGoals;

namespace FoodDiary.Modules.Users.Application.Commands.InitializePendingBodyGoals;

public sealed class InitializePendingBodyGoalsCommandHandler(
    IBodyGoalLock goalLock,
    IUserContextService users,
    TimeProvider timeProvider,
    IUserCurrentWeightProvider weights,
    IUserCurrentWaistProvider waists)
    : IRequestHandler<InitializePendingBodyGoalsCommand, bool> {
    public async Task<bool> Handle(InitializePendingBodyGoalsCommand request, CancellationToken cancellationToken) {
        await goalLock.LockBodyGoalsAsync(request.UserId, cancellationToken);
        Result<User> result = await users.GetAccessibleUserAsync(request.UserId, cancellationToken);
        if (result.IsFailure) {
            return false;
        }
        User user = result.Value;
        DateTime now = timeProvider.GetUtcNow().UtcDateTime;
        DateOnly today = UserCalendar.DateAt(now, user.TimeZoneId);
        MeasuredWeightKg? weight = null;
        MeasuredWaistCm? waist = null;
        if (request.Weight is not null && user.DesiredWeightKg.HasValue &&
            !user.WeightGoals.Any(goal => goal.Status == WeightGoalStatus.Active)) {
            var staged = new StagedBodyMeasurement(request.MeasurementId, request.MeasurementDate, request.Weight.Value);
            weight = user.ResolveWeightForGoal(await weights.GetCurrentWeightAsync(user.Id, today, staged, cancellationToken));
        }
        if (request.Waist is not null && user.DesiredWaistCm.HasValue &&
            !user.WaistGoals.Any(goal => goal.Status == WaistGoalStatus.Active)) {
            var staged = new StagedBodyMeasurement(request.MeasurementId, request.MeasurementDate, request.Waist.Value);
            double? value = await waists.GetCurrentWaistAsync(user.Id, today, staged, cancellationToken);
            waist = value.HasValue ? MeasuredWaistCm.FromGoalValue(value.Value) : null;
        }
        bool changed = user.InitializePendingBodyGoals(weight, waist, now);
        if (changed) {
            await users.UpdateUserAsync(user, cancellationToken);
        }
        return changed;
    }
}
