using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Hydration.Contracts.Queries.ReadHydrationTimeBands;

/// <summary>Millilitres before 09:00, 09–12, 12–15, 15–18 and after 18:00, for dates with entries.</summary>
public sealed record ReadHydrationTimeBandsQuery(UserId UserId, DateTime FromUtc, DateTime ToUtc, string TimeZoneId)
    : IQuery<IReadOnlyDictionary<DateOnly, IReadOnlyList<long>>>;
