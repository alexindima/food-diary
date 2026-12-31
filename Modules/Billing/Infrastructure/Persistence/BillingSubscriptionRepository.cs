using FoodDiary.Modules.Billing.Application.Abstractions.Common;
using FoodDiary.Modules.Billing.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.Modules.Billing.Infrastructure.Persistence;

public sealed class BillingSubscriptionRepository(DbSet<BillingSubscription> subscriptions, DbSet<BillingPayment> payments,
    Func<CancellationToken, Task>? synchronizeTransactionAsync = null)
    : IBillingSubscriptionReadModelRepository, IBillingSubscriptionWriteRepository, IStarsRefundRecoveryReadRepository, IBillingSettlementReadRepository {
    public async Task<bool> HasUnsettledPaymentAsync(UserId userId, CancellationToken cancellationToken) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions.AsNoTracking().AnyAsync(item => item.UserId == userId &&
                ((item.Provider == BillingProviderNames.TelegramStars && item.Status == BillingSubscription.PendingCheckoutStatus &&
                    item.ExternalSubscriptionId != null) ||
                 (item.Provider == BillingProviderNames.YooKassa && item.RenewalAttemptKey != null)), cancellationToken) ||
            await payments.AsNoTracking().AnyAsync(item => item.UserId == userId && item.Provider == BillingProviderNames.YooKassa &&
                item.Kind == BillingPaymentKinds.Renewal && (item.Status == "pending" || item.Status == "past_due"), cancellationToken);
    }

    public async Task<bool> HasUnresolvedRefundAsync(UserId userId, string pendingMetadata, CancellationToken cancellationToken) {
        await SynchronizeTransactionAsync(cancellationToken);
        // An early refund still needs its payment even when recovery cannot call the provider yet.
        return await subscriptions.AsNoTracking().AnyAsync(item => item.UserId == userId &&
                item.Provider == BillingProviderNames.TelegramStars && item.ProviderMetadataJson == pendingMetadata, cancellationToken) ||
            await payments.AsNoTracking().AnyAsync(item => item.UserId == userId && item.Provider == BillingProviderNames.TelegramStars &&
                item.Kind == BillingPaymentKinds.Refund && item.CurrentPeriodEndUtc == null, cancellationToken);
    }

    public async Task<IReadOnlyList<UserId>> GetPendingStarsRefundsAsync(string pendingMetadata, int limit, CancellationToken cancellationToken) {
        await SynchronizeTransactionAsync(cancellationToken);
        // Compare jsonb in PostgreSQL. Vary the bounded sample so a failing first cohort
        // cannot monopolize every run. Legacy refund-first rows could contain the renewal
        // charge in the agreement field. Only a confirmed first transaction can authorize it.
        return await subscriptions.AsNoTracking()
            .Where(item => item.Provider == BillingProviderNames.TelegramStars && item.ProviderMetadataJson == pendingMetadata &&
                item.CurrentPeriodEndUtc != null && item.ExternalSubscriptionId != null && item.ExternalPaymentMethodId != null &&
                payments.Any(payment => payment.Provider == item.Provider && payment.ExternalPaymentId == item.ExternalPaymentMethodId &&
                    payment.Kind == BillingPaymentKinds.Transaction && payment.UserId == item.UserId &&
                    payment.BillingSubscriptionId == item.Id && payment.ExternalSubscriptionId == item.ExternalSubscriptionId &&
                    payment.ExternalCustomerId == item.ExternalCustomerId))
            .OrderBy(_ => EF.Functions.Random())
            .Take(limit)
            .Select(item => item.UserId)
            .ToListAsync(cancellationToken);
    }

    public async Task<BillingSubscription?> GetByUserIdAsync(UserId userId, CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions
            .FirstOrDefaultAsync(subscription => subscription.UserId == userId, cancellationToken);
    }

    public async Task<BillingSubscriptionOverviewReadModel?> GetOverviewReadModelByUserIdAsync(
        UserId userId,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await OverviewForUser(userId).FirstOrDefaultAsync(cancellationToken);
    }

    internal IQueryable<BillingSubscriptionOverviewReadModel> OverviewForUser(UserId userId) =>
        subscriptions
            .AsNoTracking()
            .Where(subscription => subscription.UserId == userId)
            .Select(subscription => new BillingSubscriptionOverviewReadModel(
                subscription.Id,
                subscription.UserId.Value,
                subscription.Provider,
                subscription.ExternalCustomerId,
                subscription.Plan,
                subscription.Status,
                subscription.CurrentPeriodStartUtc,
                subscription.CurrentPeriodEndUtc,
                subscription.CancelAtPeriodEnd,
                subscription.NextBillingAttemptUtc,
                subscription.ExternalSubscriptionId,
                payments.Any(payment => payment.UserId == userId &&
                    (payment.Status == "active" || payment.Status == "paid" || payment.Status == "completed" ||
                        payment.Status == "succeeded" || payment.Status == "refunded")),
                subscription.ModifiedOnUtc ?? subscription.CreatedOnUtc,
                subscription.Provider == BillingProviderNames.Paddle && subscription.Status == BillingSubscription.PendingCheckoutStatus
                    ? payments.Where(payment => payment.UserId == userId && payment.BillingSubscriptionId == subscription.Id &&
                            payment.Provider == subscription.Provider && payment.Kind == BillingPaymentKinds.Checkout)
                        .OrderByDescending(payment => payment.CreatedOnUtc).ThenByDescending(payment => payment.Id)
                        .Select(payment => payment.Status == BillingSubscription.PendingCheckoutStatus &&
                            payment.ExternalCustomerId == subscription.ExternalCustomerId && payment.Plan == subscription.Plan &&
                            payment.ExternalPriceId == subscription.ExternalPriceId &&
                            payment.CreatedOnUtc >= (subscription.ModifiedOnUtc ?? subscription.CreatedOnUtc)
                                ? payment.ExternalPaymentId : null)
                        .FirstOrDefault()
                    : null));

    public async Task<BillingSubscription?> GetByExternalCustomerIdAsync(
        string provider,
        string externalCustomerId,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions
            .FirstOrDefaultAsync(
                subscription => subscription.Provider == provider && subscription.ExternalCustomerId == externalCustomerId,
                cancellationToken);
    }

    public async Task<BillingSubscription?> GetByExternalSubscriptionIdAsync(
        string provider,
        string externalSubscriptionId,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions
            .FirstOrDefaultAsync(
                subscription => subscription.Provider == provider && subscription.ExternalSubscriptionId == externalSubscriptionId,
                cancellationToken);
    }

    public async Task<BillingSubscription?> GetByExternalPaymentMethodIdAsync(
        string provider,
        string externalPaymentMethodId,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions
            .FirstOrDefaultAsync(
                subscription => subscription.Provider == provider && subscription.ExternalPaymentMethodId == externalPaymentMethodId,
                cancellationToken);
    }

    public async Task<IReadOnlyList<BillingSubscription>> GetDueForRenewalAsync(
        string provider,
        DateTime dueAtUtc,
        int limit,
        CancellationToken cancellationToken = default) {
        await SynchronizeTransactionAsync(cancellationToken);
        return await subscriptions
            .Where(subscription =>
                subscription.Provider == provider &&
                !subscription.CancelAtPeriodEnd &&
                subscription.ExternalPaymentMethodId != null &&
                subscription.NextBillingAttemptUtc != null &&
                subscription.NextBillingAttemptUtc <= dueAtUtc &&
                (subscription.Status == "active" ||
                    subscription.Status == "trialing" ||
                    subscription.Status == "past_due"))
            .OrderBy(subscription => subscription.NextBillingAttemptUtc)
            .Take(limit)
            .ToListAsync(cancellationToken);
    }

    public Task<BillingSubscription> AddAsync(
        BillingSubscription subscription,
        CancellationToken cancellationToken = default) {
        subscriptions.Add(subscription);
        return Task.FromResult(subscription);
    }

    public Task UpdateAsync(BillingSubscription subscription, CancellationToken cancellationToken = default) {
        // Access synchronization can update a subscription created by this same webhook before its first save.
        if (subscriptions.Entry(subscription).State != EntityState.Added) {
            subscriptions.Update(subscription);
        }
        return Task.CompletedTask;
    }

    private Task SynchronizeTransactionAsync(CancellationToken cancellationToken) =>
        synchronizeTransactionAsync?.Invoke(cancellationToken) ?? Task.CompletedTask;
}
