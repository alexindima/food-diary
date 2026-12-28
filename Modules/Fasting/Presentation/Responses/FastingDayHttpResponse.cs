namespace FoodDiary.Modules.Fasting.Presentation.Responses;

public sealed record FastingDayHttpResponse(
    DateOnly Date,
    double DurationHours,
    int SessionCount,
    int CompletedCount,
    int WithCheckInCount);
