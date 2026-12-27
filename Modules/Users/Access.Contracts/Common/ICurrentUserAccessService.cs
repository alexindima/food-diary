using FoodDiary.Results;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Access.Contracts.Common;

public interface ICurrentUserAccessService {
    Task<Error?> EnsureCanAccessAsync(UserId userId, CancellationToken cancellationToken = default);
}
