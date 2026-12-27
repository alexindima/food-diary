using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
using FoodDiary.Modules.Billing.Domain.Contracts;
using FoodDiary.Modules.Billing.Domain.Entities;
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

    internal static IQueryable<User> WithExpiredTrialWithoutSubscription(
        ICompositionReadContext context, IQueryable<User> users, DateTime nowUtc) {
        IQueryable<BillingSubscription> subscriptions = context.BillingSubscriptions.AsNoTracking();
        string stars = BillingProviderNames.TelegramStars.ToLowerInvariant();
        return users.AsNoTracking().Where(user => user.PremiumTrialEndsAtUtc <= nowUtc &&
            !subscriptions.Where(subscription => subscription.UserId == user.Id)
                .Select(subscription => new BillingPremiumAccessFacts {
#pragma warning disable MA0011 // The SQL provider translates only the parameterless lower-case operation.
                    Status = subscription.Status.Trim().ToLower(),
                    IsTelegramStars = subscription.Provider.ToLower() == stars,
#pragma warning restore MA0011
                    HasCurrentPeriod = subscription.CurrentPeriodEndUtc > nowUtc,
                }).Any(BillingPremiumAccessPolicy.GrantsAccess) &&
            !(subscriptions.Any(subscription => subscription.UserId == user.Id && subscription.PremiumRoleManagedByBilling) &&
              (user.PremiumAccessEndsAtUtc == null || user.PremiumAccessEndsAtUtc > nowUtc) &&
              user.UserRoles.Any(membership => membership.Role.Name == RoleNames.Premium)));
    }
}
