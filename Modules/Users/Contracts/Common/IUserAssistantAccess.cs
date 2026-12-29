using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserAssistantAccess {
    Task<UserAssistantAccess?> ReadAsync(UserId owner, CancellationToken cancellationToken);
    Task<UserAssistantAccess?> LockAsync(UserId owner, CancellationToken cancellationToken);
}
