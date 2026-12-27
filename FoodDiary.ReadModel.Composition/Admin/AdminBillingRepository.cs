using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed partial class AdminBillingRepository(ICompositionReadContext context) : IAdminBillingRepository {
    private const string LikeEscapeCharacter = "\\";

    public async Task<(IReadOnlyList<AdminBillingSubscriptionReadModel> Items, int TotalItems)> GetSubscriptionsAsync(
        AdminBillingListFilter filter,
        CancellationToken cancellationToken = default) {
        var query =
            from subscription in context.BillingSubscriptions.AsNoTracking()
            join user in context.Users.AsNoTracking() on subscription.UserId equals user.Id
            select new { subscription, user };

        if (!string.IsNullOrWhiteSpace(filter.Provider)) {
            query = query.AsNoTracking().Where(item => item.subscription.Provider == filter.Provider);
        }

        if (!string.IsNullOrWhiteSpace(filter.Status)) {
            query = query.AsNoTracking().Where(item => item.subscription.Status == filter.Status);
        }

        if (filter.FromUtc.HasValue) {
            query = query.AsNoTracking().Where(item => item.subscription.CreatedOnUtc >= filter.FromUtc.Value);
        }

        if (filter.ToUtc.HasValue) {
            query = query.AsNoTracking().Where(item => item.subscription.CreatedOnUtc <= filter.ToUtc.Value);
        }

        if (!string.IsNullOrWhiteSpace(filter.Search)) {
            string term = BuildSearchPattern(filter.Search);
            bool hasId = Guid.TryParse(filter.Search.Trim(), out Guid recordId);
            var userId = new UserId(recordId);
            query = query.AsNoTracking().Where(item =>
                (hasId && (item.subscription.Id == recordId || item.user.Id == userId)) ||
                (item.user.Email != null && EF.Functions.ILike(item.user.Email, term, LikeEscapeCharacter)) ||
                EF.Functions.ILike(item.subscription.ExternalCustomerId, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(item.subscription.ExternalSubscriptionId ?? string.Empty, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(item.subscription.ExternalPaymentMethodId ?? string.Empty, term, LikeEscapeCharacter));
        }

        int total = await query.AsNoTracking().CountAsync(cancellationToken);
        var ordered = filter.Sort switch {
            "email-asc" => query.OrderBy(item => item.user.Email == null).ThenBy(item => item.user.Email),
            "email-desc" => query.OrderBy(item => item.user.Email == null).ThenByDescending(item => item.user.Email),
            "provider-asc" => query.OrderBy(item => item.subscription.Provider),
            "provider-desc" => query.OrderByDescending(item => item.subscription.Provider),
            "plan-asc" => query.OrderBy(item => item.subscription.Plan == null).ThenBy(item => item.subscription.Plan),
            "plan-desc" => query.OrderBy(item => item.subscription.Plan == null).ThenByDescending(item => item.subscription.Plan),
            "status-asc" => query.OrderBy(item => item.subscription.Status),
            "status-desc" => query.OrderByDescending(item => item.subscription.Status),
            "period-asc" => query.OrderBy(item => item.subscription.CurrentPeriodStartUtc == null).ThenBy(item => item.subscription.CurrentPeriodStartUtc),
            "period-desc" => query.OrderBy(item => item.subscription.CurrentPeriodStartUtc == null).ThenByDescending(item => item.subscription.CurrentPeriodStartUtc),
            "next-charge-asc" => query.OrderBy(item => item.subscription.NextBillingAttemptUtc == null).ThenBy(item => item.subscription.NextBillingAttemptUtc),
            "next-charge-desc" => query.OrderBy(item => item.subscription.NextBillingAttemptUtc == null).ThenByDescending(item => item.subscription.NextBillingAttemptUtc),
            "updated-asc" => query.OrderBy(item => item.subscription.LastSyncedAtUtc ?? item.subscription.ModifiedOnUtc ?? item.subscription.CreatedOnUtc),
            "updated-desc" => query.OrderByDescending(item => item.subscription.LastSyncedAtUtc ?? item.subscription.ModifiedOnUtc ?? item.subscription.CreatedOnUtc),
            _ => query.OrderByDescending(item => item.subscription.CreatedOnUtc),
        };
        List<AdminBillingSubscriptionReadModel> items = await ordered
            .ThenByDescending(item => item.subscription.Id)
            .Skip(GetSkipCount(filter))
            .Take(filter.Limit)
            .Select(item => new AdminBillingSubscriptionReadModel(
                item.subscription.Id,
                item.user.Id.Value,
                item.user.Email,
                item.subscription.Provider,
                item.subscription.ExternalCustomerId,
                item.subscription.ExternalSubscriptionId,
                item.subscription.ExternalPaymentMethodId,
                item.subscription.ExternalPriceId,
                item.subscription.Plan,
                item.subscription.Status,
                item.subscription.CurrentPeriodStartUtc,
                item.subscription.CurrentPeriodEndUtc,
                item.subscription.CancelAtPeriodEnd,
                item.subscription.NextBillingAttemptUtc,
                item.subscription.LastWebhookEventId,
                item.subscription.LastSyncedAtUtc,
                item.subscription.CreatedOnUtc,
                item.subscription.ModifiedOnUtc))
            .ToListAsync(cancellationToken);

        return (items, total);
    }

    public async Task<(IReadOnlyList<AdminBillingPaymentReadModel> Items, int TotalItems)> GetPaymentsAsync(
        AdminBillingListFilter filter,
        CancellationToken cancellationToken = default) {
        var query =
            from payment in context.BillingPayments.AsNoTracking()
            join user in context.Users.AsNoTracking() on payment.UserId equals user.Id
            select new { payment, user };
        if (!string.IsNullOrWhiteSpace(filter.Provider)) {
            query = query.AsNoTracking().Where(item => item.payment.Provider == filter.Provider);
        }
        if (!string.IsNullOrWhiteSpace(filter.Status)) {
            query = query.AsNoTracking().Where(item => item.payment.Status == filter.Status);
        }
        if (!string.IsNullOrWhiteSpace(filter.Kind)) {
            query = query.AsNoTracking().Where(item => item.payment.Kind == filter.Kind);
        }
        if (filter.FromUtc.HasValue) {
            query = query.AsNoTracking().Where(item => item.payment.CreatedOnUtc >= filter.FromUtc.Value);
        }
        if (filter.ToUtc.HasValue) {
            query = query.AsNoTracking().Where(item => item.payment.CreatedOnUtc <= filter.ToUtc.Value);
        }
        if (!string.IsNullOrWhiteSpace(filter.Search)) {
            string term = BuildSearchPattern(filter.Search);
            bool hasId = Guid.TryParse(filter.Search.Trim(), out Guid recordId);
            var userId = new UserId(recordId);
            query = query.AsNoTracking().Where(item =>
                (hasId && (item.payment.Id == recordId || item.payment.BillingSubscriptionId == recordId || item.user.Id == userId)) ||
                (item.user.Email != null && EF.Functions.ILike(item.user.Email, term, LikeEscapeCharacter)) ||
                EF.Functions.ILike(item.payment.ExternalPaymentId, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(item.payment.ExternalCustomerId ?? string.Empty, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(item.payment.ExternalSubscriptionId ?? string.Empty, term, LikeEscapeCharacter));
        }
        int total = await query.AsNoTracking().CountAsync(cancellationToken);
        var ordered = filter.Sort switch {
            "created-asc" => query.OrderBy(item => item.payment.CreatedOnUtc),
            "created-desc" => query.OrderByDescending(item => item.payment.CreatedOnUtc),
            "email-asc" => query.OrderBy(item => item.user.Email == null).ThenBy(item => item.user.Email),
            "email-desc" => query.OrderBy(item => item.user.Email == null).ThenByDescending(item => item.user.Email),
            "provider-asc" => query.OrderBy(item => item.payment.Provider),
            "provider-desc" => query.OrderByDescending(item => item.payment.Provider),
            "kind-asc" => query.OrderBy(item => item.payment.Kind),
            "kind-desc" => query.OrderByDescending(item => item.payment.Kind),
            "status-asc" => query.OrderBy(item => item.payment.Status),
            "status-desc" => query.OrderByDescending(item => item.payment.Status),
            "amount-asc" => query.OrderBy(item => item.payment.Amount == null).ThenBy(item => item.payment.Amount),
            "amount-desc" => query.OrderBy(item => item.payment.Amount == null).ThenByDescending(item => item.payment.Amount),
            _ => query.OrderByDescending(item => item.payment.CreatedOnUtc),
        };
        List<AdminBillingPaymentReadModel> items = await ordered
            .ThenByDescending(item => item.payment.Id)
            .Skip(GetSkipCount(filter))
            .Take(filter.Limit)
            .Select(item => new AdminBillingPaymentReadModel(
                item.payment.Id,
                item.user.Id.Value,
                item.user.Email,
                item.payment.BillingSubscriptionId,
                item.payment.Provider,
                item.payment.ExternalPaymentId,
                item.payment.ExternalCustomerId,
                item.payment.ExternalSubscriptionId,
                item.payment.ExternalPaymentMethodId,
                item.payment.ExternalPriceId,
                item.payment.Plan,
                item.payment.Status,
                item.payment.Kind,
                item.payment.Amount,
                item.payment.Currency,
                item.payment.CurrentPeriodStartUtc,
                item.payment.CurrentPeriodEndUtc,
                item.payment.WebhookEventId,
                item.payment.ProviderMetadataJson,
                item.payment.CreatedOnUtc,
                item.payment.ModifiedOnUtc,
                item.payment.Tax, item.payment.Fee, item.payment.Earnings,
                item.payment.PayoutCurrency, item.payment.PayoutEarnings))
            .ToListAsync(cancellationToken);
        return (items, total);
    }

    public async Task<(IReadOnlyList<AdminBillingWebhookEventReadModel> Items, int TotalItems)> GetWebhookEventsAsync(
        AdminBillingListFilter filter,
        CancellationToken cancellationToken = default) {
        IQueryable<BillingWebhookEvent> query = context.BillingWebhookEvents.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(filter.Provider)) {
            query = query.AsNoTracking().Where(webhookEvent => webhookEvent.Provider == filter.Provider);
        }

        if (!string.IsNullOrWhiteSpace(filter.Status)) {
            query = query.AsNoTracking().Where(webhookEvent => webhookEvent.Status == filter.Status);
        }

        if (filter.FromUtc.HasValue) {
            query = query.AsNoTracking().Where(webhookEvent => webhookEvent.ReceivedAtUtc >= filter.FromUtc.Value);
        }

        if (filter.ToUtc.HasValue) {
            query = query.AsNoTracking().Where(webhookEvent => webhookEvent.ReceivedAtUtc <= filter.ToUtc.Value);
        }

        if (!string.IsNullOrWhiteSpace(filter.Search)) {
            string term = BuildSearchPattern(filter.Search);
            bool hasId = Guid.TryParse(filter.Search.Trim(), out Guid recordId);
            query = query.AsNoTracking().Where(webhookEvent =>
                (hasId && webhookEvent.Id == recordId) ||
                EF.Functions.ILike(webhookEvent.EventId, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(webhookEvent.EventType, term, LikeEscapeCharacter) ||
                EF.Functions.ILike(webhookEvent.ExternalObjectId ?? string.Empty, term, LikeEscapeCharacter));
        }

        int total = await query.AsNoTracking().CountAsync(cancellationToken);
        IOrderedQueryable<BillingWebhookEvent> ordered = filter.Sort switch {
            "processed-asc" => query.OrderBy(item => item.ProcessedAtUtc ?? item.ReceivedAtUtc),
            "processed-desc" => query.OrderByDescending(item => item.ProcessedAtUtc ?? item.ReceivedAtUtc),
            "provider-asc" => query.OrderBy(item => item.Provider),
            "provider-desc" => query.OrderByDescending(item => item.Provider),
            "event-asc" => query.OrderBy(item => item.EventType),
            "event-desc" => query.OrderByDescending(item => item.EventType),
            "status-asc" => query.OrderBy(item => item.Status),
            "status-desc" => query.OrderByDescending(item => item.Status),
            _ => query.OrderByDescending(item => item.ReceivedAtUtc),
        };
        List<AdminBillingWebhookEventReadModel> items = await ordered
            .ThenByDescending(item => item.Id)
            .AsNoTracking()
            .Skip(GetSkipCount(filter))
            .Take(filter.Limit)
            .Select(webhookEvent => new AdminBillingWebhookEventReadModel(
                webhookEvent.Id,
                webhookEvent.Provider,
                webhookEvent.EventId,
                webhookEvent.EventType,
                webhookEvent.ExternalObjectId,
                webhookEvent.Status,
                webhookEvent.ProcessedAtUtc,
                webhookEvent.PayloadJson,
                webhookEvent.ErrorMessage,
                webhookEvent.CreatedOnUtc,
                webhookEvent.ModifiedOnUtc,
                webhookEvent.ReceivedAtUtc,
                webhookEvent.AttemptCount,
                webhookEvent.NextAttemptAtUtc))
            .ToListAsync(cancellationToken);

        return (items, total);
    }

    public async Task<AdminBillingRevenueSummaryReadModel> GetRevenueSummaryAsync(
        DateTime fromUtc,
        DateTime toUtc,
        CancellationToken cancellationToken = default) {
        IReadOnlyList<AdminBillingRevenueCurrencyReadModel> currencies = await GetRevenueCurrenciesAsync(fromUtc, toUtc, cancellationToken);
        int renewalRecords = await context.BillingPayments.AsNoTracking().CountAsync(payment =>
            payment.Kind == BillingPaymentKinds.Renewal && (payment.OccurredAtUtc ?? payment.CreatedOnUtc) >= fromUtc &&
            (payment.OccurredAtUtc ?? payment.CreatedOnUtc) < toUtc, cancellationToken);
        int cancellations = await context.BillingSubscriptions.AsNoTracking().CountAsync(subscription =>
            subscription.CancelAtPeriodEnd && subscription.CurrentPeriodEndUtc >= fromUtc && subscription.CurrentPeriodEndUtc < toUtc,
            cancellationToken);
        return new AdminBillingRevenueSummaryReadModel(fromUtc, toUtc, currencies, renewalRecords, cancellations);
    }

    public async Task<IReadOnlyList<AdminBillingRevenueCurrencyReadModel>> GetRevenueCurrenciesAsync(
        DateTime fromUtc,
        DateTime toUtc,
        CancellationToken cancellationToken = default) {
        var rows = await context.BillingPayments
            .AsNoTracking()
            .Where(payment =>
                (payment.OccurredAtUtc ?? payment.CreatedOnUtc) >= fromUtc &&
                (payment.OccurredAtUtc ?? payment.CreatedOnUtc) < toUtc &&
                payment.Amount != null &&
                payment.Currency != null &&
                (payment.Kind == BillingPaymentKinds.Transaction ||
                    payment.Kind == BillingPaymentKinds.Refund ||
                    payment.Kind == BillingPaymentKinds.Credit ||
                    payment.Kind == BillingPaymentKinds.Chargeback ||
                    payment.Kind == BillingPaymentKinds.ChargebackReverse ||
                    payment.Kind == BillingPaymentKinds.CreditReverse))
            .GroupBy(payment => payment.Currency!)
            .Select(group => new {
                Currency = group.Key,
                Gross = group.Where(payment =>
                        payment.Kind == BillingPaymentKinds.Transaction && payment.Status == "completed")
                    .Sum(payment => payment.Amount ?? 0m),
                Refunds = -group.Where(payment =>
                        payment.Kind == BillingPaymentKinds.Refund || payment.Kind == BillingPaymentKinds.Credit)
                    .Sum(payment => payment.Amount ?? 0m),
                Chargebacks = -group.Where(payment => payment.Kind == BillingPaymentKinds.Chargeback)
                    .Sum(payment => payment.Amount ?? 0m),
                Reversals = group.Where(payment =>
                        payment.Kind == BillingPaymentKinds.ChargebackReverse || payment.Kind == BillingPaymentKinds.CreditReverse)
                    .Sum(payment => payment.Amount ?? 0m),
                SuccessfulPayments = group.Count(payment =>
                    payment.Kind == BillingPaymentKinds.Transaction && payment.Status == "completed"),
                Tax = group.Where(payment =>
                        payment.Kind == BillingPaymentKinds.Transaction && payment.Status == "completed")
                    .Sum(payment => payment.Tax ?? 0m),
                PaddleFees = group.Sum(payment => payment.Fee ?? 0m),
                PaddleEarnings = group.Sum(payment => payment.Earnings ?? 0m),
                EarningsTrackedPayments = group.Count(payment =>
                    payment.Kind == BillingPaymentKinds.Transaction &&
                    payment.Status == "completed" &&
                    payment.Earnings != null),
            })
            .OrderBy(row => row.Currency)
            .ToListAsync(cancellationToken);

        return [.. rows.Select(row => new AdminBillingRevenueCurrencyReadModel(
                row.Currency,
                row.Gross,
                row.Refunds,
                row.Chargebacks,
                row.Reversals,
                row.Gross - row.Refunds - row.Chargebacks + row.Reversals,
                row.SuccessfulPayments,
                row.Tax,
                row.PaddleFees,
                row.PaddleEarnings,
                row.EarningsTrackedPayments))];
    }

    private static int GetSkipCount(AdminBillingListFilter filter) =>
        (filter.Page - 1) * filter.Limit;

    private static string BuildSearchPattern(string value) =>
        $"%{EscapeLikePattern(value)}%";

    private static string EscapeLikePattern(string value) {
        return value
            .Trim()
            .Replace("\\", "\\\\", StringComparison.Ordinal)
            .Replace("%", "\\%", StringComparison.Ordinal)
            .Replace("_", "\\_", StringComparison.Ordinal);
    }
}
