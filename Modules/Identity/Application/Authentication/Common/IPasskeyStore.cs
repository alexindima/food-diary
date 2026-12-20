using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Authentication.Common;

public interface IPasskeyStore : IPasskeyReadStore, IWriteCapability {
    [RequiresTransaction]
    Task<bool> TryLockSessionAsync(UserId userId, Guid sessionId, CancellationToken cancellationToken);
    Task<bool> TryAddAsync(StoredPasskey key, CancellationToken cancellationToken);
    Task<bool> TryRemoveAsync(UserId userId, Guid id, CancellationToken cancellationToken);
    Task<bool> TryUpdateUsageAsync(StoredPasskey key, uint newCounter, DateTime nowUtc, CancellationToken cancellationToken);
    Task CreateChallengeAsync(Guid id, DateTime expiresAtUtc, CancellationToken cancellationToken);
    Task<bool> TryConsumeChallengeAsync(Guid id, DateTime nowUtc, CancellationToken cancellationToken);
}
