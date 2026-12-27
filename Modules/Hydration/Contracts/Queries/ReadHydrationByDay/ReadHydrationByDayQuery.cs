using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationByDay;

// Trusted composition read. The caller authorizes the owner and fills missing dates with zeroes.
public sealed record ReadHydrationByDayQuery(UserId UserId, LocalDayIntervals Days)
    : IQuery<IReadOnlyDictionary<DateOnly, long>>;
