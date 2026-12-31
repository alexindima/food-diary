namespace FoodDiary.Modules.Dietologist.Application.Abstractions.Models;

public sealed record ClientTaskFilter(
    Guid? TaskId = null,
    Guid? RecommendationId = null,
    bool? Archived = null,
    DateTime? FromUtc = null,
    DateTime? ToUtc = null,
    bool UndatedOnly = false,
    bool OpenOnly = false,
    DateOnly? DiaryDate = null);
