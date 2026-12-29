using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserBodyMetricGoalReader {
    /// <summary>Reads the targets in effect immediately before the exclusive UTC end of a report.</summary>
    /// <returns>
    /// Null if the owner is unavailable or lacks current health tracking consent. Otherwise each
    /// target is independently null when no unambiguous goal covers the close, including when both are missing.
    /// </returns>
    Task<BodyMetricGoals?> ReadAtCloseAsync(UserId userId, DateTime endExclusiveUtc, CancellationToken cancellationToken);
}
