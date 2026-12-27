using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;
using FoodDiary.Modules.Users.Domain.ValueObjects;

namespace FoodDiary.Modules.Users.Domain.Entities;

public sealed class UserPreferences : AggregateRoot<UserId> {
    public string? DashboardLayoutJson { get; internal set; }
    public string? Language { get; internal set; }
    public string MeasurementSystem { get; internal set; } = "metric";
    public string? Theme { get; internal set; }
    public string? UiStyle { get; internal set; }
    public string SurfaceStyle { get; internal set; } = SurfaceStyleCode.Default.Value;
    public bool PushNotificationsEnabled { get; internal set; }
    public bool FastingPushNotificationsEnabled { get; internal set; }
    public bool WeeklyAnalysisPushEnabled { get; internal set; }
    public bool SocialPushNotificationsEnabled { get; internal set; }
    public int FastingCheckInReminderHours { get; internal set; }
    public int FastingCheckInFollowUpReminderHours { get; internal set; }
    public bool MealReminderEnabled { get; private set; }
    public int MealReminderMinuteOfDay { get; private set; } = 1200;
    public DateTime? MealReminderChangedOnUtc { get; private set; }
    public bool WeightReminderEnabled { get; private set; }
    public int WeightReminderMinuteOfDay { get; private set; } = 540;
    public int WeightReminderIsoDayOfWeek { get; private set; } = 7;
    public DateTime? WeightReminderChangedOnUtc { get; private set; }
    public string? TimeZoneId { get; internal set; }

    private UserPreferences() { }

    internal static UserPreferences Create(UserId userId) {
        var state = new UserPreferences { Id = userId };
        state.SetCreated();
        return state;
    }

    internal void Touch() => SetModified();

    internal void UpdatePersonalReminders(PersonalReminderUpdate update, bool preferencesChanged, bool timeZoneChanged = false) {
        bool mealEnabled = update.MealReminderEnabled ?? MealReminderEnabled;
        int mealMinute = update.MealReminderMinuteOfDay ?? MealReminderMinuteOfDay;
        bool weightEnabled = update.WeightReminderEnabled ?? WeightReminderEnabled;
        int weightMinute = update.WeightReminderMinuteOfDay ?? WeightReminderMinuteOfDay;
        int weightDay = update.WeightReminderIsoDayOfWeek ?? WeightReminderIsoDayOfWeek;

        bool mealChanged = mealEnabled != MealReminderEnabled || mealMinute != MealReminderMinuteOfDay ||
            (timeZoneChanged && mealEnabled);
        bool weightChanged = weightEnabled != WeightReminderEnabled || weightMinute != WeightReminderMinuteOfDay ||
            weightDay != WeightReminderIsoDayOfWeek || (timeZoneChanged && weightEnabled);
        if (!mealChanged && !weightChanged && !preferencesChanged && !timeZoneChanged) {
            return;
        }

        Touch();
        if (mealChanged) {
            MealReminderEnabled = mealEnabled;
            MealReminderMinuteOfDay = mealMinute;
            MealReminderChangedOnUtc = ModifiedOnUtc;
        }
        if (weightChanged) {
            WeightReminderEnabled = weightEnabled;
            WeightReminderMinuteOfDay = weightMinute;
            WeightReminderIsoDayOfWeek = weightDay;
            WeightReminderChangedOnUtc = ModifiedOnUtc;
        }
    }
}
