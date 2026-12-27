using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed partial class User {
    private readonly List<UserPrivacyConsentEvent> _privacyConsentEvents = [];
    public IReadOnlyCollection<UserPrivacyConsentEvent> PrivacyConsentEvents => _privacyConsentEvents.AsReadOnly();
    public DateTime? HealthConsentAcceptedAtUtc { get; private set; }
    public DateTime? HealthConsentDeclinedAtUtc { get; private set; }
    public DateTime? MarketingConsentAcceptedAtUtc { get; private set; }
    public string? HealthConsentNoticeVersion { get; private set; }
    public string? AiConsentNoticeVersion { get; private set; }
    public string? MarketingConsentNoticeVersion { get; private set; }

    public Guid? WeeklyAnalysisConsentId { get; private set; }
    public DateTime? WeeklyAnalysisAcceptedAtUtc { get; private set; }
    public string? WeeklyAnalysisNoticeVersion { get; private set; }

    public bool CanEnableWeeklyAnalysis() => IsActive && DeletedAt is null && HasCurrentAiConsent()
        && HealthConsentAcceptedAtUtc.HasValue
        && string.Equals(HealthConsentNoticeVersion, PrivacyNoticeVersions.Current, StringComparison.Ordinal);

    private void WithdrawWeeklyAnalysis(DateTime nowUtc) {
        if (WeeklyAnalysisConsentId.HasValue) {
            RecordPrivacyConsent(PrivacyConsentPurpose.WeeklyNutritionAnalysis, granted: false,
                PrivacyNoticeVersions.WeeklyNutritionAnalysis, nowUtc);
        }
    }

    public bool HasCurrentAiConsent() => AiConsentAcceptedAt is not null
        && (string.Equals(AiConsentNoticeVersion, PrivacyNoticeVersions.Current, StringComparison.Ordinal)
            || (string.Equals(PrivacyNoticeVersions.Current, PrivacyNoticeVersions.LegacyCompatibleAiNotice, StringComparison.Ordinal)
                && (AiConsentNoticeVersion is null || string.Equals(AiConsentNoticeVersion, PrivacyNoticeVersions.LegacyUnversioned, StringComparison.Ordinal))));

    public void RecordPrivacyConsent(PrivacyConsentPurpose purpose, bool granted, string noticeVersion, DateTime nowUtc) {
        EnsureNotDeleted();
        if (granted && !string.Equals(noticeVersion, PrivacyNoticeVersions.ForPurpose(purpose), StringComparison.Ordinal)) {
            throw new ArgumentException("The current privacy notice must be acknowledged.", nameof(noticeVersion));
        }
        if (purpose == PrivacyConsentPurpose.WeeklyNutritionAnalysis && granted && !CanEnableWeeklyAnalysis()) {
            throw new InvalidOperationException("Weekly analysis requires active health and AI consent.");
        }
        var item = UserPrivacyConsentEvent.Create(Id, purpose, granted, noticeVersion, nowUtc);
        switch (purpose) {
            case PrivacyConsentPurpose.HealthTracking:
                HealthConsentAcceptedAtUtc = granted ? nowUtc : null;
                HealthConsentDeclinedAtUtc = granted ? null : nowUtc;
                HealthConsentNoticeVersion = noticeVersion;
                break;
            case PrivacyConsentPurpose.AiProcessing:
                AiConsentAcceptedAt = granted ? nowUtc : null;
                AiConsentNoticeVersion = noticeVersion;
                break;
            case PrivacyConsentPurpose.WeeklyNutritionAnalysis:
                WeeklyAnalysisConsentId = granted ? item.Id : null;
                WeeklyAnalysisAcceptedAtUtc = granted ? nowUtc : null;
                WeeklyAnalysisNoticeVersion = noticeVersion;
                break;
            case PrivacyConsentPurpose.MarketingAttribution:
                MarketingConsentAcceptedAtUtc = granted ? nowUtc : null;
                MarketingConsentNoticeVersion = noticeVersion;
                break;
        }
        _privacyConsentEvents.Add(item);
        if (!granted && purpose is PrivacyConsentPurpose.HealthTracking or PrivacyConsentPurpose.AiProcessing) {
            WithdrawWeeklyAnalysis(nowUtc);
        }
        SetModified();
    }
}
