namespace FoodDiary.Modules.Fasting.Presentation.Responses;

public sealed record FastingStatsHttpResponse(
    int TotalCompleted,
    int CurrentStreak,
    double AverageDurationHours,
    double CompletionRateLast30Days,
    double CheckInRateLast30Days,
    DateTime? LastCheckInAtUtc,
    string? TopSymptom) {
    public int EndedFastCountLast30Days { get; init; }
}
