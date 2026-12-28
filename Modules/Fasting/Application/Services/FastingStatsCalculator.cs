using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.Fasting.Contracts.Read.Models;
using FoodDiary.Modules.Fasting.Domain.Enums;

namespace FoodDiary.Modules.Fasting.Application.Services;

internal static class FastingStatsCalculator {
    public static async Task<(FastingStatsModel Stats, IReadOnlyList<FastingDayModel> Week)> CreateAsync(
        IAsyncEnumerable<FastingOutcomeReadModel> outcomes,
        IReadOnlyList<FastingOccurrenceAnalysis> recent,
        DateOnly today,
        TimeZoneInfo zone,
        CancellationToken cancellationToken) {
        DateTime? lastCheckIn = recent
            .Where(static row => FastingOccurrenceKinds.IsFastingSession(row.Occurrence.Kind, row.Occurrence.Status))
            .Max(static row => row.LatestCheckIn?.CheckedInAtUtc);
        int total = 0;
        int streak = 0;
        DateOnly expected = today;
        DateOnly? previous = null;
        // Outcomes arrive newest first. Only distinct local days contribute to the streak.
        await foreach (FastingOutcomeReadModel outcome in outcomes.WithCancellation(cancellationToken)) {
            if (!FastingOccurrenceKinds.IsFastingSession(outcome.Kind, outcome.Status)) {
                continue;
            }
            if (outcome.CheckInAtUtc.HasValue && (lastCheckIn is null || outcome.CheckInAtUtc > lastCheckIn)) {
                lastCheckIn = outcome.CheckInAtUtc;
            }
            if (outcome.Status != FastingOccurrenceStatus.Completed ||
                outcome.TargetHours is not > 0 || outcome.EndedAtUtc is not { } end ||
                (end - outcome.StartedAtUtc).TotalHours < outcome.TargetHours.Value) {
                continue;
            }

            total++;
            DateOnly date = LocalCalendar.DateAt(outcome.StartedAtUtc, zone);
            if (date != previous && (date == expected || (previous is null && date == today.AddDays(-1)))) {
                streak++;
                expected = date.AddDays(-1);
            }
            previous = date;
        }

        FastingOccurrenceAnalysis[] ended = [.. recent.Where(static row => row.IsEndedFast)];
        double averageHours = ended.Length == 0 ? 0 : ended.Average(DurationHours);
        var stats = new FastingStatsModel(
            total, streak, Math.Round(averageHours, 1, MidpointRounding.ToEven),
            Percent(ended.Count(HasReachedTarget), ended.Length),
            Percent(ended.Count(static row => row.LatestCheckIn is not null), ended.Length),
            lastCheckIn, GetTopSymptom(ended)) {
            EndedFastCountLast30Days = ended.Length,
        };

        DateOnly monday = today.AddDays(-(((int)today.DayOfWeek + 6) % 7));
        ILookup<DateOnly, FastingOccurrenceAnalysis> byDay = ended.ToLookup(row => LocalCalendar.DateAt(row.Occurrence.StartedAtUtc, zone));
        var week = new FastingDayModel[7];
        for (int day = 0; day < week.Length; day++) {
            DateOnly date = monday.AddDays(day);
            IEnumerable<FastingOccurrenceAnalysis> sessions = byDay[date];
            week[day] = new FastingDayModel(date, sessions.Sum(DurationHours), sessions.Count(),
                sessions.Count(HasReachedTarget), sessions.Count(static row => row.LatestCheckIn is not null));
        }
        return (stats, week);
    }

    private static double Percent(int count, int total) =>
        total == 0 ? 0 : Math.Round(100d * count / total, 1, MidpointRounding.ToEven);

    private static double DurationHours(FastingOccurrenceAnalysis row) =>
        row.Duration!.Value.TotalHours;

    private static bool HasReachedTarget(FastingOccurrenceAnalysis row) =>
        row.Occurrence.Status == FastingOccurrenceStatus.Completed &&
        row.Occurrence.TargetHours is > 0 && DurationHours(row) >= row.Occurrence.TargetHours.Value;

    private static string? GetTopSymptom(IReadOnlyList<FastingOccurrenceAnalysis> analyses) {
        var symptomCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);

        foreach (string symptom in analyses
                     .SelectMany(static analysis => analysis.Timeline)
                     .SelectMany(static checkIn => checkIn.Symptoms)) {
            symptomCounts[symptom] = symptomCounts.TryGetValue(symptom, out int count) ? count + 1 : 1;
        }

        return FastingSymptomCatalog.PrioritizedSymptoms.FirstOrDefault(symptom => symptomCounts.GetValueOrDefault(symptom) >= 2);
    }
}
