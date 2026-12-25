using System.Runtime.InteropServices;

namespace FoodDiary.Modules.Users.Domain.Contracts.ValueObjects;

/// <summary>Partial schedule in the profile's local time. Monday is ISO day 1.</summary>
[StructLayout(LayoutKind.Auto)]
public readonly record struct PersonalReminderUpdate(
    bool? MealReminderEnabled = null,
    int? MealReminderMinuteOfDay = null,
    bool? WeightReminderEnabled = null,
    int? WeightReminderMinuteOfDay = null,
    int? WeightReminderIsoDayOfWeek = null) {
    public void Validate() =>
        ValidateSchedule(MealReminderMinuteOfDay, WeightReminderMinuteOfDay, WeightReminderIsoDayOfWeek);

    private static void ValidateSchedule(int? mealMinute, int? weightMinute, int? weightDay) {
        if (mealMinute is < 0 or >= 1440) {
            throw new ArgumentOutOfRangeException(nameof(mealMinute));
        }
        if (weightMinute is < 0 or >= 1440) {
            throw new ArgumentOutOfRangeException(nameof(weightMinute));
        }
        if (weightDay is < 1 or > 7) {
            throw new ArgumentOutOfRangeException(nameof(weightDay));
        }
    }
}
