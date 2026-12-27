using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class WeeklyAnalysisConsentTests {
    private static readonly DateTime Now = new(2026, 12, 27, 12, 0, 0, DateTimeKind.Utc);
    private const PrivacyConsentPurpose Weekly = PrivacyConsentPurpose.WeeklyNutritionAnalysis;
    private const string Version = PrivacyNoticeVersions.WeeklyNutritionAnalysis;

    [Fact]
    public void Grant_RequiresSeparateNoticeAndBothPrerequisites() {
        var user = User.Create("weekly@example.test", "hash");
        Assert.Throws<InvalidOperationException>(() => user.RecordPrivacyConsent(Weekly, granted: true, Version, Now));
        user.RecordPrivacyConsent(PrivacyConsentPurpose.AiProcessing, granted: true, PrivacyNoticeVersions.Current, Now);
        Assert.Throws<InvalidOperationException>(() => user.RecordPrivacyConsent(Weekly, granted: true, Version, Now));
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, Now);
        Assert.Throws<ArgumentException>(() => user.RecordPrivacyConsent(Weekly, granted: true, PrivacyNoticeVersions.Current, Now));
        Assert.Null(user.WeeklyAnalysisConsentId);
        Assert.DoesNotContain(user.PrivacyConsentEvents, item => item.Purpose == Weekly);
        user.RecordPrivacyConsent(Weekly, granted: true, Version, Now);
        Assert.Equal(Assert.Single(user.PrivacyConsentEvents, item => item.Purpose == Weekly).Id, user.WeeklyAnalysisConsentId);
        Assert.Equal(Now, user.WeeklyAnalysisAcceptedAtUtc);
        Assert.Equal(Version, user.WeeklyAnalysisNoticeVersion);
    }

    [Theory]
    [InlineData(PrivacyConsentPurpose.HealthTracking)]
    [InlineData(PrivacyConsentPurpose.AiProcessing)]
    [InlineData(Weekly)]
    public void Withdrawal_EndsGrantAndReactivationCannotReopenOldWork(PrivacyConsentPurpose purpose) {
        User user = Enabled();
        Guid? original = user.WeeklyAnalysisConsentId;
        user.RecordPrivacyConsent(purpose, granted: false, "older-version", Now.AddSeconds(1));
        Assert.Null(user.WeeklyAnalysisConsentId);
        Assert.Null(user.WeeklyAnalysisAcceptedAtUtc);
        Assert.Equal(Now.AddSeconds(1), Assert.Single(user.PrivacyConsentEvents, item => item.Purpose == Weekly && !item.Granted).OccurredAtUtc);
        if (purpose != Weekly) {
            user.RecordPrivacyConsent(purpose, granted: true, PrivacyNoticeVersions.Current, Now.AddSeconds(2));
        }
        Assert.True(user.CanEnableWeeklyAnalysis());
        Assert.Null(user.WeeklyAnalysisConsentId);
        user.RecordPrivacyConsent(Weekly, granted: true, Version, Now.AddSeconds(3));
        Assert.NotEqual(original, user.WeeklyAnalysisConsentId);
    }

    [Fact]
    public void LegacyAiWithdrawal_AlsoEndsAutomaticProcessing() {
        User user = Enabled();
        user.RevokeAiConsent();
        Assert.Null(user.WeeklyAnalysisConsentId);
        Assert.False(user.CanEnableWeeklyAnalysis());
    }

    [Fact]
    public void RestoringAccount_DoesNotRestartBackgroundTransfers() {
        User user = Enabled();
        user.MarkDeleted(Now.AddHours(1));
        user.Restore(Now.AddHours(2));
        Assert.Null(user.WeeklyAnalysisConsentId);
        Assert.Single(user.PrivacyConsentEvents, item => item.Purpose == Weekly && !item.Granted);
    }

    private static User Enabled() {
        var user = User.Create("consent@example.test", "hash");
        user.RecordPrivacyConsent(PrivacyConsentPurpose.HealthTracking, granted: true, PrivacyNoticeVersions.Current, Now);
        user.RecordPrivacyConsent(PrivacyConsentPurpose.AiProcessing, granted: true, PrivacyNoticeVersions.Current, Now);
        user.RecordPrivacyConsent(Weekly, granted: true, Version, Now);
        return user;
    }
}
