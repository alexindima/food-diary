using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Application.Abstractions.Common;

public interface IHydrationIntervalReadModelRepository {
    Task<long> GetTotalAsync(UserId userId, DateTime startUtc, DateTime endExclusiveUtc, CancellationToken cancellationToken = default);

    Task<IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)>> GetHourlyTotalsAsync(
        UserId userId, DateTime fromUtc, DateTime toUtc, string timeZoneId, CancellationToken cancellationToken);

    Task<IReadOnlyDictionary<DateOnly, long>> GetByDayAsync(
        UserId userId, LocalDayIntervals days, CancellationToken cancellationToken);
}
