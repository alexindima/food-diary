using FoodDiary.Modules.Users.Contracts.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Results;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserDiaryGoalsReadService {
    Task<Result<UserDiaryGoalsModel>> GetDiaryGoalsAsync(
        UserId userId, DateOnly from, DateOnly to, CancellationToken cancellationToken = default);
}
