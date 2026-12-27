using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Hydration.Application.Abstractions.Common;
using FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationByDay;

namespace FoodDiary.Modules.Hydration.Application.Queries.ReadHydrationByDay;

public sealed class ReadHydrationByDayQueryHandler(IHydrationIntervalReadModelRepository reader)
    : IQueryHandler<ReadHydrationByDayQuery, IReadOnlyDictionary<DateOnly, long>> {
    public Task<IReadOnlyDictionary<DateOnly, long>> Handle(
        ReadHydrationByDayQuery query, CancellationToken cancellationToken) =>
        reader.GetByDayAsync(query.UserId, query.Days, cancellationToken);
}
