namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminAiUsageBreakdownHttpResponse(
    string Key,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
