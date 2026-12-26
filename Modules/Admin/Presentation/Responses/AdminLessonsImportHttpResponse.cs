namespace FoodDiary.Modules.Admin.Presentation.Responses;

public sealed record AdminLessonsImportHttpResponse(
    int ImportedCount,
    IReadOnlyList<AdminLessonHttpResponse> Lessons,
    int? CreatedCount = null,
    int? UpdatedCount = null,
    int? UnchangedCount = null);
