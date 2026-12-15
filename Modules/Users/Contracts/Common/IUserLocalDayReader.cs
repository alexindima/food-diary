using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Users.Contracts.Common;

public interface IUserLocalDayReader {
    Task<TimeZoneInfo> GetTimeZoneAsync(UserId userId, CancellationToken cancellationToken = default);
    Task<DateOnly> GetCurrentDayAsync(UserId userId, CancellationToken cancellationToken = default);
}
