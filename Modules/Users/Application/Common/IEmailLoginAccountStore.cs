using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Application.Common;

public interface IEmailLoginAccountStore : IWriteCapability {
    Task<EmailLoginAccount?> FindAsync(string email, CancellationToken cancellationToken);

    [RequiresTransaction]
    Task LockAsync(UserId userId, CancellationToken cancellationToken);
}
