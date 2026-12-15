namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record AiUsageSummary(
    long TotalTokens,
    long InputTokens,
    long OutputTokens,
    IReadOnlyList<AiUsageDailySummary> ByDay,
    IReadOnlyList<AiUsageBreakdown> ByOperation,
    IReadOnlyList<AiUsageBreakdown> ByModel,
    IReadOnlyList<AiUsageUserSummary> ByUser);
