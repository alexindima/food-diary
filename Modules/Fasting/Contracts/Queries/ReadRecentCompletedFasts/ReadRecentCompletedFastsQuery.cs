using FoodDiary.Application.Contracts.Common.Abstractions.Messaging;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Fasting.Contracts.Queries.ReadRecentCompletedFasts;

// Caller authorizes the user and owns the read snapshot.
public sealed record ReadRecentCompletedFastsQuery(UserId UserId, DateTime FromUtc, DateTime ToUtc)
    : IQuery<IReadOnlyList<CompletedFastModel>>;
