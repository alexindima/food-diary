using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Contracts.Common;

/// <summary>Checks the current session and phase for one queued fasting notification.</summary>
public interface IFastingPushEligibility {
    Task<bool> IsCurrentAsync(UserId userId, string type, string? referenceId, DateTime nowUtc, CancellationToken cancellationToken);
}
