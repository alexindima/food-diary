using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserConfirmationProfileReader {
    Task<Result<UserConfirmationProfile>> GetConfirmationProfileAsync(UserId userId, CancellationToken cancellationToken);
}
