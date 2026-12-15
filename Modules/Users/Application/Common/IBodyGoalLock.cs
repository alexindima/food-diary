using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Application.Common;

public interface IBodyGoalLock {
    [RequiresTransaction]
    Task LockBodyGoalsAsync(UserId userId, CancellationToken cancellationToken);
}
