using System.Diagnostics.CodeAnalysis;
using FoodDiary.Modules.Images.Contracts.ValueObjects.Ids;
using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Entities.Tracking;
using FoodDiary.Modules.Users.Domain.Contracts.Enums;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.ValueObjects.Ids;
using DesiredWaistValueObject = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.DesiredWaistCm;
using DesiredWeightValueObject = FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.DesiredWeightKg;
using ProfileHeightValueObject = FoodDiary.Modules.Users.Domain.ValueObjects.ProfileHeightCm;
using ProfileWeightValueObject = FoodDiary.Modules.Users.Domain.ValueObjects.ProfileWeightKg;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed partial class User : AggregateRoot<UserId> {
    private const long DefaultAiInputTokenLimit = 5_000_000;
    private const long DefaultAiOutputTokenLimit = 1_000_000;
    private const double ComparisonEpsilon = 0.000001d;

    public string? Email { get; private set; }
    public string Password { get; private set; } = string.Empty;
    public bool HasPassword { get; private set; }
    public bool MustChangePassword { get; private set; }
    public string? GoogleIssuer { get; private set; }
    public string? GoogleSubject { get; private set; }
    public string? FacebookAppId { get; private set; }
    public string? FacebookSubject { get; private set; }
    public bool IsEmailConfirmed { get; private set; }
    public string? EmailConfirmationTokenHash { get; private set; }
    public DateTime? EmailConfirmationTokenExpiresAtUtc { get; private set; }
    public DateTime? EmailConfirmationSentAtUtc { get; private set; }
    public string? PasswordResetTokenHash { get; private set; }
    public DateTime? PasswordResetTokenExpiresAtUtc { get; private set; }
    public DateTime? PasswordResetSentAtUtc { get; private set; }
    public DateTime? LastLoginAtUtc { get; private set; }
    public UserActivity? Activity { get; [ExcludeFromCodeCoverage] private set; }
    public string? FirstName { get; private set; }
    public string? LastName { get; private set; }
    public DateTime? BirthDate { get => NutritionProfile.BirthDate; private set => NutritionProfile.BirthDate = value; }
    public string? Gender { get => NutritionProfile.Gender; private set => NutritionProfile.Gender = value; }
    public double? WeightKg { get => NutritionProfile.WeightKg; private set => NutritionProfile.WeightKg = value; }
    public double? DesiredWeightKg { get => NutritionProfile.DesiredWeightKg; private set => NutritionProfile.DesiredWeightKg = value; }
    public double? DesiredWaistCm { get => NutritionProfile.DesiredWaistCm; private set => NutritionProfile.DesiredWaistCm = value; }
    public double? HeightCm { get => NutritionProfile.HeightCm; private set => NutritionProfile.HeightCm = value; }
    public ActivityLevel? ActivityLevel { get => NutritionProfile.ActivityLevel; private set => NutritionProfile.ActivityLevel = value; }
    public double? DailyCalorieTarget { get => NutritionProfile.DailyCalorieTarget; private set => NutritionProfile.DailyCalorieTarget = value; }
    public double? ProteinTarget { get => NutritionProfile.ProteinTarget; private set => NutritionProfile.ProteinTarget = value; }
    public double? FatTarget { get => NutritionProfile.FatTarget; private set => NutritionProfile.FatTarget = value; }
    public double? CarbTarget { get => NutritionProfile.CarbTarget; private set => NutritionProfile.CarbTarget = value; }
    public double? FiberTarget { get => NutritionProfile.FiberTarget; private set => NutritionProfile.FiberTarget = value; }
    public int? StepGoal { get => NutritionProfile.StepGoal; private set => NutritionProfile.StepGoal = value; }
    public double? WaterGoal { get => NutritionProfile.WaterGoal; private set => NutritionProfile.WaterGoal = value; }
    public double? HydrationGoal { get => NutritionProfile.HydrationGoal; private set => NutritionProfile.HydrationGoal = value; }
    public bool CalorieCyclingEnabled { get => NutritionProfile.CalorieCyclingEnabled; private set => NutritionProfile.CalorieCyclingEnabled = value; }
    public bool ScaleMacrosWithCalories { get => NutritionProfile.ScaleMacrosWithCalories; private set => NutritionProfile.ScaleMacrosWithCalories = value; }
    public double? MondayCalories { get => NutritionProfile.MondayCalories; private set => NutritionProfile.MondayCalories = value; }
    public double? TuesdayCalories { get => NutritionProfile.TuesdayCalories; private set => NutritionProfile.TuesdayCalories = value; }
    public double? WednesdayCalories { get => NutritionProfile.WednesdayCalories; private set => NutritionProfile.WednesdayCalories = value; }
    public double? ThursdayCalories { get => NutritionProfile.ThursdayCalories; private set => NutritionProfile.ThursdayCalories = value; }
    public double? FridayCalories { get => NutritionProfile.FridayCalories; private set => NutritionProfile.FridayCalories = value; }
    public double? SaturdayCalories { get => NutritionProfile.SaturdayCalories; private set => NutritionProfile.SaturdayCalories = value; }
    public double? SundayCalories { get => NutritionProfile.SundayCalories; private set => NutritionProfile.SundayCalories = value; }
    public string? ProfileImage { get; private set; }
    public ImageAssetId? ProfileImageAssetId { get; private set; }
    public string? DashboardLayoutJson { get => Preferences.DashboardLayoutJson; private set => Preferences.DashboardLayoutJson = value; }
    public string? Language { get => Preferences.Language; private set => Preferences.Language = value; }
    public string? Theme { get => Preferences.Theme; private set => Preferences.Theme = value; }
    public string? UiStyle { get => Preferences.UiStyle; private set => Preferences.UiStyle = value; }
    public string SurfaceStyle { get => Preferences.SurfaceStyle; private set => Preferences.SurfaceStyle = value; }
    public string MeasurementSystem { get => Preferences.MeasurementSystem; private set => Preferences.MeasurementSystem = value; }
    public bool PushNotificationsEnabled { get => Preferences.PushNotificationsEnabled; private set => Preferences.PushNotificationsEnabled = value; }
    public bool FastingPushNotificationsEnabled { get => Preferences.FastingPushNotificationsEnabled; private set => Preferences.FastingPushNotificationsEnabled = value; }
    public bool SocialPushNotificationsEnabled { get => Preferences.SocialPushNotificationsEnabled; private set => Preferences.SocialPushNotificationsEnabled = value; }
    public int FastingCheckInReminderHours { get => Preferences.FastingCheckInReminderHours; private set => Preferences.FastingCheckInReminderHours = value; }
    public int FastingCheckInFollowUpReminderHours { get => Preferences.FastingCheckInFollowUpReminderHours; private set => Preferences.FastingCheckInFollowUpReminderHours = value; }
    public long? TelegramUserId { get; private set; }
    public bool TelegramLinkVerifiedForRecovery { get; private set; }
    public string? TelegramOidcIssuer { get; private set; }
    public string? TelegramOidcSubject { get; private set; }
    public string? TimeZoneId { get => Preferences.TimeZoneId; private set => Preferences.TimeZoneId = value; }
    public long AiInputTokenLimit { get; private set; } = DefaultAiInputTokenLimit;
    public long AiOutputTokenLimit { get; private set; } = DefaultAiOutputTokenLimit;
    public DateTime? AiConsentAcceptedAt { get; private set; }
    public DateTime? PremiumTrialStartedAtUtc { get; private set; }
    public DateTime? PremiumTrialEndsAtUtc { get; private set; }
    public bool PremiumTrialRestrictedByTelegram { get; private set; }
    public DateTime? PremiumAccessEndsAtUtc { get; private set; }
    public const int ManualPremiumReasonMaxLength = 500;
    public DateTime? ManualPremiumEndsAtUtc { get; private set; }
    public string? ManualPremiumReason { get; private set; }

    public void SetManualPremiumGrant(DateTime? endsAtUtc, string? reason) {
        EnsureNotDeleted();
        DateTime? end = endsAtUtc is { } value ? NormalizeUtcTimestamp(value, nameof(endsAtUtc)) : null;
        string? normalizedReason = end.HasValue ? reason?.Trim() : null;
        if (end.HasValue && (string.IsNullOrEmpty(normalizedReason) || normalizedReason.Length > ManualPremiumReasonMaxLength)) {
            throw new ArgumentException("A reason of up to 500 characters is required.", nameof(reason));
        }
        if (ManualPremiumEndsAtUtc == end && string.Equals(ManualPremiumReason, normalizedReason, StringComparison.Ordinal)) {
            return;
        }
        if (ManualPremiumEndsAtUtc != end) {
            AdvanceSecurityVersion();
        }
        ManualPremiumEndsAtUtc = end;
        ManualPremiumReason = normalizedReason;
        SetModified();
    }

    public void SetPremiumAccessEnd(DateTime? endsAtUtc) {
        EnsureNotDeleted();
        PremiumAccessEndsAtUtc = endsAtUtc is { } end ? NormalizeUtcTimestamp(end, nameof(endsAtUtc)) : null;
        SetModified();
    }
    public bool IsActive { get; private set; } = true;
    public DateTime? DeletedAt { get; private set; }
    public long SecurityVersion { get; private set; }

    private readonly List<WeightGoal> _weightGoals = [];
    private readonly List<WaistGoal> _waistGoals = [];
    private readonly List<UserRole> _userRoles = [];
    public IReadOnlyCollection<WeightGoal> WeightGoals => _weightGoals.AsReadOnly();
    public IReadOnlyCollection<WaistGoal> WaistGoals => _waistGoals.AsReadOnly();
    public IReadOnlyCollection<UserRole> UserRoles => _userRoles.AsReadOnly();

    public UserPreferences Preferences { get; private set; } = null!;
    public UserNutritionProfile NutritionProfile { get; private set; } = null!;

    private User() {
    }

    public static User Create(string email, string hashedPassword, bool hasPassword = true) {
        string normalizedEmail = NormalizeRequiredEmail(email);
        return CreateCore(normalizedEmail, hashedPassword, hasPassword);
    }

    public static User CreateTelegram(long telegramUserId, string inaccessiblePasswordHash, bool premiumTrialRestricted = false) {
        if (telegramUserId <= 0) {
            throw new ArgumentOutOfRangeException(nameof(telegramUserId));
        }

        User user = CreateCore(normalizedEmail: null, inaccessiblePasswordHash, hasPassword: false);
        user.ApplyAccountState(user.GetAccountState().WithTelegram(telegramUserId));
        user.TelegramLinkVerifiedForRecovery = true;
        user.PremiumTrialRestrictedByTelegram = premiumTrialRestricted;
        return user;
    }

    public static User CreateSystemContentOwner() {
        User user = CreateCore(SystemContentOwner.Id, normalizedEmail: null, normalizedPassword: string.Empty, hasPassword: false);
        user.ApplyAccountState(user.GetAccountState().Deactivate());
        return user;
    }

    private static User CreateCore(string? normalizedEmail, string hashedPassword, bool hasPassword) {
        string normalizedPassword = NormalizeRequiredPasswordHash(hashedPassword);
        return CreateCore(UserId.New(), normalizedEmail, normalizedPassword, hasPassword);
    }

    private static User CreateCore(UserId userId, string? normalizedEmail, string normalizedPassword, bool hasPassword) {
        var user = new User {
            Id = userId,
            Preferences = UserPreferences.Create(userId),
            NutritionProfile = UserNutritionProfile.Create(userId),
            Email = normalizedEmail,
            Password = normalizedPassword,
            HasPassword = hasPassword,
            MustChangePassword = false,
            IsEmailConfirmed = false,
        };
        user.ApplySecurityState(UserSecurityState.CreateInitial(normalizedPassword, hasPassword));
        user.ApplyPersonalProfileState(UserPersonalProfileState.CreateInitial());
        user.ApplyProfileMediaState(UserProfileMediaState.CreateInitial());
        user.ApplyPreferenceState(UserPreferenceState.CreateInitial());
        user.ApplyGoalState(UserGoalState.CreateInitial());
        user.ApplyAccountState(UserAccountState.CreateInitial());
        user.ApplyAiQuotaState(UserAiQuotaState.CreateInitial(DefaultAiInputTokenLimit, DefaultAiOutputTokenLimit));
        user.SetCreated();
        return user;
    }

    private static string NormalizeRequiredEmail(string value) {
        return EmailAddress.Create(value).Value;
    }

    private static string NormalizeRequiredPasswordHash(string value) {
        return string.IsNullOrWhiteSpace(value) ? throw new ArgumentException("Password hash is required.", nameof(value)) : value;
    }

    private static string NormalizeRequiredTokenHash(string value, string paramName) {
        return string.IsNullOrWhiteSpace(value)
            ? throw new ArgumentException("Token hash is required.", paramName)
            : value.Trim();
    }

    private static DateTime NormalizeUtcTimestamp(DateTime value, string paramName) {
        return value.Kind == DateTimeKind.Unspecified ? throw new ArgumentOutOfRangeException(paramName, "UTC timestamp kind must be specified.") : value.ToUniversalTime();
    }

    private static DateTime NormalizeOptionalAuditTimestamp(DateTime? value, string paramName) {
        return value.HasValue
            ? NormalizeUtcTimestamp(value.Value, paramName)
            : DomainTime.UtcNow;
    }

    private static void EnsureFutureUtc(DateTime value, string paramName) {
        if (value <= DomainTime.UtcNow) {
            throw new ArgumentOutOfRangeException(paramName, "Date must be in the future (UTC).");
        }
    }

    private static void EnsureExpiresAfterIssuance(DateTime expiresAtUtc, DateTime issuedAtUtc, string paramName) {
        if (expiresAtUtc <= issuedAtUtc) {
            throw new ArgumentOutOfRangeException(paramName, "Expiration must be later than issuance.");
        }
    }

    private DateTime LatestAuditTimestamp(DateTime candidateUtc) {
        DateTime currentAuditTimestamp = ModifiedOnUtc ?? CreatedOnUtc;
        return currentAuditTimestamp > candidateUtc ? currentAuditTimestamp : candidateUtc;
    }

    public static bool IsValidBirthDate(DateTime? value) =>
        NormalizeOptionalUtcDate(value) is not { } day || day <= DomainTime.UtcNow.Date;

    private static void EnsureBirthDateIsNotFuture(DateTime? birthDate) {
        if (!IsValidBirthDate(birthDate)) {
            throw new ArgumentOutOfRangeException(nameof(birthDate), "Birth date cannot be in the future.");
        }
    }

    private static DateTime? NormalizeOptionalUtcDate(DateTime? value) {
        if (!value.HasValue) {
            return null;
        }

        DateTime utcValue = value.Value.Kind == DateTimeKind.Unspecified
            ? DateTime.SpecifyKind(value.Value, DateTimeKind.Utc)
            : value.Value.ToUniversalTime();
        return DateTime.SpecifyKind(utcValue.Date, DateTimeKind.Utc);
    }

    private static void EnsureProfileWeight(double? value, string paramName) {
        ValidateProfileMeasurement(value, paramName, ProfileWeightValueObject.Create);
    }

    private static void EnsureProfileHeight(double? value, string paramName) {
        ValidateProfileMeasurement(value, paramName, ProfileHeightValueObject.Create);
    }

    private static void ValidateProfileMeasurement<TValue>(double? value, string paramName, Func<double, TValue> factory) {
        if (!value.HasValue) {
            return;
        }

        try {
            _ = factory(value.Value);
        } catch (ArgumentOutOfRangeException ex) {
            throw new ArgumentOutOfRangeException(paramName, ex.Message);
        }
    }

    private void EnsureNotDeleted() {
        EnsureNotSystemContentOwner();
        if (DeletedAt is not null) {
            throw new InvalidOperationException("Deleted user cannot be mutated. Use Restore() first.");
        }
    }

    private void EnsureNotSystemContentOwner() {
        if (Id == SystemContentOwner.Id) {
            throw new InvalidOperationException("System content owner cannot be mutated.");
        }
    }

    private void AdvanceSecurityVersion() {
        SecurityVersion = checked(SecurityVersion + 1);
    }

    public double? GetCalorieTargetForDate(DateTime date) {
        return GetCalorieSchedule().GetTargetForDate(date);
    }

    public double GetWeeklyCalorieTarget() {
        return GetCalorieSchedule().GetWeeklyTarget();
    }

    private UserNutritionGoals GetNutritionGoals() {
        return UserNutritionGoals.Create(
            DailyCalorieTarget,
            ProteinTarget,
            FatTarget,
            CarbTarget,
            FiberTarget,
            WaterGoal);
    }

    private UserCalorieSchedule GetCalorieSchedule() {
        return new UserCalorieSchedule(
            DailyCalorieTarget,
            CalorieCyclingEnabled,
            MondayCalories,
            TuesdayCalories,
            WednesdayCalories,
            ThursdayCalories,
            FridayCalories,
            SaturdayCalories,
            SundayCalories);
    }

    private UserGoalState GetGoalState() {
        return new UserGoalState(
            DailyCalorieTarget,
            ProteinTarget,
            FatTarget,
            CarbTarget,
            FiberTarget,
            WaterGoal,
            DesiredWeightKg,
            DesiredWaistCm,
            CalorieCyclingEnabled,
            MondayCalories,
            TuesdayCalories,
            WednesdayCalories,
            ThursdayCalories,
            FridayCalories,
            SaturdayCalories,
            SundayCalories,
            ScaleMacrosWithCalories);
    }

    private void ApplyGoalState(UserGoalState state) {
        _ = new UserCalorieSchedule(
            state.DailyCalorieTarget,
            state.CalorieCyclingEnabled,
            state.MondayCalories,
            state.TuesdayCalories,
            state.WednesdayCalories,
            state.ThursdayCalories,
            state.FridayCalories,
            state.SaturdayCalories,
            state.SundayCalories);

        if (state.CalorieCyclingEnabled && state.ScaleMacrosWithCalories) {
            double macroCalories = UserDailyGoals.GetMacroCalories(state.ProteinTarget, state.FatTarget, state.CarbTarget);
            if (!double.IsFinite(macroCalories) || macroCalories <= 0) {
                throw new ArgumentOutOfRangeException(nameof(state),
                    "Scaling requires a positive, finite energy total from protein, fat and carbohydrate targets.");
            }
        }

        DailyCalorieTarget = state.DailyCalorieTarget;
        ProteinTarget = state.ProteinTarget;
        FatTarget = state.FatTarget;
        CarbTarget = state.CarbTarget;
        FiberTarget = state.FiberTarget;
        if (DesiredWeightKg != state.DesiredWeightKg || DesiredWaistCm != state.DesiredWaistCm) {
            NutritionProfile.AdvanceGoalRevision();
        }
        WaterGoal = state.WaterGoal;
        DesiredWeightKg = state.DesiredWeightKg;
        DesiredWaistCm = state.DesiredWaistCm;
        CalorieCyclingEnabled = state.CalorieCyclingEnabled;
        ScaleMacrosWithCalories = state.ScaleMacrosWithCalories;
        MondayCalories = state.MondayCalories;
        TuesdayCalories = state.TuesdayCalories;
        WednesdayCalories = state.WednesdayCalories;
        ThursdayCalories = state.ThursdayCalories;
        FridayCalories = state.FridayCalories;
        SaturdayCalories = state.SaturdayCalories;
        SundayCalories = state.SundayCalories;
    }

    private UserActivityGoals GetActivityGoals() {
        return UserActivityGoals.Create(StepGoal, HydrationGoal);
    }

    private void ApplyActivityGoals(UserActivityGoals goals) {
        StepGoal = goals.StepGoal;
        HydrationGoal = goals.HydrationGoal;
    }

    private UserProfileState GetProfileState() {
        return new UserProfileState(
            FirstName,
            LastName,
            BirthDate,
            Gender,
            WeightKg,
            HeightCm,
            ActivityLevel,
            ProfileImage,
            ProfileImageAssetId,
            DashboardLayoutJson,
            Language,
            Theme,
            UiStyle,
            PushNotificationsEnabled,
            FastingPushNotificationsEnabled,
            SocialPushNotificationsEnabled,
            FastingCheckInReminderHours,
            FastingCheckInFollowUpReminderHours,
            SurfaceStyle,
            MeasurementSystem);
    }

    private UserPersonalProfileState GetPersonalProfileState() {
        return GetProfileState().PersonalInfo;
    }

    private UserPreferenceState GetPreferenceState() {
        return GetProfileState().Preferences;
    }

    private UserProfileMediaState GetProfileMediaState() {
        return GetProfileState().Media;
    }

    private void ApplyPersonalProfileState(UserPersonalProfileState state) {
        FirstName = state.FirstName;
        LastName = state.LastName;
        BirthDate = state.BirthDate;
        Gender = state.Gender;
        WeightKg = state.WeightKg;
        HeightCm = state.HeightCm;
        ActivityLevel = state.ActivityLevel;
    }

    private void ApplyPreferenceState(UserPreferenceState state) {
        DashboardLayoutJson = state.DashboardLayoutJson;
        Language = state.Language;
        Theme = state.Theme;
        UiStyle = state.UiStyle;
        SurfaceStyle = state.SurfaceStyle;
        MeasurementSystem = state.MeasurementSystem;
        PushNotificationsEnabled = state.PushNotificationsEnabled;
        FastingPushNotificationsEnabled = state.FastingPushNotificationsEnabled;
        SocialPushNotificationsEnabled = state.SocialPushNotificationsEnabled;
        FastingCheckInReminderHours = state.FastingCheckInReminderHours;
        FastingCheckInFollowUpReminderHours = state.FastingCheckInFollowUpReminderHours;
    }

    private void ApplyProfileMediaState(UserProfileMediaState state) {
        ProfileImage = state.ProfileImage;
        ProfileImageAssetId = state.ProfileImageAssetId;
    }

    private UserSecurityState GetSecurityState() {
        return new UserSecurityState(
            Password,
            HasPassword,
            MustChangePassword,
            IsEmailConfirmed,
            EmailConfirmationTokenHash,
            EmailConfirmationTokenExpiresAtUtc,
            EmailConfirmationSentAtUtc,
            PasswordResetTokenHash,
            PasswordResetTokenExpiresAtUtc,
            PasswordResetSentAtUtc,
            LastLoginAtUtc);
    }

    private void ApplySecurityState(UserSecurityState state) {
        Password = state.Password;
        HasPassword = state.HasPassword;
        MustChangePassword = state.MustChangePassword;
        IsEmailConfirmed = state.IsEmailConfirmed;
        EmailConfirmationTokenHash = state.EmailConfirmationTokenHash;
        EmailConfirmationTokenExpiresAtUtc = state.EmailConfirmationTokenExpiresAtUtc;
        EmailConfirmationSentAtUtc = state.EmailConfirmationSentAtUtc;
        PasswordResetTokenHash = state.PasswordResetTokenHash;
        PasswordResetTokenExpiresAtUtc = state.PasswordResetTokenExpiresAtUtc;
        PasswordResetSentAtUtc = state.PasswordResetSentAtUtc;
        LastLoginAtUtc = state.LastLoginAtUtc;
    }

    private UserAccountState GetAccountState() {
        return new UserAccountState(
            TelegramUserId,
            IsActive,
            DeletedAt);
    }

    private void ApplyAccountState(UserAccountState state) {
        TelegramUserId = state.TelegramUserId;
        IsActive = state.IsActive;
        DeletedAt = state.DeletedAt;
    }

    private UserAiQuotaState GetAiQuotaState() {
        return new UserAiQuotaState(
            AiInputTokenLimit,
            AiOutputTokenLimit);
    }

    private void ApplyAiQuotaState(UserAiQuotaState state) {
        AiInputTokenLimit = state.AiInputTokenLimit;
        AiOutputTokenLimit = state.AiOutputTokenLimit;
    }

    private static void EnsureLanguage(string? value, string paramName) {
        if (value is null) {
            return;
        }

        if (!LanguageCode.TryParse(value, out _)) {
            throw new ArgumentOutOfRangeException(paramName, "Language must be one of the supported codes.");
        }
    }

    private static void EnsureTheme(string? value, string paramName) {
        if (value is null) {
            return;
        }

        if (!ThemeCode.TryParse(value, out _)) {
            throw new ArgumentOutOfRangeException(paramName, "Theme must be one of the supported codes.");
        }
    }

    private static void EnsureUiStyle(string? value, string paramName) {
        if (value is null) {
            return;
        }

        if (!UiStyleCode.TryParse(value, out _)) {
            throw new ArgumentOutOfRangeException(paramName, "UI style must be one of the supported codes.");
        }
    }

    private static void EnsureDesiredWeight(double? value, string paramName) {
        if (!value.HasValue) {
            return;
        }

        try {
            _ = DesiredWeightValueObject.Create(value.Value);
        } catch (ArgumentOutOfRangeException ex) {
            throw new ArgumentOutOfRangeException(paramName, ex.Message);
        }
    }

    private static void EnsureDesiredWaist(double? value, string paramName) {
        if (!value.HasValue) {
            return;
        }

        try {
            _ = DesiredWaistValueObject.Create(value.Value);
        } catch (ArgumentOutOfRangeException ex) {
            throw new ArgumentOutOfRangeException(paramName, ex.Message);
        }
    }

    private static void EnsureDayCalorieTarget(double? value, string paramName) {
        if (!value.HasValue) {
            return;
        }

        if (double.IsNaN(value.Value) || double.IsInfinity(value.Value)) {
            throw new ArgumentOutOfRangeException(paramName, "Value must be a finite number.");
        }

        if (value.Value < 0) {
            throw new ArgumentOutOfRangeException(paramName, "Value must be non-negative.");
        }
    }

    private static void EnsureActivityLevel(ActivityLevel? value, string paramName) {
        if (value.HasValue && !Enum.IsDefined(value.Value)) {
            throw new ArgumentOutOfRangeException(paramName, "Activity level must be one of the supported values.");
        }
    }

    private static string NormalizeRequiredGender(string value, string paramName) {
        return !GenderCode.TryParse(value, out GenderCode gender) ? throw new ArgumentOutOfRangeException(paramName, "Gender must be one of the supported codes.") : gender.Value;
    }

    private static string NormalizeOptionalLanguage(string value, string paramName) {
        return !LanguageCode.TryParse(value, out LanguageCode languageCode)
            ? throw new ArgumentOutOfRangeException(paramName, "Language must be one of the supported codes.")
            : languageCode.Value;
    }

    private static string NormalizeOptionalTheme(string value, string paramName) {
        return !ThemeCode.TryParse(value, out ThemeCode themeCode)
            ? throw new ArgumentOutOfRangeException(paramName, "Theme must be one of the supported codes.")
            : themeCode.Value;
    }

    private static string NormalizeOptionalUiStyle(string value, string paramName) {
        return !UiStyleCode.TryParse(value, out UiStyleCode uiStyleCode)
            ? throw new ArgumentOutOfRangeException(paramName, "UI style must be one of the supported codes.")
            : uiStyleCode.Value;
    }

    private static string? NormalizeOptionalProfileText(string? value) {
        return value?.Trim();
    }

    private static bool NullableAreClose(double? left, double? right) {
        if (!left.HasValue && !right.HasValue) {
            return true;
        }

        if (!left.HasValue || !right.HasValue) {
            return false;
        }

        return Math.Abs(left.Value - right.Value) <= ComparisonEpsilon;
    }

    private static bool NullableAreClose(double? left, double right) {
        return left.HasValue && Math.Abs(left.Value - right) <= ComparisonEpsilon;
    }

    public void ReplaceRoles(IReadOnlyCollection<Role> roles) {
        ArgumentNullException.ThrowIfNull(roles);
        EnsureNotDeleted();
        if (roles.Any(static role => role is null)) {
            throw new ArgumentException("Roles must not contain null elements.", nameof(roles));
        }

        Role[] normalizedRoles = [.. roles.DistinctBy(role => role.Id)];
        RoleId[] requestedRoleIds = [
            .. normalizedRoles
                .Select(role => role.Id)
                .OrderBy(id => id.Value),
        ];
        RoleId[] currentRoleIds = [
            .. _userRoles
                .Select(role => role.RoleId)
                .OrderBy(id => id.Value),
        ];

        if (requestedRoleIds.SequenceEqual(currentRoleIds)) {
            return;
        }

        var nextRoles = normalizedRoles
            .Select(role => UserRole.Create(this, role))
            .ToList();

        _userRoles.Clear();
        _userRoles.AddRange(nextRoles);

        AdvanceSecurityVersion();
        SetModified();
    }

    public IReadOnlyCollection<string> GetRoleNames() {
        return _userRoles
            .Select(userRole => userRole.Role.Name)
            .Where(name => !string.IsNullOrWhiteSpace(name))
            .Distinct(StringComparer.Ordinal)
            .ToArray();
    }

    public void RecordExternalRoleMembershipChange() {
        EnsureNotSystemContentOwner();
        AdvanceSecurityVersion();
        SetModified();
    }

    public bool HasRole(string roleName) {
        return !string.IsNullOrWhiteSpace(roleName) && _userRoles.Exists(userRole => string.Equals(userRole.Role.Name, roleName.Trim(), StringComparison.Ordinal));
    }

    public bool HasUsedPremiumTrial() => PremiumTrialStartedAtUtc is not null;

    public bool HasActivePremiumTrial(DateTime nowUtc) {
        if (PremiumTrialStartedAtUtc is null || PremiumTrialEndsAtUtc is null) {
            return false;
        }

        DateTime normalizedNow = NormalizeUtcTimestamp(nowUtc, nameof(nowUtc));
        return PremiumTrialStartedAtUtc.Value <= normalizedNow && PremiumTrialEndsAtUtc.Value > normalizedNow;
    }

    public void StartPremiumTrial(DateTime startedAtUtc, TimeSpan duration) {
        EnsureNotDeleted();

        if (duration <= TimeSpan.Zero) {
            throw new ArgumentOutOfRangeException(nameof(duration), "Premium trial duration must be positive.");
        }

        if (PremiumTrialStartedAtUtc is not null) {
            throw new InvalidOperationException("Premium trial has already been used.");
        }

        DateTime normalizedStartedAt = NormalizeUtcTimestamp(startedAtUtc, nameof(startedAtUtc));
        DateTime normalizedEndsAt = normalizedStartedAt.Add(duration);

        PremiumTrialStartedAtUtc = normalizedStartedAt;
        PremiumTrialEndsAtUtc = normalizedEndsAt;

        SetModified();
    }
}
