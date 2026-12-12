using FoodDiary.Modules.Users.Application.Abstractions.Common;
using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Services;

internal sealed class UserPremiumActivationService(
    IUserSubscriptionActivation subscriptions,
    IUserRoleCatalogService roles) : IUserPremiumActivationService {
    public async Task<bool> ApplyAsync(User user, IReadOnlyList<Role>? requestedRoles, CancellationToken cancellationToken) {
        // A paid subscription takes over if the editor removes a separately assigned role.
        bool retainsPremium = user.HasRole(RoleNames.Premium) &&
            requestedRoles?.Any(role => string.Equals(role.Name, RoleNames.Premium, StringComparison.Ordinal)) != false;
        UserSubscriptionAccess? access = await subscriptions.ReconcileAsync(
            user.Id, retainsPremium, user.PremiumAccessEndsAtUtc, cancellationToken);
        if (access is null) {
            return false;
        }

        // Use the tracked aggregate so the first principal and its security version match the pending commit.
        IEnumerable<Role> candidates = requestedRoles ?? user.UserRoles.Select(item => item.Role);
        List<Role> effective = [.. candidates.Where(role => !string.Equals(role.Name, RoleNames.Premium, StringComparison.Ordinal))];
        if (access.Granted) {
            IReadOnlyList<Role> premiumRoles = await roles.GetRolesByNamesAsync([RoleNames.Premium], cancellationToken);
            effective.Add(premiumRoles.Single());
            user.SetPremiumAccessEnd(access.EndsAtUtc);
        }
        user.ReplaceRoles(effective);
        return true;
    }
}
