using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Abstractions.Common;

public interface IBillingSettlementReadRepository {
    Task<bool> HasUnsettledPaymentAsync(UserId userId, CancellationToken cancellationToken);
}
