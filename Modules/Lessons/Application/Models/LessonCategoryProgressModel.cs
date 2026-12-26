namespace FoodDiary.Modules.Lessons.Application.Models;

public sealed record LessonCategoryProgressModel(
    string Category,
    string Label,
    string Icon,
    string Color,
    int TotalCount,
    int ReadCount);
