using FoodDiary.Modules.Users.Contracts.Common;
using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Infrastructure.Persistence.Users;

public sealed partial class UserProfileProjectionService : IUserEmailRecipientReader {
    public async Task<Result<UserEmailRecipientModel>> GetEmailRecipientAsync(UserId userId, CancellationToken cancellationToken) {
        if (synchronizeTransactionAsync is not null) {
            await synchronizeTransactionAsync(cancellationToken);
        }

        return await ReadAsync(userId, user => new UserEmailRecipientModel(user.Email, user.Preferences.Language), cancellationToken);
    }
}
