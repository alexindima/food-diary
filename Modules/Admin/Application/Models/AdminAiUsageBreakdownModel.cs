namespace FoodDiary.Modules.Admin.Application.Models;

public sealed record AdminAiUsageBreakdownModel(
    string Key,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
