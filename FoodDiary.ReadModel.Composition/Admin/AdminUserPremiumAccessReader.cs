using FoodDiary.Infrastructure.Persistence;
using FoodDiary.Modules.Admin.Application.Abstractions.Common;
using FoodDiary.Modules.Admin.Application.Abstractions.Models;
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
}
