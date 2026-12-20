using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Application.Abstractions.Common;

public interface IUserFacebookIdentityRepository {
    Task<User?> GetByFacebookIdentityIncludingDeletedAsync(
        string appId,
        string subject,
        CancellationToken cancellationToken = default);
}
