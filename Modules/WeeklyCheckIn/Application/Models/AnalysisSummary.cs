using FoodDiary.Application.Contracts.Common.Validation;
using FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;
using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;
using FoodDiary.Results;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Models;

public sealed record AnalysisSummary(Guid Id, bool Trial, string Status, DateOnly LocalStart, DateOnly LocalEnd,
    DateTime StartUtc, DateTime EndUtc, string TimeZoneId, bool Viewed) {
    internal static AnalysisSummary From(AnalysisReadRow row) {
        DateTime last = row.EndUtc.AddTicks(-1);
        DateOnly end = LocalCalendar.TryResolve(row.TimeZoneId, offsetMinutes: null, out TimeZoneInfo zone)
            ? LocalCalendar.DateAt(last, zone) : DateOnly.FromDateTime(last);
        string status = row.Status switch {
            AnalysisStatus.Completed => "ready",
            AnalysisStatus.InsufficientData => "insufficient",
            AnalysisStatus.Pending => "pending",
            AnalysisStatus.Processing or AnalysisStatus.RetryScheduled => "processing",
            AnalysisStatus.Failed when row.InputChanged => "input_changed",
            _ => "unavailable",
        };
        return new AnalysisSummary(row.Id, row.Trial, status, row.LocalStart, end, row.StartUtc, row.EndUtc,
            row.TimeZoneId, row.ViewedAtUtc.HasValue);
    }

    internal static Error Missing => new("WeeklyAnalysis.NotFound", "Weekly analysis not found.", ErrorKind.NotFound);
}
