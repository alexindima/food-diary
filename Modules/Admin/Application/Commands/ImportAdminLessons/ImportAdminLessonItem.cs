namespace FoodDiary.Modules.Admin.Application.Commands.ImportAdminLessons;

public sealed record ImportAdminLessonItem(
    string Title,
    string Content,
    string? Summary,
    string Locale,
    string Category,
    string Difficulty,
    int EstimatedReadMinutes,
    int SortOrder,
    bool? IsPublished = null,
    string? CategoryLabel = null,
    string? CategoryIcon = null,
    string? CategoryColor = null,
    Guid? Id = null);
