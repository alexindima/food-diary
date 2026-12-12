using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface IWebPushSubscriptionLock {
    [RequiresTransaction]
    Task LockUserAsync(UserId userId, CancellationToken cancellationToken);
}
