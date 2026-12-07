using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using Microsoft.EntityFrameworkCore;

namespace FoodDiary.ReadModel.Composition.Admin;

public sealed class AdminUserPremiumAccessReader(ICompositionReadContext context) : IAdminUserPremiumAccessReader {
    public async Task<IReadOnlyDictionary<UserId, AdminUserPremiumAccessReadModel>> GetByUserIdsAsync(
        IReadOnlyCollection<UserId> userIds, CancellationToken cancellationToken) {
        var snapshots =
            from user in context.Users.AsNoTracking()
            where userIds.Contains(user.Id)
            join subscription in context.BillingSubscriptions.AsNoTracking() on user.Id equals subscription.UserId into subscriptions
            from subscription in subscriptions.DefaultIfEmpty()
            select new {
                user.Id,
                Access = new AdminUserPremiumAccessReadModel(
                    user.PremiumTrialStartedAtUtc, user.PremiumTrialEndsAtUtc, user.ManualPremiumEndsAtUtc, user.PremiumAccessEndsAtUtc,
                    subscription == null ? null : subscription.CurrentPeriodEndUtc,
                    subscription == null ? null : subscription.Provider,
                    subscription == null ? null : subscription.Status,
                    subscription != null && subscription.PremiumRoleManagedByBilling),
            };

        return await snapshots.ToDictionaryAsync(snapshot => snapshot.Id, snapshot => snapshot.Access, cancellationToken);
    }

    public async Task<IReadOnlyList<UserId>> GetExpiredTrialWithoutSubscriptionIdsAsync(
        DateTime nowUtc, IReadOnlyList<UserId>? includedUserIds, CancellationToken cancellationToken) {
        IQueryable<User> accounts = context.Users.AsNoTracking().Where(user => user.PremiumTrialEndsAtUtc <= nowUtc);
        if (includedUserIds is not null) {
            accounts = accounts.Where(user => includedUserIds.Contains(user.Id));
        }

        var snapshots =
            from user in accounts
            join subscription in context.BillingSubscriptions.AsNoTracking() on user.Id equals subscription.UserId into subscriptions
            from subscription in subscriptions.DefaultIfEmpty()
            select new {
                user.Id,
                Provider = subscription == null ? null : subscription.Provider,
                Status = subscription == null ? null : subscription.Status,
                EndsAt = subscription == null ? (DateTime?)null : subscription.CurrentPeriodEndUtc,
                HasBillingRole = subscription != null && subscription.PremiumRoleManagedByBilling &&
                    (user.PremiumAccessEndsAtUtc == null || user.PremiumAccessEndsAtUtc > nowUtc) &&
                    user.UserRoles.Any(membership => membership.Role.Name == RoleNames.Premium),
            };

        var matched = new List<UserId>();
        await foreach (var snapshot in snapshots.AsAsyncEnumerable().WithCancellation(cancellationToken)) {
            if (!snapshot.HasBillingRole && !BillingPremiumAccessPolicy.GrantsPremiumAccess(snapshot.Status, snapshot.EndsAt, nowUtc, snapshot.Provider)) {
                matched.Add(snapshot.Id);
            }
        }
        return matched;
    }
}
