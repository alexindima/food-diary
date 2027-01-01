using FoodDiary.Application.Contracts.Common.Abstractions.Persistence;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Common;

public interface INotificationInboxWriter : IWriteCapability {
    Task<bool> TryMarkReadAsync(UserId owner, string? excludedType, string? category, string? snapshot, CancellationToken cancellationToken);
}
