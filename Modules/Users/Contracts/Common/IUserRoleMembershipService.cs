using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserRoleMembershipService {
    [RequiresTransaction]
    Task SetPremiumAccessEndAsync(UserId userId, DateTime? endsAtUtc, CancellationToken cancellationToken = default) =>
        endsAtUtc is null ? Task.CompletedTask : throw new NotSupportedException("Timed Premium roles require an expiry-aware membership service.");

    [RequiresTransaction]
    Task EnsureRoleAsync(UserId userId, string roleName, CancellationToken cancellationToken = default);

    [RequiresTransaction]
    Task RemoveRoleAsync(UserId userId, string roleName, CancellationToken cancellationToken = default);
}
