using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.WeeklyCheckIn.Domain.Entities;

public sealed class WeeklyNutritionAnalysis : Entity<Guid> {
    public UserId UserId { get; private set; }
    public Guid ConsentId { get; private set; }
    public string ConsentVersion { get; private set; } = string.Empty;
    public string Language { get; private set; } = string.Empty;
    public AnalysisKind Kind { get; private set; }
    public AnalysisBasis Basis { get; private set; }
    public AnalysisStatus Status { get; private set; }
    public DateOnly LocalStart { get; private set; }
    public string TimeZoneId { get; private set; } = string.Empty;
    public DateTime StartUtc { get; private set; }
    public DateTime EndUtc { get; private set; }
    public Guid? TrialReportId { get; private set; }
    public DateTime ScheduledAtUtc { get; private set; }
    public DateTime? NextAttemptAtUtc { get; private set; }
    public int Attempt { get; private init; }
    public DateTime? LeaseUntilUtc { get; private set; }
    public string? FailureCode { get; private set; }
    public string? DataVersion { get; private set; }
    public string? PromptVersion { get; private set; }
    public string? SchemaVersion { get; private set; }
    public string? Model { get; private set; }
    public Guid? UsageId { get; private init; }
    public string? VerifiedResultJson { get; private init; }
    public string? FactsJson { get; private set; }
    public DateTime? CompletedAtUtc { get; private init; }
    public DateTime? ViewedAtUtc { get; private init; }

    private WeeklyNutritionAnalysis() { }

    public static WeeklyNutritionAnalysis Reserve(AnalysisAuthorization grant, AnalysisPeriod period, DateTime nowUtc,
        WeeklyNutritionAnalysis? trial = null, DateTime? scheduledAtUtc = null) {
        ArgumentNullException.ThrowIfNull(grant);
        ArgumentNullException.ThrowIfNull(period);
        DomainGuard.Defined(grant.Basis, nameof(grant));
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        DomainGuard.RequiredUtc(period.StartUtc, nameof(period));
        DomainGuard.RequiredUtc(period.EndUtc, nameof(period));
        if (grant.UserId == UserId.Empty || grant.ConsentId == Guid.Empty || grant.Language is not ("en" or "ru")) {
            throw new ArgumentException("Missing owner, consent or language.", nameof(grant));
        }
        if (period.EndUtc <= period.StartUtc || (grant.Basis != AnalysisBasis.Trial &&
            (period.LocalStart.DayOfWeek != DayOfWeek.Monday || period.EndUtc > nowUtc))) {
            throw new ArgumentException("Invalid or unfinished reporting period.", nameof(period));
        }
        if (trial is not null && (trial.UserId != grant.UserId || trial.Basis != AnalysisBasis.Trial
            || trial.ConsentId != grant.ConsentId || grant.Basis == AnalysisBasis.Trial)) {
            throw new ArgumentException("Invalid trial reference.", nameof(trial));
        }

        if (scheduledAtUtc is { } scheduled) {
            DomainGuard.RequiredUtc(scheduled, nameof(scheduledAtUtc));
            ArgumentOutOfRangeException.ThrowIfLessThan(scheduled, period.EndUtc, nameof(scheduledAtUtc));
        }
        var report = new WeeklyNutritionAnalysis {
            Id = Guid.NewGuid(),
            UserId = grant.UserId,
            Kind = grant.Basis == AnalysisBasis.Trial ? AnalysisKind.Trial : AnalysisKind.Week,
            Basis = grant.Basis,
            ConsentId = grant.ConsentId,
            ConsentVersion = DomainGuard.RequiredText(grant.NoticeVersion, 64, nameof(grant)),
            Language = grant.Language,
            LocalStart = period.LocalStart,
            TimeZoneId = DomainGuard.RequiredText(period.TimeZoneId, 100, nameof(period)),
            StartUtc = period.StartUtc,
            EndUtc = period.EndUtc,
            ScheduledAtUtc = scheduledAtUtc ?? period.EndUtc,
            TrialReportId = trial?.Id,
            Status = trial is null ? AnalysisStatus.Pending : AnalysisStatus.LinkedToTrial,
        };
        report.SetCreated(nowUtc);
        return report;
    }

    public void PinGeneration(string prompt, string schema, string model) {
        if (PromptVersion is not null || DataVersion is not null || Status is not (AnalysisStatus.Pending or AnalysisStatus.LinkedToTrial)) {
            throw new InvalidOperationException("A report can only select its generation settings once at reservation.");
        }
        string selectedPrompt = DomainGuard.RequiredText(prompt, 64, nameof(prompt));
        string selectedSchema = DomainGuard.RequiredText(schema, 64, nameof(schema));
        Model = DomainGuard.RequiredText(model, 64, nameof(model));
        PromptVersion = selectedPrompt;
        SchemaVersion = selectedSchema;
    }

    public bool CanProcess(Guid? currentConsentId, DateTime nowUtc) =>
        ConsentId == currentConsentId && EndUtc <= nowUtc && Status is
            AnalysisStatus.Pending or AnalysisStatus.Processing or AnalysisStatus.RetryScheduled;

    public void RecordSnapshot(string version, string displayFacts, bool sufficient, DateTime nowUtc) {
        EnsureUnprepared(nowUtc);
        string dataVersion = DomainGuard.RequiredText(version, 128, nameof(version));
        ArgumentException.ThrowIfNullOrWhiteSpace(displayFacts);
        DataVersion = dataVersion;
        FactsJson = displayFacts;
        if (!sufficient) {
            Status = AnalysisStatus.InsufficientData;
        }
        SetModified(nowUtc);
    }

    public void RejectOversizedSnapshot(DateTime nowUtc) {
        EnsureUnprepared(nowUtc);
        Status = AnalysisStatus.Failed;
        FailureCode = "input_limit";
        SetModified(nowUtc);
    }

    private void EnsureUnprepared(DateTime nowUtc) {
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        if (Status != AnalysisStatus.Pending || DataVersion is not null || EndUtc > nowUtc) {
            throw new InvalidOperationException("Only a closed pending period can receive its first snapshot.");
        }
    }

    public void Cancel(DateTime nowUtc) {
        if (Status is not (AnalysisStatus.Pending or AnalysisStatus.Processing or AnalysisStatus.RetryScheduled)) {
            return;
        }
        Status = AnalysisStatus.Cancelled;
        LeaseUntilUtc = null;
        NextAttemptAtUtc = null;
        SetModified(nowUtc);
    }
}
