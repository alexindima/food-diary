using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserAccessTokenSecurityReader {
    Task<bool> HasFacebookIdentityAsync(UserId userId, CancellationToken cancellationToken);

    Task<bool> IsCurrentAsync(
        Guid userId,
        long securityVersion,
        CancellationToken cancellationToken = default);

    Task<bool> IsCurrentForPasswordChangeAsync(
        Guid userId,
        long securityVersion,
        CancellationToken cancellationToken = default);

    Task<bool> IsCurrentAdministratorAsync(
        Guid userId,
        long securityVersion,
        CancellationToken cancellationToken = default);
}
