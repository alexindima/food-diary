namespace FoodDiary.Modules.Lessons.Presentation.Responses;

public sealed record LessonCategoryProgressHttpResponse(
    string Category,
    string Label,
    string Icon,
    string Color,
    int TotalCount,
    int ReadCount);
