using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

/// <summary>Reconciles subscription ownership inside the account activation or role update transaction.
/// A null decision leaves the account's independently managed Premium role alone.</summary>
public interface IUserSubscriptionActivation {
    [RequiresTransaction]
    Task<UserSubscriptionAccess?> ReconcileAsync(
        UserId userId, bool hasPremiumRole, DateTime? accessEndsAtUtc, CancellationToken cancellationToken);
}
