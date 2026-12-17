using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

/// <summary>Reserve the owner's lifecycle in the purge transaction before locking the user row.</summary>
public interface IUserPurgeGuard {
    Task<bool> CanPurgeAsync(UserId userId, CancellationToken cancellationToken);
}
