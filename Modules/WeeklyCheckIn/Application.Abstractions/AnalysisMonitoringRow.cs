using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public sealed record AnalysisMonitoringRow(AnalysisKind Kind, AnalysisStatus Status, DateOnly LocalStart, string Zone,
    DateTime End, DateTime Scheduled, DateTime? Retry, DateTime? Completed, bool Prepared, bool Viewed, int Attempt);
