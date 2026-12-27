using FoodDiary.Modules.Users.Access.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Application.Common;

// The access check loads and tracks the aggregate, so waiting until the measurement read would be too late.
internal sealed class BodyGoalAccess(IBodyGoalLock goalLock, IUserContextService users) : ICurrentUserAccessService {
    public async Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default) {
        await goalLock.LockBodyGoalsAsync(userId, cancellationToken);
        return await users.EnsureCanAccessAsync(userId, cancellationToken);
    }
}
