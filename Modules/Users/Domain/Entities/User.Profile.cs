using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.Privacy;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed partial class User {
    private const int DashboardLayoutJsonMaxLength = 65536;
    public void AcceptAiConsent() {
        EnsureNotDeleted();
        if (AiConsentAcceptedAt is not null) {
            return;
        }

        AiConsentAcceptedAt = DomainTime.UtcNow;
        AiConsentNoticeVersion = PrivacyNoticeVersions.LegacyUnversioned;
        _privacyConsentEvents.Add(UserPrivacyConsentEvent.Create(Id,
            PrivacyConsentPurpose.AiProcessing, granted: true,
            PrivacyNoticeVersions.LegacyUnversioned, AiConsentAcceptedAt.Value));
        SetModified();
    }

    public void RevokeAiConsent() {
        EnsureNotDeleted();
        if (AiConsentAcceptedAt is null) {
            return;
        }

        AiConsentAcceptedAt = null;
        WithdrawWeeklyAnalysis(DomainTime.UtcNow);
        _privacyConsentEvents.Add(UserPrivacyConsentEvent.Create(Id,
            PrivacyConsentPurpose.AiProcessing, granted: false,
            PrivacyNoticeVersions.LegacyUnversioned, DomainTime.UtcNow));
        SetModified();
    }

    public void SetLanguage(string language) {
        EnsureNotDeleted();
        if (ApplyPreferencesChanges(
            dashboardLayoutJson: null,
            language: language,
            theme: null,
            uiStyle: null,
            pushNotificationsEnabled: null,
            fastingPushNotificationsEnabled: null,
            socialPushNotificationsEnabled: null,
            reminderDelays: default)) {
            Preferences.Touch();
        }
    }

    public void LinkTelegram(long telegramUserId) {
        EnsureNotDeleted();
        if (telegramUserId <= 0) {
            throw new ArgumentOutOfRangeException(nameof(telegramUserId));
        }
        if (TelegramUserId == telegramUserId) {
            if (!TelegramLinkVerifiedForRecovery && (Email is null || IsEmailConfirmed)) {
                TelegramLinkVerifiedForRecovery = true;
                SetModified();
            }
            return;
        }
        if (TelegramUserId.HasValue) {
            throw new InvalidOperationException("Disconnect the current Telegram identity before linking another one.");
        }
        ApplyAccountState(GetAccountState().WithTelegram(telegramUserId));
        TelegramLinkVerifiedForRecovery = Email is null || IsEmailConfirmed;
        AdvanceSecurityVersion();
        SetModified();
    }

    public void BindTelegramOidcIdentity(string issuer, string subject) {
        EnsureNotDeleted();
        if (!TelegramUserId.HasValue) {
            throw new InvalidOperationException("Link Telegram before binding its OIDC identity.");
        }
        string validatedIssuer = DomainGuard.RequiredText(issuer, 200, nameof(issuer));
        string validatedSubject = DomainGuard.RequiredText(subject, 255, nameof(subject));
        if (TelegramOidcIssuer is not null || TelegramOidcSubject is not null) {
            if (!string.Equals(TelegramOidcIssuer, validatedIssuer, StringComparison.Ordinal) ||
                !string.Equals(TelegramOidcSubject, validatedSubject, StringComparison.Ordinal)) {
                throw new InvalidOperationException("The Telegram OIDC identity does not match the linked identity.");
            }
            return;
        }
        TelegramOidcIssuer = validatedIssuer;
        TelegramOidcSubject = validatedSubject;
        SetModified();
    }

    public void UnlinkTelegram() {
        EnsureNotDeleted();
        if (!TelegramUserId.HasValue) {
            return;
        }
        bool hasPasswordLogin = HasPassword && Email is not null && IsEmailConfirmed;
        bool hasGoogleLogin = GoogleIssuer is not null && GoogleSubject is not null;
        if (!hasPasswordLogin && !hasGoogleLogin) {
            throw new InvalidOperationException("Add another sign-in method before disconnecting Telegram.");
        }
        ApplyAccountState(GetAccountState().WithTelegram(null));
        TelegramLinkVerifiedForRecovery = false;
        TelegramOidcIssuer = null;
        TelegramOidcSubject = null;
        AdvanceSecurityVersion();
        SetModified();
    }

    public void SetTimeZone(string timeZoneId) {
        EnsureNotDeleted();
        string normalized = DomainGuard.RequiredText(timeZoneId, 100, nameof(timeZoneId));
        var zone = TimeZoneInfo.FindSystemTimeZoneById(normalized);
        if (!string.Equals(zone.Id, "UTC", StringComparison.Ordinal) && !zone.HasIanaId) {
            throw new ArgumentException("An IANA time zone is required.", nameof(timeZoneId));
        }
        if (string.Equals(TimeZoneId, zone.Id, StringComparison.Ordinal)) {
            return;
        }
        TimeZoneId = zone.Id;
        Preferences.UpdatePersonalReminders(default, preferencesChanged: false, timeZoneChanged: true);
    }

    public void UpdatePersonalInfo(
        string? firstName = null,
        string? lastName = null,
        DateTime? birthDate = null,
        string? gender = null,
        double? weight = null,
        double? height = null) {
        UpdatePersonalInfoCore(firstName, lastName, birthDate, gender, weight, height, birthDateSpecified: false);
    }

    public void UpdatePersonalInfoChanges(UserPersonalInfoChanges changes) {
        EnsureNotDeleted();
        ArgumentNullException.ThrowIfNull(changes);
        ArgumentNullException.ThrowIfNull(changes.BirthDate, nameof(changes));
        ArgumentNullException.ThrowIfNull(changes.HeightCm, nameof(changes));
        UpdatePersonalInfoCore(
            changes.FirstName, changes.LastName,
            changes.BirthDate.IsSet ? changes.BirthDate.Value.EncodedDateTime : null,
            changes.Gender, changes.WeightKg?.Value,
            changes.HeightCm.IsSet ? changes.HeightCm.Value.Value : null,
            birthDateSpecified: !changes.BirthDate.IsUnchanged,
            heightSpecified: !changes.HeightCm.IsUnchanged);
    }

    public void UpdatePersonalInfo(UserPersonalInfoUpdate update) {
        UpdatePersonalInfoCore(
            update.FirstName,
            update.LastName,
            update.BirthDate,
            update.Gender,
            update.WeightKg?.Value,
            update.HeightCm?.Value,
            update.BirthDateSpecified);
    }

    private void UpdatePersonalInfoCore(
        string? nextFirstName,
        string? nextLastName,
        DateTime? nextBirthDate,
        string? nextGender,
        double? nextWeight,
        double? nextHeight,
        bool birthDateSpecified,
        bool heightSpecified = false) {
        EnsureNotDeleted();
        (string? firstName, string? lastName) = (FirstName, LastName);
        (DateTime? birthDate, string? gender, double? weight, double? height) = (BirthDate, Gender, WeightKg, HeightCm);
        if (ApplyPersonalInfoChanges(
            nextFirstName,
            nextLastName,
            nextBirthDate,
            nextGender,
            nextWeight,
            nextHeight,
            birthDateSpecified,
            heightSpecified)) {
            if (birthDate != BirthDate || !string.Equals(gender, Gender, StringComparison.Ordinal)
                || !NullableAreClose(weight, WeightKg) || !NullableAreClose(height, HeightCm)) {
                NutritionProfile.Touch();
            }
            if (!string.Equals(firstName, FirstName, StringComparison.Ordinal)
                || !string.Equals(lastName, LastName, StringComparison.Ordinal)) {
                SetModified();
            }
        }
    }

    public void UpdateActivity(
        ActivityLevel? activityLevel = null,
        int? stepGoal = null,
        double? hydrationGoal = null) {
        UpdateActivity(new UserActivityUpdate(activityLevel, stepGoal, hydrationGoal));
    }

    public void UpdateActivity(UserActivityUpdate update) {
        EnsureNotDeleted();
        UserDailyGoals previousGoals = NutritionProfile.GetDailyGoals();
        bool changed = ApplyActivityChanges(update.ActivityLevel, update.StepGoal, update.HydrationGoal);
        if (update.HydrationGoal.HasValue || update.HydrationGoalSpecified) {
            // The profile field is a legacy write alias for the daily water target.
            double? water = update.HydrationGoal.HasValue ? HydrationGoal : null;
            changed |= WaterGoal != water || HydrationGoal != water;
            HydrationGoal = WaterGoal = water;
        }
        if (changed) {
            RecordGoalChanges(previousGoals);
            NutritionProfile.Touch();
        }
    }

    public static bool IsValidMeasurementSystem(string? value) => value is "metric" or "imperial";

    public void UpdatePreferences(UserPreferenceUpdate update) {
        EnsureNotDeleted();
        update.PersonalReminders.Validate();
        bool preferencesChanged = ApplyPreferencesChanges(
            update.DashboardLayoutJson,
            update.Language,
            update.Theme,
            update.UiStyle,
            update.PushNotificationsEnabled,
            update.FastingPushNotificationsEnabled,
            update.SocialPushNotificationsEnabled,
            update.ReminderDelays,
            update.SurfaceStyle,
            update.MeasurementSystem);
        if (update.WeeklyAnalysisPushEnabled is { } weekly && weekly != Preferences.WeeklyAnalysisPushEnabled) {
            Preferences.WeeklyAnalysisPushEnabled = weekly;
            preferencesChanged = true;
        }
        Preferences.UpdatePersonalReminders(update.PersonalReminders, preferencesChanged);
    }

    public void UpdateProfileMedia(
        string? profileImage = null,
        ImageAssetId? profileImageAssetId = null) {
        UpdateProfileMedia(new UserProfileMediaUpdate(profileImage, profileImageAssetId));
    }

    public void UpdateProfileMedia(UserProfileMediaUpdate update) {
        EnsureNotDeleted();
        if (ApplyProfileMediaChanges(update.ProfileImage, update.ProfileImageAssetId, update.ProfileImageSpecified)) {
            SetModified();
        }
    }

    private bool ApplyPersonalInfoChanges(
        string? firstName,
        string? lastName,
        DateTime? birthDate,
        string? gender,
        double? weight,
        double? height,
        bool birthDateSpecified = false,
        bool heightSpecified = false) {
        string? normalizedFirstName = NormalizeOptionalProfileText(firstName);
        string? normalizedLastName = NormalizeOptionalProfileText(lastName);
        DateTime? normalizedBirthDate = NormalizeOptionalUtcDate(birthDate);

        EnsureBirthDateIsNotFuture(normalizedBirthDate);
        EnsureProfileWeight(weight, nameof(weight));
        EnsureProfileHeight(height, nameof(height));

        UserPersonalProfileState state = GetPersonalProfileState();
        bool changed = false;

        if (firstName is not null && !string.Equals(state.FirstName, normalizedFirstName, StringComparison.Ordinal)) {
            state = state with { FirstName = normalizedFirstName };
            changed = true;
        }

        if (lastName is not null && !string.Equals(state.LastName, normalizedLastName, StringComparison.Ordinal)) {
            state = state with { LastName = normalizedLastName };
            changed = true;
        }

        if ((birthDateSpecified || normalizedBirthDate.HasValue) && state.BirthDate != normalizedBirthDate) {
            state = state with { BirthDate = normalizedBirthDate };
            changed = true;
        }

        if (gender is not null) {
            string normalizedGender = NormalizeRequiredGender(gender, nameof(gender));
            if (!string.Equals(state.Gender, normalizedGender, StringComparison.Ordinal)) {
                state = state with { Gender = normalizedGender };
                changed = true;
            }
        }

        if (weight.HasValue && !NullableAreClose(state.WeightKg, weight.Value)) {
            state = state with { WeightKg = weight };
            changed = true;
        }

        if ((heightSpecified || height.HasValue) && !NullableAreClose(state.HeightCm, height)) {
            state = state with { HeightCm = height };
            changed = true;
        }

        if (changed) {
            ApplyPersonalProfileState(state);
        }

        return changed;
    }

    private bool ApplyActivityChanges(
        ActivityLevel? activityLevel,
        int? stepGoal,
        double? hydrationGoal) {
        EnsureActivityLevel(activityLevel, nameof(activityLevel));

        UserActivityGoals updatedActivityGoals = GetActivityGoals().With(
            stepGoal: stepGoal,
            hydrationGoal: hydrationGoal);
        UserPersonalProfileState state = GetPersonalProfileState();

        bool changed = false;

        if (activityLevel.HasValue && state.ActivityLevel != activityLevel.Value) {
            state = state with { ActivityLevel = activityLevel.Value };
            changed = true;
        }

        if (StepGoal != updatedActivityGoals.StepGoal || !NullableAreClose(HydrationGoal, updatedActivityGoals.HydrationGoal)) {
            ApplyActivityGoals(updatedActivityGoals);
            changed = true;
        }

        if (changed) {
            ApplyPersonalProfileState(state);
        }

        return changed;
    }

    private bool ApplyProfileMediaChanges(string? profileImage, ImageAssetId? profileImageAssetId, bool profileImageSpecified = false) {
        string? normalizedProfileImage = NormalizeOptionalProfileText(profileImage);
        UserProfileMediaState state = GetProfileMediaState();
        bool changed = false;

        if ((profileImage is not null || profileImageSpecified) && !string.Equals(state.ProfileImage, normalizedProfileImage, StringComparison.Ordinal)) {
            state = state with { ProfileImage = normalizedProfileImage };
            changed = true;
        }

        if ((profileImageAssetId.HasValue || profileImageSpecified) && state.ProfileImageAssetId != profileImageAssetId) {
            state = state with { ProfileImageAssetId = profileImageAssetId };
            changed = true;
        }

        if (changed) {
            ApplyProfileMediaState(state);
        }

        return changed;
    }

    private bool ApplyPreferencesChanges(
        string? dashboardLayoutJson,
        string? language,
        string? theme,
        string? uiStyle,
        bool? pushNotificationsEnabled,
        bool? fastingPushNotificationsEnabled,
        bool? socialPushNotificationsEnabled,
        FastingReminderDelayUpdate reminderDelays,
        string? surfaceStyle = null,
        string? measurementSystem = null) {
        UserPreferenceState state = GetPreferenceState();
        int? fastingCheckInReminderHours = reminderDelays.FirstHours;
        int? fastingCheckInFollowUpReminderHours = reminderDelays.FollowUpHours;

        EnsureLanguage(language, nameof(language));
        EnsureTheme(theme, nameof(theme));
        EnsureUiStyle(uiStyle, nameof(uiStyle));
        FastingReminderSettings.EnsureHour(fastingCheckInReminderHours, nameof(fastingCheckInReminderHours));
        FastingReminderSettings.EnsureHour(fastingCheckInFollowUpReminderHours, nameof(fastingCheckInFollowUpReminderHours));

        UserPreferenceState nextState = ApplyPreferenceTextChanges(state, dashboardLayoutJson, language, theme, uiStyle);
        if (measurementSystem is not null) {
            if (!IsValidMeasurementSystem(measurementSystem)) {
                throw new ArgumentOutOfRangeException(nameof(measurementSystem), "Measurement system must be metric or imperial.");
            }
            nextState = nextState with { MeasurementSystem = measurementSystem };
        }
        if (surfaceStyle is not null) {
            if (!SurfaceStyleCode.TryParse(surfaceStyle, out SurfaceStyleCode parsedSurface)) {
                throw new ArgumentOutOfRangeException(nameof(surfaceStyle), "Surface style must be one of the supported codes.");
            }

            nextState = nextState with { SurfaceStyle = parsedSurface.Value };
        }
        nextState = ApplyNotificationPreferenceChanges(
            nextState,
            pushNotificationsEnabled,
            fastingPushNotificationsEnabled,
            socialPushNotificationsEnabled);
        nextState = nextState with { ReminderDelays = nextState.ReminderDelays.Merge(reminderDelays) };

        if (nextState == state) {
            return false;
        }

        ApplyPreferenceState(nextState);
        return true;

    }

    private static UserPreferenceState ApplyPreferenceTextChanges(
        UserPreferenceState state,
        string? dashboardLayoutJson,
        string? language,
        string? theme,
        string? uiStyle) {
        state = ApplyStringPreference(
            state,
            dashboardLayoutJson,
            value => DomainGuard.OptionalJson(value, DashboardLayoutJsonMaxLength, nameof(dashboardLayoutJson)),
            static (current, value) => current with { DashboardLayoutJson = value });
        state = ApplyStringPreference(state, language, value => NormalizeOptionalLanguage(value!, nameof(language)), static (current, value) => current with { Language = value });
        state = ApplyStringPreference(state, theme, value => NormalizeOptionalTheme(value!, nameof(theme)), static (current, value) => current with { Theme = value });
        return ApplyStringPreference(state, uiStyle, value => NormalizeOptionalUiStyle(value!, nameof(uiStyle)), static (current, value) => current with { UiStyle = value });
    }

    private static UserPreferenceState ApplyNotificationPreferenceChanges(
        UserPreferenceState state,
        bool? pushNotificationsEnabled,
        bool? fastingPushNotificationsEnabled,
        bool? socialPushNotificationsEnabled) {
        state = pushNotificationsEnabled.HasValue
            ? state with { PushNotificationsEnabled = pushNotificationsEnabled.Value }
            : state;
        state = fastingPushNotificationsEnabled.HasValue
            ? state with { FastingPushNotificationsEnabled = fastingPushNotificationsEnabled.Value }
            : state;
        return socialPushNotificationsEnabled.HasValue
            ? state with { SocialPushNotificationsEnabled = socialPushNotificationsEnabled.Value }
            : state;
    }

    private static UserPreferenceState ApplyStringPreference(
        UserPreferenceState state,
        string? value,
        Func<string?, string?> normalize,
        Func<UserPreferenceState, string?, UserPreferenceState> apply) {
        return value is null
            ? state
            : apply(state, normalize(value));
    }

}
