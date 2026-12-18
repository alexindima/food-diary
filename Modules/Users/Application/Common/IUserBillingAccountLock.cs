using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Application.Common;

public interface IUserBillingAccountLock : IWriteCapability {
    [RequiresTransaction]
    Task LockAccountAsync(UserId userId, CancellationToken cancellationToken);
}
