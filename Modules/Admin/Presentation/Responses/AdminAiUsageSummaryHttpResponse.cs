namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminAiUsageSummaryHttpResponse(
    long TotalTokens,
    long InputTokens,
    long OutputTokens,
    IReadOnlyList<AdminAiUsageDailyHttpResponse> ByDay,
    IReadOnlyList<AdminAiUsageBreakdownHttpResponse> ByOperation,
    IReadOnlyList<AdminAiUsageBreakdownHttpResponse> ByModel,
    IReadOnlyList<AdminAiUsageUserHttpResponse> ByUser);
