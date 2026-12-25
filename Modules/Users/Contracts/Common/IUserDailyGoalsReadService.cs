using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserDailyGoalsReadService {
    Task<IReadOnlyDictionary<DateOnly, UserDailyGoals>> GetDailyGoalsAsync(
        UserId userId, IReadOnlyCollection<DateOnly> dates, CancellationToken cancellationToken);
}
