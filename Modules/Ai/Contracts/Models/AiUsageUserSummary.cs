using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record AiUsageUserSummary(
    UserId UserId,
    string? Email,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
