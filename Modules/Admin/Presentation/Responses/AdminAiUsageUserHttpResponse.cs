namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminAiUsageUserHttpResponse(
    Guid Id,
    string? Email,
    long TotalTokens,
    long InputTokens,
    long OutputTokens);
