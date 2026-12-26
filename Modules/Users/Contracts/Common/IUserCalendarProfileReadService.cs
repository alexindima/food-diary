using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserCalendarProfileReadService {
    Task<Result<UserCalendarProfileModel>> GetCalendarProfileAsync(
        UserId userId, CancellationToken cancellationToken = default);
}
