using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Admin.Application.Abstractions.Common;

public interface IAdminUserPremiumAccessReader {
    Task<IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel>> GetByUserIdsAsync(
        IReadOnlyCollection<UserId> userIds, CancellationToken cancellationToken);
    Task<IReadOnlyList<UserId>> GetExpiredTrialWithoutSubscriptionIdsAsync(
        DateTime nowUtc, IReadOnlyList<UserId>? includedUserIds, CancellationToken cancellationToken);
}
