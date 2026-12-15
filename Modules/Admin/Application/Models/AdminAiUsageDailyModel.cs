namespace FoodDiary.Modules.Admin.Application.Models;

public sealed record AdminAiUsageDailyModel(
    DateOnly Date,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
