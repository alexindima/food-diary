using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

public interface IStarsRefundRecoveryReadRepository {
    Task<bool> HasUnresolvedRefundAsync(UserId userId, string pendingMetadata, CancellationToken cancellationToken);
    Task<IReadOnlyList<UserId>> GetPendingStarsRefundsAsync(string pendingMetadata, int limit, CancellationToken cancellationToken);
}
