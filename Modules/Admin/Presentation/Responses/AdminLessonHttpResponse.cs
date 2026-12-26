namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminLessonHttpResponse(
    Guid Id,
    string Title,
    string Content,
    string? Summary,
    string Locale,
    string Category,
    string Difficulty,
    int EstimatedReadMinutes,
    int SortOrder,
    DateTime CreatedOnUtc,
    DateTime? ModifiedOnUtc,
    bool IsPublished = true,
    int CompletedCount = 0,
    string? CategoryLabel = null,
    string? CategoryIcon = null,
    string? CategoryColor = null);
