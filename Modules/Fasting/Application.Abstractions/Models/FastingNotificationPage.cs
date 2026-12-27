namespace FoodDiary.Modules.Fasting.Application.Abstractions.Models;

public sealed record FastingNotificationPage(
    IReadOnlyList<FastingActiveOccurrenceModel> Candidates,
    FastingNotificationCursor? Next);
