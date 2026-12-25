using FoodDiary.Modules.Users.Domain.Contracts.ValueObjects.Ids;

namespace FoodDiary.Modules.Notifications.Application.Abstractions.Models;

public sealed record PersonalReminderSchedule(
    UserId UserId,
    DateTime CreatedOnUtc,
    string? TimeZoneId,
    bool MealEnabled,
    int MealMinuteOfDay,
    DateTime? MealChangedOnUtc,
    bool WeightEnabled,
    int WeightMinuteOfDay,
    int WeightIsoDayOfWeek,
    DateTime? WeightChangedOnUtc);
