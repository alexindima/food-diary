using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

/// <summary>Validates a queued reminder against the goal owner's current schedule and local day.</summary>
public interface IWeeklyGoalPushEligibility {
    Task<bool> CanDeliverAsync(UserId userId, string? referenceId, DateTime nowUtc, CancellationToken cancellationToken);
}
