using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Identity.Application.Abstractions.Authentication.Common;

public interface IPasskeyReadStore {
    Task<StoredPasskey?> GetByCredentialIdAsync(string credentialId, CancellationToken cancellationToken);
    Task<IReadOnlyList<StoredPasskey>> ListAsync(UserId userId, CancellationToken cancellationToken);
}
