using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal sealed record FastingOccurrenceAnalysis(
    FastingOccurrenceReadModel Occurrence,
    IReadOnlyList<FastingCheckInSnapshot> Timeline,
    FastingCheckInSnapshot? LatestCheckIn) {
    public bool IsEndedFast =>
        FastingOccurrenceKinds.IsFasting(Occurrence.Kind) && Occurrence.EndedAtUtc.HasValue &&
        Occurrence.Status is FastingOccurrenceStatus.Completed or FastingOccurrenceStatus.Interrupted;

    public TimeSpan? Duration => Occurrence.EndedAtUtc - Occurrence.StartedAtUtc;
}
