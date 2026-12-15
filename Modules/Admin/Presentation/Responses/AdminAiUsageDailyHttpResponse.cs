namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminAiUsageDailyHttpResponse(
    DateOnly Date,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
