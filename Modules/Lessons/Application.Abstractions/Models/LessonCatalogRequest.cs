using FoodDiary.Modules.Lessons.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Lessons.Application.Abstractions.Models;

public sealed record LessonCatalogRequest(
    string Locale,
    LessonCategory? Category,
    LessonDifficulty? Difficulty,
    string? Search,
    LessonSortOption Sort,
    int Skip,
    int Take,
    UserId UserId,
    bool UnreadOnly,
    bool SeparateNext);
