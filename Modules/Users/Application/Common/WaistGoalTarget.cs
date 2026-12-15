using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;

namespace FoodDiary.Modules.Users.Application.Common;

internal static class WaistGoalTarget {
    public static async Task<bool> ApplyAsync(
        User user,
        double? targetCm,
        IUserCurrentWaistProvider measurements,
        TimeProvider clock,
        CancellationToken cancellationToken) {
        bool sameTarget = targetCm == user.DesiredWaistCm;
        double? baseline = user.WaistGoals.SingleOrDefault(goal => goal.Status == WaistGoalStatus.Active)?.StartWaistCm;
        if (sameTarget && (targetCm is null || baseline.HasValue)) {
            return false;
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        DateOnly today = UserCalendar.DateAt(now, user.TimeZoneId);
        double? value = await measurements.GetCurrentWaistAsync(user.Id, today, cancellationToken) ?? baseline;
        MeasuredWaistCm? waist = value.HasValue ? MeasuredWaistCm.FromGoalValue(value.Value) : null;
        if (sameTarget) {
            return user.InitializePendingBodyGoals(weight: null, waist, now);
        }

        if (targetCm is null) {
            user.CancelWaistGoalWithMeasurement(now, baseline.HasValue ? waist : null);
        } else if (waist is not null) {
            user.StartWaistGoalWithMeasurements(DesiredWaistCm.Create(targetCm.Value), waist, now);
        } else {
            user.UpdateDesiredWaist(targetCm);
        }
        return true;
    }
}
