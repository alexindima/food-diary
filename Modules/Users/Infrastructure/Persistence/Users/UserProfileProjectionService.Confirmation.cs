using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed partial class UserProfileProjectionService : IUserConfirmationProfileReader {
    public async Task<Result<UserConfirmationProfile>> GetConfirmationProfileAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        return await ReadAsync(userId, user => new UserConfirmationProfile(
            user.HasPassword, user.IsEmailConfirmed ? user.Email : null,
            user.TelegramLinkVerifiedForRecovery ? user.TelegramUserId : null,
            user.Preferences.Language, user.SecurityVersion), cancellationToken);
    }
}
