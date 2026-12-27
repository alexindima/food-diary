using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationTimeBands;

namespace FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationTimeBands;

public sealed class ReadHydrationTimeBandsQueryHandler(IHydrationIntervalReadModelRepository repository)
    : IQueryHandler<ReadHydrationTimeBandsQuery, IReadOnlyDictionary<DateOnly, IReadOnlyList<long>>> {
    public async Task<IReadOnlyDictionary<DateOnly, IReadOnlyList<long>>> Handle(
        ReadHydrationTimeBandsQuery request, CancellationToken cancellationToken) {
        IReadOnlyList<(DateOnly Date, int Hour, long TotalMl)> totals = await repository.GetHourlyTotalsAsync(
            request.UserId, request.FromUtc, request.ToUtc, request.TimeZoneId, cancellationToken);
        return totals.GroupBy(row => row.Date).ToDictionary(group => group.Key, group => {
            long[] bands = new long[5];
            foreach ((_, int hour, long total) in group) {
                int band = hour switch { < 9 => 0, < 12 => 1, < 15 => 2, < 18 => 3, _ => 4 };
                bands[band] += total;
            }
            return (IReadOnlyList<long>)bands;
        });
    }
}
