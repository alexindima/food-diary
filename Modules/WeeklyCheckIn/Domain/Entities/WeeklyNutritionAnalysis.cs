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
    public int Attempt { get; private set; }
    public DateTime? LeaseUntilUtc { get; private set; }
    public string? FailureCode { get; private set; }
    public string? DataVersion { get; private set; }
    public string? PromptVersion { get; private set; }
    public string? SchemaVersion { get; private set; }
    public string? Model { get; private set; }
    public Guid? UsageId { get; private init; }
    public string? VerifiedResultJson { get; private set; }
    public string? FactsJson { get; private set; }
    public DateTime? CompletedAtUtc { get; private set; }
    public DateTime? ViewedAtUtc { get; private set; }

    // Keep the period key occupied so a catch-up pass cannot recreate the deleted report.
    public bool Erase(DateTime nowUtc) {
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        if (Status == AnalysisStatus.LinkedToTrial) {
            return false;
        }
        Status = AnalysisStatus.Cancelled;
        FactsJson = null;
        VerifiedResultJson = null;
        DataVersion = null;
        LeaseUntilUtc = null;
        NextAttemptAtUtc = null;
        FailureCode = null;
        ViewedAtUtc = null;
        CompletedAtUtc = null;
        SetModified(nowUtc);
        return true;
    }

    public bool MarkViewed(DateTime nowUtc) {
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        if (Status != AnalysisStatus.Completed || VerifiedResultJson is null) {
            return false;
        }
        if (ViewedAtUtc is null) {
            ViewedAtUtc = nowUtc;
            SetModified(nowUtc);
        }
        return true;
    }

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

    public bool OwnsLease(int attempt, DateTime nowUtc) =>
        Status == AnalysisStatus.Processing && Attempt == attempt && LeaseUntilUtc > nowUtc;

    public bool CanPrepare(int attempt, DateTime nowUtc) =>
        EndUtc <= nowUtc && (attempt == 0 ? Status == AnalysisStatus.Pending : OwnsLease(attempt, nowUtc));

    public void Claim(DateTime nowUtc) {
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        if (Status is not (AnalysisStatus.Pending or AnalysisStatus.RetryScheduled) ||
            (NextAttemptAtUtc ?? ScheduledAtUtc) > nowUtc || EndUtc > nowUtc) {
            throw new InvalidOperationException("Report is not due.");
        }
        Status = AnalysisStatus.Processing;
        Attempt++;
        FailureCode = null;
        NextAttemptAtUtc = null;
        LeaseUntilUtc = nowUtc.AddMinutes(3);
        SetModified(nowUtc);
    }

    public bool Renew(int attempt, DateTime nowUtc, bool beginTransfer) {
        if (!OwnsLease(attempt, nowUtc) || (beginTransfer && string.Equals(FailureCode, "dispatching", StringComparison.Ordinal))) {
            return false;
        }
        if (beginTransfer) {
            // Persist the uncertainty boundary before releasing the transaction for HTTP.
            FailureCode = "dispatching";
        }
        LeaseUntilUtc = nowUtc.AddMinutes(3);
        SetModified(nowUtc);
        return true;
    }

    public bool Complete(int attempt, DateTime nowUtc, string result, DateTime notifyAtUtc) {
        if (!OwnsLease(attempt, nowUtc) || !string.Equals(FailureCode, "dispatching", StringComparison.Ordinal) || DataVersion is null) {
            return false;
        }
        ArgumentException.ThrowIfNullOrWhiteSpace(result);
        DomainGuard.RequiredUtc(notifyAtUtc, nameof(notifyAtUtc));
        VerifiedResultJson = result;
        CompletedAtUtc = nowUtc;
        Status = AnalysisStatus.Completed;
        FailureCode = null;
        LeaseUntilUtc = null;
        // On a completed report this timestamp is the durable notification obligation.
        NextAttemptAtUtc = notifyAtUtc > nowUtc ? notifyAtUtc : nowUtc;
        SetModified(nowUtc);
        return true;
    }

    public bool Fail(int attempt, DateTime nowUtc, string code, DateTime? retryUtc, bool expired = false) {
        if (Status != AnalysisStatus.Processing || Attempt != attempt || expired != (LeaseUntilUtc <= nowUtc) ||
            VerifiedResultJson is not null) {
            return false;
        }
        FailureCode = DomainGuard.RequiredText(code, 64, nameof(code));
        Status = retryUtc.HasValue ? AnalysisStatus.RetryScheduled : AnalysisStatus.Failed;
        LeaseUntilUtc = null;
        NextAttemptAtUtc = retryUtc;
        SetModified(nowUtc);
        return true;
    }

    public void RecordSnapshot(string version, string displayFacts, bool sufficient, DateTime nowUtc, string? language = null) {
        EnsureUnprepared(nowUtc);
        string dataVersion = DomainGuard.RequiredText(version, 128, nameof(version));
        ArgumentException.ThrowIfNullOrWhiteSpace(displayFacts);
        if (language is not (null or "en" or "ru")) {
            throw new ArgumentException("Unsupported analysis language.", nameof(language));
        }
        Language = language ?? Language;
        DataVersion = dataVersion;
        FactsJson = displayFacts;
        if (!sufficient) {
            Status = AnalysisStatus.InsufficientData;
            LeaseUntilUtc = null;
        }
        SetModified(nowUtc);
    }

    public void RejectOversizedSnapshot(DateTime nowUtc) {
        EnsureUnprepared(nowUtc);
        Status = AnalysisStatus.Failed;
        FailureCode = "input_limit";
        LeaseUntilUtc = null;
        SetModified(nowUtc);
    }

    private void EnsureUnprepared(DateTime nowUtc) {
        DomainGuard.RequiredUtc(nowUtc, nameof(nowUtc));
        if (!CanPrepare(Attempt, nowUtc) || DataVersion is not null) {
            throw new InvalidOperationException("Only a closed pending period can receive its first snapshot.");
        }
    }

    public void CloseNotification(DateTime nowUtc) {
        if (Status != AnalysisStatus.Completed || NextAttemptAtUtc is null || NextAttemptAtUtc > nowUtc) {
            throw new InvalidOperationException("No notification is due.");
        }
        NextAttemptAtUtc = null;
        SetModified(nowUtc);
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
