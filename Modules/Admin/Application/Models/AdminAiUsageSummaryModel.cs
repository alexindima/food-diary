namespace FoodDiary.Modules.Admin.Application.Models;

public sealed record AdminAiUsageSummaryModel(
    long TotalTokens,
    long InputTokens,
    long OutputTokens,
    IReadOnlyList<AdminAiUsageDailyModel> ByDay,
    IReadOnlyList<AdminAiUsageBreakdownModel> ByOperation,
    IReadOnlyList<AdminAiUsageBreakdownModel> ByModel,
    IReadOnlyList<AdminAiUsageUserModel> ByUser);
