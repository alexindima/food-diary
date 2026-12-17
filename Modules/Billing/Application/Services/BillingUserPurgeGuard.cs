using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Services;

internal sealed class BillingUserPurgeGuard(IBillingTransactionLock transactionLock, IStarsRefundRecoveryReadRepository recovery,
    IBillingSettlementReadRepository settlements)
    : IUserPurgeGuard {
    public async Task<bool> CanPurgeAsync(UserId userId, CancellationToken cancellationToken) {
        await transactionLock.AcquireAsync(BillingOperationLockKeys.ForUser(userId.Value), cancellationToken);
        return !await settlements.HasUnsettledPaymentAsync(userId, cancellationToken) &&
            !await recovery.HasUnresolvedRefundAsync(userId, TelegramStarsBillingState.RefundCancellationPending, cancellationToken);
    }
}
