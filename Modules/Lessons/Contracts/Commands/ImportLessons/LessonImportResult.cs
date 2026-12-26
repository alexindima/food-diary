using FoodDiary.Modules.Lessons.Contracts.Models;

namespace FoodDiary.Modules.Lessons.Contracts.Commands.ImportLessons;

public sealed record LessonImportResult(
    IReadOnlyList<LessonAdminReadModel> Lessons,
    int CreatedCount,
    int UpdatedCount,
    int UnchangedCount);
