namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record AiUsageBreakdown(
    string Key,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
