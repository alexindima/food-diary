using FoodDiary.Domain.Primitives;
using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;
using FoodDiary.Modules.Users.Domain.Entities;

namespace FoodDiary.Modules.Users.Domain.Tests;

[ExcludeFromCodeCoverage]
public sealed class PersonalReminderPreferencesTests {
    [Fact]
    public void UpdatingOneReminderOrUnrelatedPreferences_PreservesOtherScheduleAndActivationTime() {
        DateTimeOffset initial = new(2026, 10, 19, 0, 0, 0, TimeSpan.Zero);
        using IDisposable start = DomainTime.Override(new FixedClock(initial));
        var user = User.Create("reminders@example.com", "hash");
        UserPreferences preferences = user.Preferences;
        Assert.False(preferences.MealReminderEnabled);
        Assert.False(preferences.WeightReminderEnabled);
        Assert.Null(preferences.MealReminderChangedOnUtc);
        Assert.Null(preferences.WeightReminderChangedOnUtc);

        var activate = new PersonalReminderUpdate(MealReminderEnabled: true, MealReminderMinuteOfDay: 0,
            WeightReminderEnabled: true, WeightReminderMinuteOfDay: 1439, WeightReminderIsoDayOfWeek: 1);
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PersonalReminders: activate));
        using IDisposable next = DomainTime.Override(new FixedClock(initial.AddMinutes(1)));
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default, PersonalReminders: activate));
        Assert.Equal(initial.UtcDateTime, preferences.ModifiedOnUtc);

        user.UpdatePreferences(new UserPreferenceUpdate(pushNotificationsEnabled: true));
        Assert.Equal(initial.UtcDateTime, preferences.WeightReminderChangedOnUtc);
        user.UpdatePreferences(new UserPreferenceUpdate(ReminderDelays: default,
            PersonalReminders: new PersonalReminderUpdate(WeightReminderIsoDayOfWeek: 7)));
        Assert.True(preferences.MealReminderEnabled);
        Assert.True(preferences.WeightReminderEnabled);
        Assert.Equal(0, preferences.MealReminderMinuteOfDay);
        Assert.Equal(1439, preferences.WeightReminderMinuteOfDay);
        Assert.Equal(7, preferences.WeightReminderIsoDayOfWeek);
        Assert.Equal(initial.UtcDateTime, preferences.MealReminderChangedOnUtc);
        Assert.Equal(initial.AddMinutes(1).UtcDateTime, preferences.WeightReminderChangedOnUtc);
        Assert.Null(user.ModifiedOnUtc);

        using IDisposable zoneChange = DomainTime.Override(new FixedClock(initial.AddMinutes(2)));
        user.SetTimeZone("Europe/Moscow");
        Assert.Equal(initial.AddMinutes(2).UtcDateTime, preferences.MealReminderChangedOnUtc);
        Assert.Equal(initial.AddMinutes(2).UtcDateTime, preferences.WeightReminderChangedOnUtc);
    }

    [Theory]
    [InlineData(-1, 540, 7)]
    [InlineData(1440, 540, 7)]
    [InlineData(1200, -1, 7)]
    [InlineData(1200, 1440, 7)]
    [InlineData(1200, 540, 0)]
    [InlineData(1200, 540, 8)]
    public void InvalidSchedule_DoesNotChangeAnyPreferences(int mealMinute, int weightMinute, int weightDay) {
        var user = User.Create("reminders@example.com", "hash");
        var update = new UserPreferenceUpdate(ReminderDelays: default, PushNotificationsEnabled: true,
            PersonalReminders: new PersonalReminderUpdate(MealReminderEnabled: true, mealMinute,
                WeightReminderEnabled: true, weightMinute, weightDay));
        Assert.Throws<ArgumentOutOfRangeException>(() => user.UpdatePreferences(update));
        Assert.False(user.PushNotificationsEnabled);
        Assert.False(user.Preferences.MealReminderEnabled);
        Assert.False(user.Preferences.WeightReminderEnabled);
        Assert.Null(user.Preferences.ModifiedOnUtc);
    }

    [ExcludeFromCodeCoverage]
    private sealed class FixedClock(DateTimeOffset now) : TimeProvider {
        public override DateTimeOffset GetUtcNow() => now;
    }
}
