namespace FoodDiary.Modules.Ai.Contracts.Models;

public sealed record AiUsageDailySummary(
    DateOnly Date,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
