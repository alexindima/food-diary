using FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

namespace FoodDiary.Modules.WeeklyCheckIn.Application.Abstractions;

public sealed record AnalysisReadRow(Guid Id, bool Trial, AnalysisStatus Status, DateOnly LocalStart,
    DateTime StartUtc, DateTime EndUtc, string TimeZoneId, DateTime? ViewedAtUtc, Guid? TrialReportId,
    string? DataVersion, string Language, string? Facts, string? Result, bool InputChanged = false) {
    public bool InputLimit { get; init; }
    public bool IsLinkedToTrial => Status == AnalysisStatus.LinkedToTrial;
    public bool HasCompletedReport => Status == AnalysisStatus.Completed && Result is not null;
    public bool CanCheckForChanges => DataVersion is not null && Status is AnalysisStatus.Completed or AnalysisStatus.InsufficientData;
}
