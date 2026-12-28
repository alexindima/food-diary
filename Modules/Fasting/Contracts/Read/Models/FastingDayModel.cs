namespace FoodDiary.Modules.Fasting.Contracts.Read.Models;

public sealed record FastingDayModel(
    DateOnly Date,
    double DurationHours,
    int SessionCount,
    int CompletedCount,
    int WithCheckInCount);
