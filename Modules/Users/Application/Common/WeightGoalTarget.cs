using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Enums;

namespace FoodDiary.Modules.Users.Application.Common;

internal static class WeightGoalTarget {
    public static async Task<bool> ApplyAsync(
        User user,
        double? targetKg,
        IUserCurrentWeightProvider weights,
        TimeProvider clock,
        CancellationToken cancellationToken) {
        bool sameTarget = targetKg == user.DesiredWeightKg;
        bool active = user.WeightGoals.Any(goal => goal.Status == WeightGoalStatus.Active);
        if (sameTarget && (targetKg is null || active)) {
            return false;
        }

        DateTime now = clock.GetUtcNow().UtcDateTime;
        DateOnly today = UserCalendar.DateAt(now, user.TimeZoneId);
        MeasuredWeightKg? weight = targetKg.HasValue || active
            ? user.ResolveWeightForGoal(await weights.GetCurrentWeightAsync(user.Id, today, cancellationToken))
            : null;
        if (sameTarget) {
            // An unchanged target may now have its first usable measurement or profile weight.
            return user.InitializePendingBodyGoals(weight, waist: null, now);
        }

        if (targetKg is null) {
            user.CancelWeightGoalWithMeasurement(now, weight);
        } else if (weight is not null) {
            user.StartWeightGoalWithMeasurements(DesiredWeightKg.Create(targetKg.Value), weight, now);
        } else {
            user.UpdateDesiredWeight(targetKg);
        }
        return true;
    }
}
