using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Abstractions.Common;

public interface IUserPremiumActivationService {
    /// <summary>Applies a subscription decision to the tracked account and returns whether Billing owns the role change.</summary>
    Task<bool> ApplyAsync(User user, IReadOnlyList<Role>? requestedRoles, CancellationToken cancellationToken);
}
