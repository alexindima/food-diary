using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Application.Common;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Billing.Application.Services;

internal sealed class BillingUserPurgeGuard(IBillingTransactionLock transactionLock, IStarsRefundRecoveryReadRepository recovery,
    IBillingSettlementReadRepository settlements, IBillingSubscriptionReadModelRepository subscriptions,
    IBillingWebhookEventReadRepository inbox)
    : IUserPurgeGuard {
    public async Task<bool> CanPurgeAsync(UserId userId, CancellationToken cancellationToken) {
        await transactionLock.AcquireAsync(BillingOperationLockKeys.ForUser(userId.Value), cancellationToken);
        if (await settlements.HasUnsettledPaymentAsync(userId, cancellationToken) ||
            await recovery.HasUnresolvedRefundAsync(userId, TelegramStarsBillingState.RefundCancellationPending, cancellationToken)) {
            return false;
        }
        BillingSubscriptionOverviewReadModel? current = await subscriptions.GetOverviewReadModelByUserIdAsync(userId, cancellationToken);
        return current is not { Provider: BillingProviderNames.Stripe or BillingProviderNames.Paddle } ||
            !await inbox.HasPendingActivationAsync(current.Provider, current.ExternalCustomerId, cancellationToken);
    }
}
