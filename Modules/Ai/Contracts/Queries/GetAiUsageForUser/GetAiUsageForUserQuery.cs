using FoodDiary.Modules.Ai.Contracts.Models;
using FoodDiary.Mediator;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Ai.Contracts.Queries.GetAiUsageForUser;

public sealed record GetAiUsageForUserQuery(
    DateTime FromUtc,
    DateTime ToUtc,
    UserId UserId) : IRequest<AiUsageSummary>;
