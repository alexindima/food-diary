using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserLanguageReadService {
    Task<Result<LanguageCode>> GetPreferredLanguageAsync(UserId userId, CancellationToken cancellationToken);
}
