namespace FoodDiary.Modules.Admin.Application.Abstractions.Models;

public sealed record AdminDiaryFeedbackCriteria(
    DateTime NowUtc, DateTime RegisteredSinceUtc, DateTime InactiveThroughUtc, int MinimumActiveDays);
